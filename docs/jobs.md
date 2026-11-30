# Scheduled jobs

Recurring work runs inside the `podcast-host` Worker on Cron Triggers, with the Worker's own bindings (`DB`, `MEDIA`, `IMAGES`).

## Adding a job

1. Add `src/jobs/<name>.js` exporting `{ name, cron, description, run(env, { now, ctx }) }`. `run` returns a small summary object (it is logged as JSON).
2. Register it in `JOBS` in `src/jobs/index.js`.
3. Add its cron to `"triggers": { "crons": [...] }` in `wrangler.jsonc` (`test/jobs.test.mjs` fails otherwise).
4. Test it with fakes for the bindings (see `test/jobs.test.mjs`).

`src/worker.js` exports `scheduled()`, which calls `runScheduled`: it runs every job whose `cron` matches the trigger, logs one JSON line per job (Workers Logs are persisted), and fails the invocation if any job threw.

Switch a job off without a code change: set the Worker var `JOB_<NAME>_DISABLED=1` (e.g. `JOB_PERSON_PHOTOS_DISABLED`).

Run locally: `npx wrangler dev --test-scheduled`, then `curl "http://localhost:8787/__scheduled?cron=17+11+*+*+*"` (add `--remote` bindings only when you mean to touch production data).

Jobs should avoid writing D1 rows that the 0005 triggers watch (people, links, sponsors, ...): those move `episodes.updated_at` and therefore the feed.

## Jobs

| Job | Cron (UTC) | What |
| --- | --- | --- |
| `person-photos` | `17 11 * * *` (3:17 AM PT) | Refresh R2 person photos (`<show>/people/<slug>.jpg`) from the person's linked X avatar (unavatar.io), GitHub fallback; skips `people.image_exclude` kinds, default/blank/identicon avatars and tiny images; keeps the current photo if nothing is usable. Records `source`, `sourceSha256`, `checkedAt`, `updatedAt`, `lastError` in the object's customMetadata. Each run does the `PERSON_PHOTOS_BATCH` (default 20) least-recently-checked people, because unavatar's free tier allows 25 lookups/day: everyone is refreshed about every 5 days. Optional secret `UNAVATAR_API_KEY` for a paid unavatar plan. Needs the Images binding (Cloudflare Images transformations). |
