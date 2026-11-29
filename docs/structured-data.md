# Structured data (JSON-LD)

Every page has one `<script type="application/ld+json">` block: `{"@context": "https://schema.org", "@graph": [...]}`,
built in `src/structured-data.js`. The 404 page has none. Nodes link to each other by `@id`. All `@id`s and URLs use
the canonical production origin, so the staging site describes the same entities as production (tested).

## @id scheme (stable; do not change)
| Entity | @id |
| --- | --- |
| WebSite | `https://chantastic.fm/#website` |
| PodcastSeries | `https://chantastic.fm/#series` |
| A page (WebPage, CollectionPage, ProfilePage) | its canonical URL, e.g. `https://chantastic.fm/people` |
| BreadcrumbList / ItemList on a page | `<page URL>#breadcrumb`, `<page URL>#list` |
| PodcastEpisode | `https://chantastic.fm/episodes/<slug>#episode` |
| Its AudioObject | `https://chantastic.fm/episodes/<slug>#audio` |
| Transcript page | `https://chantastic.fm/episodes/<slug>/transcript` |
| Person | `https://chantastic.fm/people/<person slug>#person` |
| Organization (sponsor) | `https://chantastic.fm/sponsors/<sponsor slug>#organization` |

Person and sponsor slugs are permanent (see docs/entities.md), so these ids are too.

## Page types
- **Home** (`/`): `WebSite`, `PodcastSeries` (name, description, image, `webFeed`, `author` and `actor` = the hosts,
  `sameAs` = Apple Podcasts, Overcast, X), the hosts' `Person` nodes, and the `WebPage` (`mainEntity` = the series).
- **Episode** (`/episodes/<slug>`): `WebPage` (`mainEntity` = the episode, `breadcrumb`) and `PodcastEpisode`:
  `partOfSeries`, `episodeNumber`, `datePublished`, `duration` (ISO 8601, e.g. `PT59M33S`), `image`, `url`,
  `associatedMedia` = `AudioObject` (`contentUrl`, `encodingFormat`, `contentSize` in bytes, `duration`),
  `actor` = hosts, `contributor` = guests, `sponsor` = sponsors, and `subjectOf` = the transcript page when there is
  one. Short `Person`/`Organization` nodes (name, url) are included so the names resolve on the page.
- **Transcript** (`/episodes/<slug>/transcript`): `WebPage` (`about` the episode, `mainEntity` the audio) and the
  `AudioObject` with `transcript` = the transcript as plain text.
- **Person** (`/people/<slug>`): `ProfilePage` + `Person` with `name`, `url` (the person page) and `sameAs` (personal
  site, X, GitHub). Never `worksFor`, `jobTitle`, `affiliation` or similar (tested across every page).
- **Sponsor** (`/sponsors/<slug>`): `WebPage` + `Organization` with `name`, `url` (the sponsor page) and `sameAs`
  (the sponsor link from the show notes).
- **Indexes** (`/episodes`, `/people`, `/sponsors`): `CollectionPage` whose `mainEntity` is an `ItemList` of
  `ListItem`s (position + the item's @id, name and url).
- Every page except home has a `BreadcrumbList` (Home › Episodes › Episode › Transcript, Home › People › Name, ...).

## Why these properties
- **Hosts = `actor`, guests = `contributor`.** schema.org has no host/guest properties for podcasts. `actor` is
  defined on `Episode`/`PodcastSeries` for people who perform in it ("in TV, radio, movie..."), which fits a host;
  `contributor` (CreativeWork) is "a secondary contributor", which fits a guest. Google has no podcast rich result
  (podcast structured data is not used by Search), so schema.org definitions decide.
- **`transcript`** is only defined on `AudioObject`/`VideoObject` and takes Text, so it sits on the episode's
  `AudioObject`, on the transcript page only (where the text already is). The episode page links the transcript page
  with `subjectOf`, and the transcript page points back with `about`. `transcript` on `PodcastEpisode` is invalid
  (validator.schema.org: `INVALID_PREDICATE`).
- **`duration`** is defined on `Episode` (and `MediaObject`); the old `timeRequired` was replaced.
- **`sponsor`** is defined on `CreativeWork`, so it applies to `PodcastEpisode`.
- `PodcastEpisode`, `PodcastSeries` and `webFeed` are in schema.org's "pending" area; validators accept them.

## Checking
- `npm test` runs `test/structured-data.test.js`: every page type passes `scripts/lint-jsonld.mjs` (an offline
  linter over the schema.org 30.1 vocabulary in `test/support/schemaorg-vocab.json`: types and properties exist,
  domains and ranges match, ISO durations, breadcrumb fields), every @id referenced on any page is defined on some
  page, and graphs are identical on staging and production.
- `npm run check:structured-data` validates live pages with validator.schema.org plus the linter.
- Refresh the vocabulary: download `https://schema.org/version/latest/schemaorg-current-https.jsonld`, then
  `node scripts/build-schemaorg-vocab.mjs <file> <version> > test/support/schemaorg-vocab.json`.
