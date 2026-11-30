# People and sponsors

Hosts, guests and sponsors are entities in D1 (`migrations/0002_entities.sql`). D1 is the source of truth;
`data/<show>/entities.json` is the reviewed seed it was loaded from.

## Tables
- `people (slug, name)`: global, one row per person across all shows.
- `person_aliases (alias, person_slug)`: other spellings seen in show notes or transcripts (typos, handles), for
  matching names to people (e.g. AssemblyAI speaker labels in the transcripts worker).
- `person_links (person_slug, kind, url)`: `kind` is `x`, `github` or `website` (personal site). Nothing else.
- `episode_people (show_id, episode_guid, person_slug, role, position)`: `role` is `host` or `guest`.
- `sponsors (slug, name, url, cta, cta_url)` and `episode_sponsors (show_id, episode_guid, sponsor_slug, position)`.
  `cta` is the sponsor's one normalized pitch, shown with `cta_url` (else `url`) on every episode it sponsored
  (migration 0005; NULL until approved, see docs/sponsor-ctas-review.md).
- `person_profile_links (person_slug, url, label, position)` (0005): durable personal profiles that are not
  x/github/website (Medium, egghead, YouTube, Instagram, CodePen, Dribbble, newsletter), with their link text.
- `episode_terms (show_id, episode_guid, term, note)` (0005): per-episode transcription seed terms that are not
  a person, alias or sponsor.

## Notes rendered from entities (in progress)
Goal: a person's or sponsor's name/links/CTA are edited once and every episode page and feed item follows.
`src/notes.js` is the one renderer for episode-page notes and the feed's `<description>` / `<content:encoded>`.
Until `shows/<id>.json` sets `"notesFromEntities": true` it returns the stored notes unchanged (byte-identical
output). With the flag on it replaces the stored Featuring section with a list generated from `episode_people` +
`person_links` + `person_profile_links`, and stored sponsor reads with each sponsor's CTA; all other notes
content is untouched and the feed's 4,000-character trim still applies.
`node scripts/entities-dry-run.mjs reactpodcast` writes `data/reactpodcast/entities-review.csv`: every link,
name, credit and sponsor change the switch would make, with the decision behind it (`decided_by`) or
`needs_chan=yes`. Steps: PR A (schema 0005, renderer behind the flag, dry run), PR B (done: profile links via
`entities-overrides.json` `profileLinks`, aliases, ep 27 role, CTAs via `sponsor-ctas.json`, display name `chantastic`), PR C (strip stored blocks, turn the flag on), PR D (`podcast:person`), PR E (seed terms).

Migration 0005 also adds triggers: any change to people, person_links, person_profile_links, episode_people,
sponsors or episode_sponsors touches `episodes.updated_at` for the affected episodes, so the feed's
Last-Modified moves when only an entity changes. Seed entities before episodes in fresh databases
(test/support does) so a full reseed doesn't stamp every episode.

Only durable facts are stored: no employer, company, job title or bio. Show notes that mention an employer stay as
episode content.

## Slugs are speaker ids
A person's slug (e.g. `chantastic`) is permanent. (Michael Chan's was renamed from `michael-chan` to `chantastic` on Nov 29, 2026 at his request; `/people/michael-chan` 301s via `legacyRedirects.exact`.) The transcripts pipeline (GLI-22) maps speaker labels to these
slugs, and `scripts/extract-entities.py` fails if they disagree with the `*_slug` fields in
`data/<show>/guests.json` (copied from the transcripts pipeline). Slugs are ASCII (`Tomasz Łakomy` → `tomasz-lakomy`).
Rename a person by changing `people.name`; add the old name to `person_aliases`.
If the slug itself must change, keep a 301 from `/people/<old-slug>` in the show's
`legacyRedirects.exact`, update `guest_slugs` and transcript speaker slugs, and do not leave the old
people row in D1 (otherwise the old URL still renders).

## Regenerating and seeding
```
python3 scripts/normalize-episode-data.py reactpodcast   # after import; typo/link/heading cleanup (never titles, GUIDs, dates, or durations)
python3 scripts/extract-entities.py reactpodcast data/reactpodcast/episodes.json   # writes entities.json from the cleaned notes
python3 scripts/seed-entities.py reactpodcast > entities.sql            # adds missing rows; edits made in D1 win
python3 scripts/seed-entities.py reactpodcast --replace > entities.sql  # JSON wins; rewrites this show's relations
npx wrangler d1 execute podcast-host --remote --file entities.sql
```
Inputs: roles come from `guests.json` (host/cohosts → host, guests → guest); links from the "Name — Twitter, GitHub,
Website" lines in the show notes; sponsors from the Sponsor sections (the normalize script folds typo and variant headings — `<h2>Sponser</h2>`, `## Sponsers`, `<h3>Sponsor</h3>`, "Sponsored By:", "Thank you to our sponsor: …" — into `<h2>Sponsors</h2>`; the extractor still accepts the old spellings), or, when an episode has no such
heading, from an `<h3>` naming a known sponsor whose block links to it (flagged for review). Hand decisions live in
`data/<show>/entities-overrides.json` (aliases, canonical names, organisations that are not people, bad links,
sponsor patterns, promos that are not sponsors). Existing slugs in entities.json are kept on regeneration.
Everything the script could not decide is listed under `review` in entities.json.
