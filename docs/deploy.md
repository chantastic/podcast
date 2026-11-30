# Deploys

Production (chantastic.fm, the `podcast-host` Worker) deploys automatically when a commit lands on `main`, through
Cloudflare Workers Builds (the Worker's Git integration). Nothing else deploys to production.

| Setting (Workers & Pages > podcast-host > Settings > Build) | Value |
|---|---|
| Git repository | `chantastic/podcast` |
| Production branch | `main` |
| Build command | `npm test` (a failing test fails the build, and the deploy step never runs) |
| Deploy command | `npm run deploy` (`astro build && wrangler deploy`) |
| Branch control > Enable Preview Builds | **unchecked** (no branch or PR builds: `transcripts-pr-e` / PR #38 never builds, and nothing non-main ever runs against the production D1/R2) |
| Root directory | `/` |

Node comes from `.node-version` (24; the tests use `node:sqlite`).

A deploy does not move the feed's `Last-Modified` or `lastBuildDate`: they come from content only (`feedBuiltAt` in
`src/feed.js`). If a code or config change alters the feed bytes, `test/feed-dates.test.js` fails until
`feedUpdatedAt` in `shows/<show>.json` and `feeds/<show>.format.json` are bumped together.

## CI on pull requests

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, `npm test` and `npm run build` on every pull request and on
pushes to `main`. It uses no secrets and never deploys: it only reports whether a branch would pass the production
build before it is merged. Workers Builds stays the only thing that deploys.

Manual deploys (`npm run deploy` from a laptop) still work but should be rare; the deployment list shows each one's
source (`npx wrangler deployments list`).
