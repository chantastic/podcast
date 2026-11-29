# podcast-host

Multi-tenant podcast hosting on Cloudflare: one Worker routed by hostname, D1 for episode
metadata, R2 for media. Phase 1 hosts **React Podcast** (reactpodcast.com) after leaving Simplecast.

```
shows/<id>.json            show config: titles, owner, hostnames per environment, redirects, links
shows/index.js             registry + hostname -> show resolution
data/<id>/episodes.json    episode records imported verbatim from the Simplecast feed
data/<id>/content-fixes.json  literal fixes applied to show notes at import (originals stay archived)
migrations/0001_init.sql   D1 schema (episodes keyed by show_id + guid)
src/                       Worker: feed, server-rendered pages, media (R2 + ranges + cache), redirects
scripts/                   import-simplecast.py, seed-d1.py, build-feed.mjs, diff-feed.py
docs/redirects.csv         every legacy URL -> new URL, with evidence
docs/cutover.md            the checklist to run (DNS, Simplecast 301, directories)
```

## Adding a show
1. `shows/<id>.json` (copy reactpodcast.json; set `environments.*.hostnames`, `r2Prefix`, `podcastGuid`).
2. Import it in `shows/index.js`.
3. Upload media to R2 under `<r2Prefix>`, import episodes, `scripts/seed-d1.py <id> | wrangler d1 execute podcast-host --remote --file -`.

## Rules
- Never change an episode GUID, pubDate, title or duration. `node --test test/*.mjs` checks the feed.
- `scripts/diff-feed.py <simplecast.xml> <new.xml>` must report 0 must-match violations.

## Environments
- staging: https://podcast-host.chantastic.workers.dev (feed, site and media at `/media/...`; `noindex`, `itunes:block`)
- production: https://reactpodcast.com + https://media.reactpodcast.com — **not live**; needs the DNS cutover in docs/cutover.md.
