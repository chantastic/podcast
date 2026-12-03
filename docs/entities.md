# People and sponsors

Hosts, guests and sponsors are entities in D1 (`migrations/0001_init.sql`). D1 is the source of truth;
`data/<show>/entities.json` is the seed snapshot that local, preview and test databases are built from.
How entities are extracted, reviewed and photographed is ingest work: docs/backend-catalog.md §4.

## Tables
- `people (slug, name, image_key, image_source, image_exclude)`: global, one row per person across all shows.
- `person_aliases (alias, person_slug, kind)`: other spellings (`spoken`, `former_name`, `typo`, `variant`).
- `person_links (person_slug, kind, url)`: `kind` is `x`, `github` or `website` (personal site). Nothing else.
- `person_profile_links (person_slug, url, label, position)`: other durable profiles (Medium, egghead, YouTube, …).
- `episode_people (show_id, episode_guid, person_slug, role, position)`: `role` is `host` or `guest`.
- `sponsors (slug, name, url, cta, cta_url)` and `episode_sponsors (show_id, episode_guid, sponsor_slug, position)`.
  `cta` is the sponsor's one evergreen pitch, shown with `cta_url` (else `url`) on every episode it sponsored.
- `episode_terms (show_id, episode_guid, term, note)`: transcription seed terms (ingest only).

Only durable facts are stored: no employer, company, job title or bio.

Triggers: any change to people, person_links, person_profile_links, episode_people, sponsors or episode_sponsors
touches `episodes.updated_at` for the affected episodes, so the feed's Last-Modified moves when only an entity
changes. Seed entities before episodes in a fresh database (`scripts/seed.mjs` does) so a full reseed doesn't stamp
every episode.

## Notes rendered from entities
A person's or sponsor's name, links or CTA are edited once and every episode page and feed item follows.
`src/notes.js` is the one renderer for episode-page notes and the feed's `<description>` / `<content:encoded>`.
Stored notes carry no credits or sponsor reads, only `<!--featuring-->` / `<!--sponsors-->` slots (notes without
slots get credits before the first `<h2>` and sponsors at the end).

**The page and the player draw the same records differently.**

| | Episode page | In-player (feed `<description>` / `<content:encoded>`, `feedItemNotes` in `src/feed.js`) |
|---|---|---|
| People | cards: photo, name linked to the person page, role, links | names only, as text ("Guest: … / Host: …"); `<podcast:person>` tags carry name, role, page and photo |
| Links section | full list | left out; one written-out address for the episode page |
| Intro | as written | the intro written into the notes; without one, the stored summary; a generated summary goes first |
| Chapters | list that seeks the player | `00:00:00 Title` lines, plus `<podcast:chapters>` |
| Other sections (News!, Announcements) | shown | kept, after the page address; first to go over the cap |
| Sponsors | as composed | kept, every link shown as its full `https://` address |

Why: podcast apps show plain text in a narrow pane and are unreliable with anchors (Apple Podcasts in particular),
but nearly all of them link a written-out address. Over the 4,000-character cap the other sections go first, then
the intro is trimmed; the page address, chapters and sponsors are never cut.

- **Credits** = `episode_people` (guests by position, then hosts) + `person_links` (Twitter / GitHub / Website; a
  medium.com / codepen.io website keeps that label).
- **Profile links** are shown on the person page (and its JSON-LD `sameAs`) only.
- **Sponsors**: one CTA block per sponsor with a `cta`, where the reads were.

## Slugs are speaker ids
A person's slug (e.g. `chantastic`) is permanent: transcripts map speaker labels to it and JSON-LD `@id`s are built
from it. Rename a person by changing `people.name` and adding the old name to `person_aliases`. If a slug must change
anyway, keep a 301 from `/people/<old-slug>` in the show's `legacyRedirects.exact`, update transcript speaker slugs,
and delete the old people row (otherwise the old URL still renders).

## Person photos and `podcast:person`
Every feed item lists its people as `<podcast:person role="host|guest" href="…/people/<slug>" img="…">Name</podcast:person>`,
hosts first. Every photo is our own R2 copy (`<prefix>people/<slug>.jpg`, 400×400 JPEG) served from `/media/…`.
Photos are added and refreshed by the `person-photos` job (docs/jobs.md); adding people to production is
`JOBS_TOKEN=... node scripts/add-entities.mjs <show> --apply` (seeds D1 with `scripts/seed.mjs`, then fetches photos
for people without one).
