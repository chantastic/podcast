# Transcript re-runs (PR E)

Re-transcribe episodes with per-episode hints and keep the result as a **draft version** next to the live transcript.
Nothing here changes what the site or feed serves: drafts live in `transcript_versions` (D1, migration 0007) and
`<prefix>transcripts/versions/<slug>/<version>.{json,vtt,md}` (R2). The live `transcripts` row changes only when a human
runs the SQL that `promote` prints.

## Hints
Built per episode by `src/transcription/seeds.js` from data only (no show-specific code):

| Priority | Source | What |
|---|---|---|
| a | `episode_terms` (D1) | hand-picked per-episode terms |
| b | the episode's people | display name; aliases marked `spoken` or `former_name`; website domain |
| c | the episode's sponsors | name; website domain |
| d | `glossary` in `shows/transcription/<show>.json` | show-wide terms |
| e | notes link texts | <= 6 words, not ordinary English |
| f | episode title | uncommon words |

Terms under 3 characters, over 6 words, or URLs are dropped; case-insensitive duplicates keep the higher-priority casing
(conflicts are listed in the review file). The episode description is sent as the `prompt` (context), never as key terms.

Alias kinds (`person_aliases.kind`, from `aliasKinds` in `data/<show>/entities-overrides.json`): `spoken` and
`former_name` are seeded; `typo` and `variant` are matching-only. Example: Emma Bostian's "Emma Wedekind" is
`former_name` (said on episode 57); Phani Raju's "Rajuyn" is `typo`.

Review file: `node scripts/transcribe.mjs seeds` writes `data/<show>/seed-terms.{json,md}`.

## Running
On demand only (no cron). The CLI runs the same code as the Worker jobs against remote D1/R2 via wrangler.

```sh
node scripts/transcribe.mjs estimate --from d1                  # cost of re-running every episode
node scripts/transcribe.mjs run 61 51 67 --dry-run              # plan: key terms, fingerprint, cost, caps; sends nothing
ASSEMBLYAI_API_KEY=... node scripts/transcribe.mjs run 61 51 67 --max-usd 1
node scripts/transcribe.mjs sync --wait                         # collect results into draft versions
node scripts/transcribe.mjs status 61
node scripts/transcribe.mjs diff 61 --expect "Phani Raju" --expect phanatic.github.io   # live vs draft report
node scripts/transcribe.mjs promote 61 1                        # prints SQL; never runs it
```

Worker equivalents: `POST /_jobs/transcribe {"episodes":[61],"dryRun":true}` and `POST /_jobs/transcribe-sync`
(needs `JOBS_TOKEN` and `ASSEMBLYAI_API_KEY` secrets). With a `TRANSCRIBE_WEBHOOK_SECRET` secret, submissions also carry
a webhook to `/_hooks/assemblyai`, which collects the result as soon as it is ready.

## Safety
- **Caps**: `caps.runUsd`, `caps.monthUsd`, `caps.maxEpisodesPerRun` in the show config, plus `--max-usd` per run. Cost is
  estimated before anything is sent; if the run would exceed a cap, nothing is sent. Month spend = every attempt that
  reached the provider this UTC month.
- **Fingerprint skip**: SHA-256 of audio (key, etag, size) + model + request params + key terms + prompt. A completed or
  in-flight version with the same fingerprint is skipped (no provider call). `--force` overrides. Failed versions never block.
- **Failures** mark the version `failed` with the error and write nothing to R2; the live transcript is never read for
  writing. `--force-failure audio` (provider fails to download, no charge) and `forceFailure: 'store'` (tests) exercise this.

## Pricing
`pricing.usdPerHour` in the show config, from https://www.assemblyai.com/pricing (AssemblyAI-STT-3.7 $0.21/hr, speaker
diarization $0.02/hr, keyterms prompting $0.05/hr, prompting $0.05/hr = $0.33/hr). Re-check before a full run.
