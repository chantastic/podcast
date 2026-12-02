# podcast

Repo: [chantastic/podcast](https://github.com/chantastic/podcast) (Cloudflare Worker name: `podcast-host`).

Multi-tenant podcast hosting on Cloudflare: one Worker routed by hostname, D1 for episode
metadata, R2 for media, and [Astro](https://astro.build) (with `@astrojs/cloudflare`) for the site pages.
Phase 1 hosts **chantastic.fm** (formerly React Podcast, reactpodcast.com) after leaving Simplecast.

## How a request is handled
```
src/worker.js   Worker entry
  └─ src/edge.js          host -> show (shows/index.js), http->https, www->apex, R2 media (Range 206/416),
  │                       method check, ?p=N, RSS feed (ETag/304/gzip), robots.txt, sitemap.xml
  └─ Astro (src/pages)    everything else: HTML pages rendered on request from D1
       src/middleware.js  host -> show for the page, HTML headers (5-min cache, x-robots-tag on staging)
       src/page-data.js   loads D1 rows; unknown paths -> legacy redirect table (src/redirects.js) or 404
```
Pages: `/` · `/episodes` · `/episodes/{n}` (transcript inline at `#transcript`) · `/people` · `/people/{slug}` ·
`/sponsors` · `/sponsors/{slug}` · 404. They are `output: 'server'`
(not prerendered) so one deployment can serve any show by hostname. Details: [docs/astro.md](docs/astro.md).

```
shows/<id>.json            show config: titles, owner, hostnames per environment, redirects, links
shows/index.js             registry + hostname -> show resolution
data/<id>/episodes.json    seed snapshot of the episode records (local, preview and test D1; production D1 is the truth)
data/<id>/entities.json    seed snapshot of people/sponsors and their episode relations
data/<id>/title-fixes.json  Chan-approved title / itunes:title corrections; allowed by diff-feed.py
migrations/0001_init.sql   the whole D1 schema, as production has it (later changes: 0002_*.sql, ...)
schemas/                   JSON Schema (2020-12) for every record (docs/schemas.md)
src/structured-data.js     schema.org JSON-LD for every page (docs/structured-data.md)
src/worker.js, edge.js     Worker entry + non-page routes (feed.js, media.js, redirects.js, seo.js, db.js)
src/pages, components, layouts   Astro site (Layout.astro holds the shared <head>, header and footer)
src/site.js                helpers shared by pages (URLs, JSON-LD, route matching)
astro.config.mjs           Astro + Cloudflare adapter (server output, no sessions/Images binding)
scripts/                   setup-db.mjs + seed.mjs (build a D1 from the repo), diff-feed.py (until the Simplecast 301), ingest tools (transcribe, entities, jobs)
docs/backend-catalog.md    every ingest/reformatting rule, for the backend service that will take ingest over
test/                      feed + redirect tests (node --test) and page/edge tests (vitest + Astro Container API)
docs/redirects.csv         every legacy URL -> new URL, with evidence
docs/cutover.md            the checklist to run (DNS, Simplecast 301, directories)
```

## Commands
```
npm test            node --test test/*.mjs && vitest run
npm run dev         astro dev at http://localhost:4321 (builds the local D1 on first run)
npm run db:local    rebuild the local D1 (all migrations + seed); `-- --reset` starts from empty
npm run preview     astro build && wrangler dev on the built Worker (http://localhost:8787, the staging env)
npm run deploy      astro build && wrangler deploy
npm run deploy:preview / upload:preview   build for the preview Worker, rebuild its D1, deploy / upload a branch version
npm run db:preview  rebuild the remote preview D1 (podcast-host-preview only) from migrations/ + data/
npm run validate:seed / validate:d1   check data against schemas/ (docs/schemas.md)
npm run check:structured-data         live JSON-LD through validator.schema.org
```

## Local development
Needs Node 26+ (`.node-version`; `.npmrc` sets `engine-strict`).
```
npm ci && npm run dev
```
- **Host:** under `astro dev`, `localhost` / `127.0.0.1` serve the first show's staging environment over http, with links
  back to the dev server (src/host.js). This is compiled out of the production bundle, so a forged `Host` header can't reach it.
- **Data:** `predev` builds `.wrangler/state` once from `migrations/*.sql` plus `scripts/seed.mjs`
  (scripts/setup-db.mjs, always `--local`). Run `npm run db:local -- --reset` after
  adding a migration or changing `data/`, then restart the dev server. Tests build the same database in memory (node:sqlite).
- **Media:** local R2 starts empty, so a missing `/media/...` object redirects to the production copy (audio and art just work).
  Transcript VTT/SRT and chapters are generated from local D1.
- **Secrets:** copy `.dev.vars.example` to `.dev.vars` (gitignored) to turn on `/_jobs` or the AssemblyAI webhook locally.
- **Preview:** `npm run preview` runs the built Worker as production would (the staging host, https, no dev branches).

## Security
- **Pages** (src/security.js, src/middleware.js): a Content-Security-Policy that allows only same-origin scripts plus the
  inline player (src/player.js) by SHA-256 hash, so script that slips into stored notes can't run. Also no framing,
  `Cross-Origin-Opener-Policy`, `Permissions-Policy`. Every Worker response gets `nosniff`, a referrer policy and HSTS over https;
  static assets get the same through `public/_headers`.
- **Stored HTML** (src/sanitize.js): episode notes and legacy transcripts go through an allowlist sanitizer at render time
  (a no-op on today's data, enforced by test/sanitize.test.mjs). Person and sponsor links must be http(s)/mailto/tel.
- **Media cache:** the edge cache key ignores the query string, so `?bust=N` can't force R2 reads.
- **Secrets:** `/_jobs` and `/_hooks/assemblyai` are 404 unless their secret is set, and compare tokens in constant time.
- **Supply chain:** CI actions are pinned by SHA; Dependabot proposes weekly updates (npm with a 7-day cooldown);
  only `workerd` and `esbuild` may run install scripts (`allowScripts`).

## Adding a show
1. `shows/<id>.json` (copy reactpodcast.json; set `environments.*.hostnames`, `r2Prefix`, `podcastGuid`).
2. Import it in `shows/index.js`.
3. Upload media to R2 under `<r2Prefix>`, add episodes to `data/<id>/episodes.json`, `node scripts/seed.mjs <id> episodes | wrangler d1 execute podcast-host --remote --file -`.
   Then credits/people: `JOBS_TOKEN=... node scripts/add-entities.mjs <id> --apply` (seeds entities and fetches photos for new people; docs/jobs.md).
No page code changes: the Astro pages read the show from the hostname.

## Rules
- Never change an episode GUID, pubDate or duration. Titles stay verbatim except for the Chan-approved corrections in `data/<show>/title-fixes.json`. `npm test` checks the feed.
- Never change a person slug: it is the speaker id the transcripts pipeline uses. Fix the display name instead.
- `scripts/diff-feed.py <simplecast.xml> <new.xml> --allow-titles data/<show>/title-fixes.json` must report 0 must-match violations (the listed title corrections are expected).
- The production feed must stay byte-identical to `feeds/reactpodcast.production.xml`; staging is the same feed with its own origin plus `itunes:block` (test/edge.test.js).

## Environments
- staging: https://podcast-host.chantastic.workers.dev (feed, site and media at `/media/...`; `noindex`, `itunes:block`)
- preview: https://podcast-host-preview.chantastic.workers.dev and `https://<branch>-podcast-host-preview.chantastic.workers.dev`
  for every branch (a separate Worker with its own seeded D1, empty R2 and no secrets; `noindex`, `itunes:block`). docs/deploy.md.
- production: https://chantastic.fm (site, feed and media at `/media/...`; www.chantastic.fm 301s to the apex). Live and
  **indexable** (`indexable: true`, unlocked Dec 1 2026; `false` would bring back `noindex`, `itunes:block` and `Disallow: /`). See docs/cutover.md.
- reactpodcast.com / www.reactpodcast.com: mapped to 301 → chantastic.fm in config, **not attached** (its DNS is still at Squarespace).

## Show identity
All of it lives in `shows/reactpodcast.json`: `title` (now "chantastic.fm (previously React Podcast)"; drop the suffix once old listeners have caught up; feed `<title>`, page titles, OG tags, header),
`description`/`summary`/`subtitle` (channel `<itunes:subtitle>`), `image.key` (art), `keywords`, `links`. Change a field there, bump `feedUpdatedAt`, refresh the golden files
(`UPDATE_FEEDS=1 UPDATE_FIXTURES=1 npx vitest run`, review the diff) and copy the new sha256 into `feeds/reactpodcast.format.json`, then `npm test`. `legacyHosts` lists old hostnames whose absolute links in show notes are rewritten to the
production origin at render time (stored episode records stay verbatim). The show id/R2 prefix `reactpodcast` is internal and stays.
`podcastGuid` (channel `<podcast:guid>`) is `7b52726f-4fe8-525e-9e5d-8e9320f34a3e`: uuidv5 of `feeds.simplecast.com/JoR28o79` (podcast namespace `ead4c236-bf58-58c6-a2c6-a6b28d128cb6`). It must never change. Do not re-hash a later feed URL such as `chantastic.fm/feed.xml` or `reactpodcast.com/feed.xml`.
