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
Pages: `/` · `/episodes` · `/episodes/{n}` · `/episodes/{n}/transcript` · 404. They are `output: 'server'`
(not prerendered) so one deployment can serve any show by hostname. Details: [docs/astro.md](docs/astro.md).

```
shows/<id>.json            show config: titles, owner, hostnames per environment, redirects, links
shows/index.js             registry + hostname -> show resolution
data/<id>/episodes.json    episode records imported verbatim from the Simplecast feed
data/<id>/content-fixes.json  literal fixes applied to show notes at import (originals stay archived)
migrations/0001_init.sql   D1 schema (episodes keyed by show_id + guid)
src/worker.js, edge.js     Worker entry + non-page routes (feed.js, media.js, redirects.js, seo.js, db.js)
src/pages, components, layouts   Astro site (Layout.astro holds the shared <head>, header and footer)
src/site.js                helpers shared by pages (URLs, JSON-LD, route matching)
astro.config.mjs           Astro + Cloudflare adapter (server output, no sessions/Images binding)
scripts/                   import-simplecast.py, seed-d1.py, build-feed.mjs, diff-feed.py
test/                      feed + redirect tests (node --test) and page/edge tests (vitest + Astro Container API)
docs/redirects.csv         every legacy URL -> new URL, with evidence
docs/cutover.md            the checklist to run (DNS, Simplecast 301, directories)
```

## Commands
```
npm test            node --test test/*.mjs && vitest run
npm run dev         astro dev (workerd, local D1/R2 bindings)
npm run preview     astro build && wrangler dev on the built Worker
npm run deploy      astro build && wrangler deploy   (workers.dev staging only until the cutover)
```
Local data: `wrangler d1 execute podcast-host --local --file migrations/0001_init.sql` then
`scripts/seed-d1.py reactpodcast > seed.sql && wrangler d1 execute podcast-host --local --file seed.sql`.

## Adding a show
1. `shows/<id>.json` (copy reactpodcast.json; set `environments.*.hostnames`, `r2Prefix`, `podcastGuid`).
2. Import it in `shows/index.js`.
3. Upload media to R2 under `<r2Prefix>`, import episodes, `scripts/seed-d1.py <id> | wrangler d1 execute podcast-host --remote --file -`.
No page code changes: the Astro pages read the show from the hostname.

## Rules
- Never change an episode GUID, pubDate, title or duration. `npm test` checks the feed.
- `scripts/diff-feed.py <simplecast.xml> <new.xml>` must report 0 must-match violations.
- The staging feed must stay byte-identical to `feeds/reactpodcast.staging.xml` (checked in test/edge.test.js).

## Environments
- staging: https://podcast-host.chantastic.workers.dev (feed, site and media at `/media/...`; `noindex`, `itunes:block`)
- production: https://chantastic.fm (site, feed and media at `/media/...`; www.chantastic.fm 301s to the apex). Live but
  **not indexable yet** (`indexable: false` → `noindex`, `itunes:block`) until the cutover in docs/cutover.md is approved.
- reactpodcast.com / www.reactpodcast.com: mapped to 301 → chantastic.fm in config, **not attached** (its DNS is still at Squarespace).

## Show identity
All of it lives in `shows/reactpodcast.json`: `title` (now "chantastic.fm"; feed `<title>`, page titles, OG tags, header),
`description`/`summary`, `image.key` (art), `keywords`, `links`. Change a field there, run `npm run feed:production` and
`npm run feed:staging`, refresh the page fixtures (`UPDATE_FIXTURES=1 npx vitest run test/pages.test.js`, review the diff),
`npm test`, `npm run deploy`. `legacyHosts` lists old hostnames whose absolute links in show notes are rewritten to the
production origin at render time (stored episode records stay verbatim). The show id/R2 prefix `reactpodcast` is internal and stays.
