# Astro setup

The site pages are Astro components rendered on request by the same Cloudflare Worker that serves the feed
and media. Astro 7 + `@astrojs/cloudflare` 14, `output: 'server'`.

## Why a custom Worker entry
`wrangler.jsonc` points `main` at `src/worker.js` instead of the adapter's default entry:

```js
return (await handleEdge(request, env, ctx)) ?? handle(request, env, ctx); // handle = @astrojs/cloudflare/handler
```

`src/edge.js` is the pre-Astro Worker with only the HTML branches removed. The feed (exact `Content-Length`,
pre-gzipped body with `encodeBody: 'manual'`, ETag/304), R2 media (Range 206/416, Cache API) and redirects
never pass through Astro's response pipeline, so their bytes and headers are unchanged.

## Pages
| route | file | notes |
|---|---|---|
| `/` | src/pages/index.astro | latest episode player + 10 latest |
| `/episodes` | src/pages/episodes/index.astro | all episodes |
| `/episodes/{n}` | src/pages/episodes/[slug].astro | show notes, player, JSON-LD |
| `/episodes/{n}/transcript` | src/pages/episodes/[slug]/transcript.astro | no transcript -> 301 to the episode |
| anything else | src/pages/[...path].astro | legacy redirect (src/redirects.js) or 404 page |

Each page file calls `loadPage(Astro, '<page>')` (src/page-data.js), which reads D1 via
`import { env } from 'cloudflare:workers'` and returns props for `components/Page.astro` or a redirect Response.
`src/site.js matchRoute()` applies the old Worker's exact path rules (raw pathname, no trailing slash), so
legacy URLs Astro would otherwise match (`/episodes/114/`, `/episodes/123-XHRPTLZZ`) still redirect.

`src/middleware.js` resolves the show from the hostname (multi-tenant) into `Astro.locals.host` and sets the HTML
headers: `text/html; charset=utf-8`, `cache-control: public, max-age=300`, and `x-robots-tag: noindex` when the
environment is not indexable. `Layout.astro` adds `<meta name="robots" content="noindex, nofollow">` on staging.
Canonical URLs and JSON-LD always use the production origin (https://chantastic.fm). All show values come from
`shows/<id>.json`; links to `legacyHosts` in show notes are rewritten to that origin (`canonicalizeLinks` in src/urls.js).

## Config choices (astro.config.mjs)
- `session: false` and `imageService: 'passthrough'`: no SESSION KV namespace or Images binding is
  provisioned on deploy. The only bindings are DB, MEDIA and the (free) static ASSETS binding.
- `compressHTML: false`: markup matches the pre-Astro renderer line for line.
- `trailingSlash: 'ignore'`: routing decisions are made by `matchRoute()` (see above).
- Astro injects an image endpoint at `/_image`; the middleware rewrites it to the 404 page, as before.

## Tests
- `test/feed.test.mjs` (node --test): every GUID/pubDate/title/duration, legacy redirect patterns.
- `test/pages.test.js` (vitest + Astro Container API): every page compared with the production golden files in
  `test/fixtures/pages/*.html` (refresh with `UPDATE_FIXTURES=1`); staging must render the same page with its own origin
  and a noindex robots meta; fallbacks
  (redirects, 404); middleware headers. `cloudflare:workers` is aliased to a fake D1 (test/support).
- `test/edge.test.js`: HTML routes go to Astro; the production feed equals `feeds/reactpodcast.production.xml` byte for byte
  (refresh with `UPDATE_FEEDS=1`), and staging is the same feed with its own origin plus `itunes:block`.

## Differences from the pre-Astro output
Astro writes `<!DOCTYPE html>` (was `<!doctype html>`) and escapes `'` in text as `&#39;`. Both are the same HTML.
