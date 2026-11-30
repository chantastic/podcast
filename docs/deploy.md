# Deploys

Production (chantastic.fm, the `podcast-host` Worker) deploys automatically when a commit lands on `main`, through
Cloudflare Workers Builds (the Worker's Git integration). Nothing else deploys to production.

| Setting (Workers & Pages > podcast-host > Settings > Build) | Value |
|---|---|
| Git repository | `chantastic/podcast` |
| Production branch | `main` |
| Build command | `npm test` (a failing test fails the build, and the deploy step never runs) |
| Deploy command | `npm run deploy` (`astro build && wrangler deploy`) |
| Builds for non-production branches | **off** (no branch or PR builds, so `transcripts-pr-e` / PR #38 never builds or uploads) |
| Root directory | `/` |

Node comes from `.node-version` (24; the tests use `node:sqlite`).

A deploy does not move the feed's `Last-Modified` or `lastBuildDate`: they come from content only (`feedBuiltAt` in
`src/feed.js`). If a code or config change alters the feed bytes, `test/feed-dates.test.js` fails until
`feedUpdatedAt` in `shows/<show>.json` and `feeds/<show>.format.json` are bumped together.

Manual deploys (`npm run deploy` from a laptop) still work but should be rare; the deployment list shows each one's
source (`npx wrangler deployments list`).
