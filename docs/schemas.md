# JSON Schemas for the records

`schemas/` holds JSON Schema (draft 2020-12) for every record the site stores. `$id`s are
`https://chantastic.fm/schemas/<file>` (identifiers only; not served). Shared pieces live in `defs.schema.json`.

| Schema | Record | Where it lives |
| --- | --- | --- |
| `show.schema.json` | show config | `shows/<id>.json` |
| `episode.schema.json` | episode | D1 `episodes` row (seeded from `data/<id>/episodes.json`, camelCase there) |
| `person.schema.json` | person (host/guest) | D1 `people` + `person_aliases` + `person_links`; `entities.json` `people` |
| `sponsor.schema.json` | sponsor | D1 `sponsors` |
| `appearance.schema.json` | person on an episode | D1 `episode_people` |
| `sponsorship.schema.json` | sponsor on an episode | D1 `episode_sponsors` |
| `transcript.schema.json` | transcript | D1 `transcripts` (segments, speakers, speaker_map parsed from their JSON text) |
| `transcript-stage-b.schema.json` | stage B correction record | R2 `<prefix>transcripts/versions/<slug>/<v>/correct/<model>-<key>.json` |
| `transcript-stage-c.schema.json` | stage C render JSON | R2 `<prefix>transcripts/versions/<slug>/<v>.<model>.<hash>.json` |
| `transcript-stage-d.schema.json` | stage D chapters and topics record | R2 `<prefix>transcripts/versions/<slug>/<v>.<model>.<hash>.d.json` |
| `entities.schema.json` | entities seed file | `data/<id>/entities.json` |

Every record schema sets `additionalProperties: false`, so unknown fields fail. In particular a person may only
have `slug`, `name`, `aliases` and `links` (`x`, `github`, `website`): employer, company, job title, role or bio
fields are rejected (tested).

Transcript rows: `segments` = `[{start_ms, end_ms, speaker, speaker_name, text}]`, `speakers` =
`[{label, name, slug, talk_time_ms, turns}]` (`slug` is a person slug, or null for a sponsor read or an unidentified
speaker), `speaker_map` = `{label: name}`.

## Rules beyond the schemas
`scripts/validate-records.mjs` also checks what JSON Schema cannot: episode slugs and numbers are unique per show;
`published_at` equals `pub_date` in UTC; `duration_seconds` equals `duration`; aliases belong to one person; a
person's `website` is not an X/GitHub profile; appearances, sponsorships and transcripts point at existing episodes,
people and sponsors; a transcript's slug matches its episode; segment labels exist in `speakers`, segment
`speaker_name`s and `speaker_map` agree with `speakers`; no segment ends before it starts.

## Running
```
npm run validate:seed     # shows/<id>.json + data/<id>/episodes.json + entities.json
npm run validate:d1       # export production D1 (scripts/export-d1.mjs) and validate it
node scripts/export-d1.mjs --sample > test/fixtures/d1/export-sample.json   # refresh the committed sample
```
`npm test` (`test/schemas.test.js`) validates the schemas themselves, the seed data, the in-memory D1 built from the
seed, and the committed production sample export (long text shortened). Problems found today are listed in
`test/fixtures/known-data-errors.json`; the test fails if the findings differ from that list, so a fix means
deleting its line, and a new problem fails the build.
