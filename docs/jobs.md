# Jobs

Work that runs inside the `podcast-host` Worker with its own bindings (`DB`, `MEDIA`, `IMAGES`), on demand.

## Running a job

Every job can be run on demand over HTTP, on the deployed Worker:

```
JOBS_TOKEN=... node scripts/run-job.mjs --list
JOBS_TOKEN=... node scripts/run-job.mjs <job> [params]      # POST /_jobs/<job>, follows `next` for batched jobs
```

`/_jobs/*` exists only when the Worker secret `JOBS_TOKEN` is set (`npx wrangler secret put JOBS_TOKEN`); otherwise it is a
404. Requests need `Authorization: Bearer <JOBS_TOKEN>`; the body is the job's params as JSON. Responses are
`no-store` JSON summaries, and every run logs one JSON line (Workers Logs are persisted). Use `--origin
https://podcast-host.chantastic.workers.dev` for staging (same D1/R2 bindings).

Switch a job off without a code change: set the Worker var `JOB_<NAME>_DISABLED=1` (e.g. `JOB_PERSON_PHOTOS_DISABLED`).

## Adding a job

1. Add `src/jobs/<name>.js` exporting `{ name, description, run(env, params), cron? }`. `run` returns a small summary object;
   a batched job returns `next` (the `offset` for the following call) until it is `null`.
2. Register it in `JOBS` in `src/jobs/index.js`.
3. Optional: give it a `cron` and add the same cron to `"triggers": { "crons": [...] }` in `wrangler.jsonc`
   (`test/jobs.test.mjs` checks they match both ways); `src/worker.js`'s `scheduled()` then runs it. No job has a cron today.
4. Test it with fakes for the bindings (see `test/jobs.test.mjs`).

Jobs should avoid writing D1 rows that the updated_at triggers watch (people, links, sponsors, ...) unless the feed should
change: those move `episodes.updated_at` and therefore the feed's dates.

## Jobs

### `person-photos` (no cron)

Person photos are our R2 copies at `<show>/people/<slug>.jpg` (400×400 JPEG), from the person's own linked profiles only:
X avatar first (via unavatar.io), GitHub avatar fallback; kinds listed in `people.image_exclude` are skipped (a reused X
handle, decided by a human), and so are default/blank/identicon/tiny avatars. A photo is never replaced by a blank one.

| Params | What |
| --- | --- |
| `{"missing": true}` | Everyone who appears on an episode, has an X/GitHub link, and has no photo yet: fetch, upload to R2, set `people.image_key`/`image_source` (that person's episodes' `updated_at` moves, so their feed items gain an `img`). Returns `added` (check each: it was picked automatically) and `none`. |
| `{"slugs": ["a", "b"]}` | Refresh those people's existing photos. R2 only (source, `sourceSha256`, `checkedAt`, `updatedAt`, `lastError` in customMetadata); D1 untouched. |
| `{"all": true}` | Refresh everyone with a photo, `batch` (default 20, max 50) per request; `run-job.mjs` follows `next`. |

```
JOBS_TOKEN=... node scripts/run-job.mjs person-photos --missing
JOBS_TOKEN=... node scripts/run-job.mjs person-photos --slug jonathan-cutrell
JOBS_TOKEN=... node scripts/run-job.mjs person-photos --all
```

unavatar's free tier allows 25 lookups a day: plenty for a new guest; a full `--all` refresh needs the secret
`UNAVATAR_API_KEY` (a paid unavatar plan). A 429 from unavatar never falls back to GitHub; that person is left as is.

**New episode / new people.** Adding people to production goes through `scripts/add-entities.mjs` (see `docs/entities.md`):
it seeds D1 from `entities.json` and then runs `person-photos {"missing": true}`, so a new guest gets a photo, and it records
the new photo in `data/<show>/person-photos.json` so git matches production.
