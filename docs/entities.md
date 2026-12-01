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

## Notes rendered from entities (on since PR C)
A person's or sponsor's name/links/CTA are edited once and every episode page and feed item follows.
`src/notes.js` is the one renderer for episode-page notes and the feed's `<description>` / `<content:encoded>`;
`shows/reactpodcast.json` sets `"notesFromEntities": true`.

**The page and the player draw the same records differently** (since 2026-12-01).

| | Episode page | In-player (feed `<description>` / `<content:encoded>`, `feedItemNotes` in `src/feed.js`) |
|---|---|---|
| People | cards: photo, name linked to the person page, role, links | names only, as text ("Guest: … / Host: …"); `<podcast:person>` tags carry name, role, page and photo |
| Links section | full list | left out; one written-out address for the episode page |
| Intro | as written | the intro written into the notes; without one, the stored summary; a generated summary (stage D) goes first |
| Chapters | list that seeks the player | `00:00:00 Title` lines, plus `<podcast:chapters>` |
| Other sections (News!, Announcements) | shown | kept, after the page address; first to go over the cap |
| Sponsors | as composed | kept, every link shown as its full `https://` address |

Why: podcast apps show plain text in a narrow pane and are unreliable with anchors (Apple Podcasts in particular),
but nearly all of them link a written-out address. So the player gets what helps someone decide to listen, one
address to tap for everything else, and the links sponsors paid for. Over the 4,000-character cap the other sections
go first, then the intro is trimmed; the page address, chapters and sponsors are never cut.

- **Stored notes carry no credits or sponsor reads.** `node scripts/strip-entity-notes.mjs reactpodcast`
  (src/notes-strip.js) removed them from `episodes.json` and left `<!--featuring-->` / `<!--sponsors-->` slots
  where they were; `data/reactpodcast/notes-strip-log.json` lists every removal. It is idempotent; re-run it
  after any re-import or `normalize-episode-data.py`, then seed D1. The notes test fails if a record still
  carries credits.
- **Credits** = `episode_people` (guests by position, then hosts) + `person_links` (Twitter / GitHub / Website;
  a medium.com / codepen.io website keeps that label). Content that sat under the old Featuring heading after
  the credit lines (ep 67 project lists, ep 85 course plug, eps 117-123 Discord notes) stays in place.
- **Profile links** (`person_profile_links`: egghead, YouTube, Instagram, …) are shown on the person page (and
  its JSON-LD `sameAs`) only, not in each episode's credits.
- **Company / organisation links** that were in credit lines (palmer.net, Fullstack React, Accessible360, Fix My
  Churn, Level Up Tutorials, CodeNewbie, Codeland, chromatic) are now items at the top of the episode's Links
  list ("Jared Palmer — Consultancy"); ep 52 got a Links section for it.
- **Sponsors**: one normalized CTA per sponsor (`sponsors.cta`, `cta_url`, approved by Chan 2026-11-29),
  rendered where the reads were. Non-sponsor items in a Sponsors section stay (ep 66 React Day Berlin
  discount; ep 114 Amazon Associate disclosure); ep 44's Manning discount is its own section.
- Without slots (new episodes), credits go before the first `<h2>` and sponsors at the end. `buildFeed` throws
  if the flag is on and no entities are passed (`src/entities.js` notesEntities for D1,
  `src/entities-json.js` for offline builds).

`data/reactpodcast/entities-review.csv` is the pre-switch review (PR A/B dry run) with the decision behind each
change. Steps: PR A (schema 0005, renderer behind the flag), PR B (profile links, aliases, ep 27 role, CTAs,
display name `chantastic`), PR C (done: stored blocks stripped, flag on), PR D (`podcast:person`), PR E (seed
terms).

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
node scripts/add-entities.mjs reactpodcast --apply                      # production: the above + photos for new people
python3 scripts/seed-entities.py reactpodcast --replace > entities.sql  # JSON wins; rewrites this show's relations
npx wrangler d1 execute podcast-host --remote --file entities.sql
```
Inputs: roles come from `guests.json` (host/cohosts → host, guests → guest); links from the "Name — Twitter, GitHub,
Website" lines in the show notes; sponsors from the Sponsor sections (the normalize script folds typo and variant headings — `<h2>Sponser</h2>`, `## Sponsers`, `<h3>Sponsor</h3>`, "Sponsored By:", "Thank you to our sponsor: …" — into `<h2>Sponsors</h2>`; the extractor still accepts the old spellings), or, when an episode has no such
heading, from an `<h3>` naming a known sponsor whose block links to it (flagged for review). Hand decisions live in
`data/<show>/entities-overrides.json` (aliases, canonical names, organisations that are not people, bad links,
sponsor patterns, promos that are not sponsors). Existing slugs in entities.json are kept on regeneration.
Everything the script could not decide is listed under `review` in entities.json.

## Person photos and `podcast:person` (PR D)

Every feed item lists its people as Podcasting 2.0 `<podcast:person role="host|guest" href="https://chantastic.fm/people/<slug>" img="…">Name</podcast:person>`, hosts first, after the transcript tags. Episode pages' JSON-LD Person nodes carry `sameAs` (website, X, GitHub; plus profile links on person pages) and `image`.

**Every photo is our own R2 copy** (`reactpodcast-media`, key `reactpodcast/people/<slug>.jpg`, 400×400 JPEG), served from `/media/…`; nothing is hotlinked. Sources, from the person's own linked profiles only, never by search:

1. **X first** (avatars there change more often), unless it is the default/blank avatar, the account is gone, or a human excluded it (e.g. a reused handle).
2. **GitHub fallback**, unless it is an organisation or a generated identicon.
3. Otherwise no photo, and the tag has no `img`.

Data: `data/reactpodcast/person-photos.json` → `{ key, source, exclude? }` per person → `extract-entities.py` copies it into `entities.json` as `person.image` (`key`, `source`) and `person.photoExclude` → `seed-entities.py` → D1 `people.image_key`, `image_source`, `image_exclude` (`migrations/0006_person_images.sql`).

**Choosing / reviewing photos** (new people, or a full re-check): look up the X profiles (X API users lookup, saved as JSON) and run

```
python3 scripts/fetch-person-photos.py reactpodcast /workspace/reactpodcast-archive/people-photos \
  --x-profiles /workspace/reactpodcast-archive/people-photos/x-profiles-<date>.json [--exclude <slug>:x ...] [--print-upload]
python3 /workspace/reactpodcast-archive/people-photos/contact-sheet.py
python3 scripts/extract-entities.py reactpodcast git:a95f085:data/reactpodcast/episodes.json
```

It is re-runnable: it rewrites `person-photos.json`, keeps earlier `exclude` decisions, writes the 400px copies and a manifest with flags (X/GitHub name mismatch, X account created after the person's last episode = possible reused handle, low resolution, duplicates). Without `--x-profiles` it uses unavatar.io (free tier: 25 lookups/day). Review the contact sheet, then upload (`--print-upload` prints the `wrangler r2 object put` commands) and seed D1.

**New guests and refreshes**: the `person-photos` job (`src/jobs/person-photos.js`, `docs/jobs.md`) runs on demand, never on a schedule. `scripts/add-entities.mjs <show> --apply` is the step that adds people to production: it seeds D1 (`seed-entities.py` → `wrangler d1 execute --remote`), then runs the job for people without a photo (`{"missing": true}`) and writes the new photos into `person-photos.json`; re-run `extract-entities.py` and commit. Without `--apply` it only prints the plan. Refresh one person or everyone with `node scripts/run-job.mjs person-photos --slug <slug>` / `--all`.

Deploy order: upload the R2 copies → back up D1 → apply 0006 → seed the image columns → merge and deploy.

`extract-entities.py` reads credit links from the pre-PR-C notes (stored notes no longer hold them): `scripts/extract-entities.py reactpodcast git:a95f085:data/reactpodcast/episodes.json`. It refuses stripped notes.
