# Deploys

Production (chantastic.fm, the `podcast-host` Worker) deploys automatically when a commit lands on `main`, through
Cloudflare Workers Builds (the Worker's Git integration). Nothing else deploys to production.

| Setting (Workers & Pages > podcast-host > Settings > Build) | Value |
|---|---|
| Git repository | `chantastic/podcast` |
| Production branch | `main` |
| Build command | `npm test` (a failing test fails the build, and the deploy step never runs) |
| Deploy command | `npm run deploy` (`astro build && wrangler deploy`) |
| Branch control > Enable Preview Builds | **unchecked** (no branch or PR builds on this Worker: a preview version of it would run against the production D1/R2 with the production secrets. Branches build on the preview Worker below instead) |
| Root directory | `/` |

Node comes from `.node-version` (26; the tests use `node:sqlite`).

A deploy does not move the feed's `Last-Modified` or `lastBuildDate`: they come from content only (`feedBuiltAt` in
`src/feed.js`). If a code or config change alters the feed bytes, `test/feed-dates.test.js` fails until
`feedUpdatedAt` in `shows/<show>.json` and `feeds/<show>.format.json` are bumped together.

## CI on pull requests

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, `npm test` and `npm run build` on every pull request and on
pushes to `main`. It uses no secrets and never deploys: it only reports whether a branch would pass the production
build before it is merged. Workers Builds stays the only thing that deploys.

Manual deploys (`npm run deploy` from a laptop) still work but should be rare; the deployment list shows each one's
source (`npx wrangler deployments list`).

## Preview deploys (podcast-host-preview)

Every branch and PR gets its own URL from a **separate Worker**, `podcast-host-preview` (`env.preview` in
wrangler.jsonc), so no branch code ever runs with production data or secrets:

| | Production (`podcast-host`) | Preview (`podcast-host-preview`) |
|---|---|---|
| URLs | chantastic.fm, podcast-host.chantastic.workers.dev | podcast-host-preview.chantastic.workers.dev (main), `<branch>-podcast-host-preview.chantastic.workers.dev` |
| D1 | `podcast-host` (live data) | `podcast-host-preview`, rebuilt from `migrations/` + `data/` on every deploy (`npm run db:preview`) |
| R2 | `reactpodcast-media` | `podcast-host-preview-media`, empty: missing `/media/...` redirects to chantastic.fm |
| Secrets | JOBS_TOKEN, TRANSCRIBE_WEBHOOK_SECRET, ASSEMBLYAI_API_KEY, UNAVATAR_API_KEY | **none**: `/_jobs` and `/_hooks/assemblyai` are 404, nothing is billed |
| Indexing | indexable | `noindex`, `itunes:block` (served as the staging environment) |

Preview hostnames resolve through `PREVIEW_HOST_SUFFIX`, a var only the preview Worker has (src/host.js). Never add
secrets to the preview Worker, and never point its D1/R2 bindings at production resources.

Workers Builds settings for **podcast-host-preview** (Workers & Pages > podcast-host-preview > Settings > Build):

| Setting | Value |
|---|---|
| Git repository | `chantastic/podcast` |
| Production branch | `main` |
| Build command | `npm test` |
| Deploy command | `npm run deploy:preview` |
| Branch control > Enable Preview Builds | **checked**, all non-production branches |
| Non-production branch deploy command | `npm run upload:preview` (Workers Builds names the preview URL after the branch) |
| Root directory | `/` |

The build token needs D1 edit on `podcast-host-preview` (for `db:preview`). All branches share the one preview D1, and
each deploy rebuilds it, so a preview shows the schema and seed of whichever branch deployed last. Its content is the
repo's seed (`data/`), not production edits; transcripts are not seeded.

Manual: `npm run deploy:preview` (main as staging) or `npm run upload:preview -- --preview-alias <name>`.
