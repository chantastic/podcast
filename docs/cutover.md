# chantastic.fm (formerly React Podcast) cutover checklist (run in order — each step needs Chan's go-ahead)

Live now, **open (indexable, no `itunes:block`; unlocked Dec 1 2026, Chan: "unlock the new feed")**: https://chantastic.fm/feed.xml (site, feed and `/media/...` on the apex;
www.chantastic.fm 301s to the apex). Staging: https://podcast-host.chantastic.workers.dev/feed.xml
Show title is **chantastic.fm** (`title` in shows/reactpodcast.json). Art and description are unchanged for now.

Channel `podcast:guid` is **7b52726f-4fe8-525e-9e5d-8e9320f34a3e**. It is uuidv5 of `feeds.simplecast.com/JoR28o79` (podcast namespace `ead4c236-bf58-58c6-a2c6-a6b28d128cb6`) and **must never change**, including when the public feed URL moves. Do not re-hash `chantastic.fm/feed.xml` or `reactpodcast.com/feed.xml`.

## 0. Before anything
- [ ] **Export Simplecast analytics** (Simplecast → React Podcast → Analytics → export CSVs for all-time downloads,
      per-episode, listening methods, locations). Analytics do not transfer and may disappear once the 301 is set.
- [x] **Owner email decided:** `itunes:owner` email is **hi+podcast@chan.dev** (set in `shows/reactpodcast.json`). Per-episode `<author>` still carries Simplecast's shows@spec.fm.
- [x] Chan has access to Apple Podcasts Connect for show id 1341969432 and can edit the show's settings there, including the feed URL (confirmed by Chan, Dec 1 2026). **Do not change the feed URL in Apple while our feed still carries `itunes:block`** (step 1).
- [x] Chan has claimed the show in Spotify for Creators (confirmed by Chan, Dec 1 2026).
- [x] ~~Ask Spec to hand Apple Podcasts Connect back to Chan~~ Not needed: Chan already has access (above). Draft email kept in `docs/spec-apple-connect-email.md` in case the role turns out to be too limited.
- [ ] Approve the feed (feed-rebuild/diff-production-vs-simplecast.txt) and the redirect table (docs/redirects.csv).

## 1. chantastic.fm
- [x] Zone chantastic.fm active in the Cloudflare account (registered at Cloudflare Registrar, Nov 29 2026).
- [x] Custom Domains `chantastic.fm` + `www.chantastic.fm` on Worker podcast-host (`routes` in wrangler.jsonc).
- [x] Canonical URLs, feed links, enclosures, sitemap, OG tags and show-note links to reactpodcast.com use https://chantastic.fm.
- [x] **Open it up (done Dec 1 2026, approved by Chan):** `environments.production.indexable` is `true` in shows/reactpodcast.json.
      That removed `<itunes:block>` from the feed, the noindex meta/`X-Robots-Tag` on the site, and `Disallow: /`
      (robots.txt is now `User-agent: *` / `Allow: /` / `Sitemap:`). `podcast:locked` stays `yes` (the import lock; it
      does not stop Apple or Spotify reading the feed). Staging stays locked. Transcript/chapter files and staged drafts
      keep their own `X-Robots-Tag: noindex` (not part of this switch). **Done before step 4**: a redirected feed that
      still carried `itunes:block` would pull the show from Apple Podcasts.
      **To re-lock:** set `environments.production.indexable` back to `false`, run `UPDATE_FEEDS=1 npx vitest run test/edge.test.js`
      and `UPDATE_FIXTURES=1 npx vitest run test/pages.test.js`, flip the production expectations in the tests back, bump
      `feedUpdatedAt` (shows json + feeds/reactpodcast.format.json), merge to `main` (auto-deploys). Apple/Spotify
      may already have fetched the open feed by then.

## 2. Move DNS for reactpodcast.com to Cloudflare (DNS change — needs approval)
Today: registrar **Squarespace Domains**, nameservers **ns-cloud-b1..b4.googledomains.com**; zone is NOT in Cloudflare.
Current records (recreate first so nothing breaks while nameservers propagate):

| type  | name | content | proxied |
|-------|------|---------|---------|
| A     | reactpodcast.com | 54.158.235.112 | DNS only |
| A     | reactpodcast.com | 3.209.36.65    | DNS only |
| A     | reactpodcast.com | 34.239.225.42  | DNS only |
| CNAME | www  | site.simplecast.com | DNS only |
(No MX, TXT, CAA or _dmarc records were found publicly. Check the Squarespace DNS panel for anything else before switching.)

- [ ] Add zone `reactpodcast.com` to Cloudflare account "chantastic" (Free plan), import the records above.
- [ ] At Squarespace, replace the nameservers with the two Cloudflare assigns. Wait until the zone is "Active".

## 3. Redirect reactpodcast.com to chantastic.fm (DNS change — needs approval)
- [ ] Delete the three apex A records and the www CNAME.
- [ ] Add `{ "pattern": "reactpodcast.com", "custom_domain": true }` and `www.reactpodcast.com` to `routes` in wrangler.jsonc,
      `npm run deploy`. Both hostnames are already mapped to `redirect-apex` in shows/reactpodcast.json: every path 301s to
      the same path on https://chantastic.fm (where the legacy redirect table runs).
- [ ] SSL/TLS → Edge Certificates → **Always Use HTTPS: on** (both zones).
- [ ] Verify: `curl -I https://chantastic.fm/feed.xml` → 301 https://chantastic.fm/feed.xml,
      `https://www.reactpodcast.com/episodes/1` → 301 `https://chantastic.fm/episodes/1`, `https://reactpodcast.com/42` → 301 → `/episodes/42`.
- [ ] Re-run Cast Feed Validator and the W3C validator on https://chantastic.fm/feed.xml.

## 4. Simplecast 301 (deactivates the Simplecast feed — only after steps 1 and 3 verify)
- [ ] Simplecast → Show settings → Advanced/Distribution → **Redirect feed** to `https://chantastic.fm/feed.xml`.
- [ ] Verify `curl -I https://feeds.simplecast.com/JoR28o79` → 301 to the new URL, and
      `curl -IL https://rss.simplecast.com/podcasts/6265/rss` ends at the new feed (today it 301s to feeds.simplecast.com).
- [ ] Keep the Simplecast account (do **not** cancel) until every directory below shows the new URL (≥ 4–6 weeks).

## 5. Directories
- [ ] **Apple Podcasts Connect** (id 1341969432): the 301 + `itunes:new-feed-url` migrate it automatically; the show name becomes
      chantastic.fm on refresh. Confirm the feed URL under Show → Availability/RSS shows https://chantastic.fm/feed.xml and "Refresh feed". Check that no episodes duplicated.
- [ ] **Apple Podcasts Connect: claim the show into Chan's own account** (only needed if Spec has not added Chan as
      an Admin). Works once Apple reads our feed (after step 4). In Podcasts Connect: the + menu → "Claim existing
      show" → paste the show's Apple Podcasts URL → copy the claim token. Put it in `shows/reactpodcast.json` as
      `"verify": { "applePodcasts": "<token>" }`, bump `feedUpdatedAt` (and feeds/reactpodcast.format.json), deploy.
      Apple checks the feed within about 24 hours and moves the show; the token expires after 7 days. Remove
      `verify` afterwards. Claiming does not work if the show is in a channel or has claiming disabled; then Spec or
      Apple support has to move it.
- [ ] **Apple Podcasts Connect: use our transcripts.** Apple shows its own auto-generated transcript unless told otherwise.
      Show → Availability tab → Transcripts → choose the option to display transcripts you provide. Apple then reads the
      feed's `<podcast:transcript>` tags (it prefers the VTT, which carries speaker names). Do this after the feed
      has moved (above), and ideally after the corrected transcripts are live for the whole catalog
      (`node scripts/transcribe.mjs promote ...`, docs/transcription.md): episodes not yet promoted would show their
      older, uncorrected transcript. Then open two or three episodes in the Apple Podcasts app and check that the
      transcript has speaker names and the corrected spellings (e.g. "chantastic", guest names). Apple can take a
      day or more to pick up a provided transcript.
      Spotify does not read feed transcripts (it makes its own for some shows); nothing to do there.
- [ ] **Spotify for Creators**: claim/“switch hosting provider” to the new RSS (code goes to the owner email) or confirm it followed the 301.
- [ ] **Amazon Music / Audible podcasters** (podcasters.amazon.com): update RSS URL or confirm the redirect was picked up.
- [ ] **Podcast Index**: search podcastindex.org for the show; confirm the new URL and `podcast:guid` 7b52726f-4fe8-525e-9e5d-8e9320f34a3e;
      ping `https://api.podcastindex.org/api/1.0/hub/pubnotify?url=https://chantastic.fm/feed.xml`.
- [ ] **spec.fm**: ask Spec to change the show page's feed link from https://rss.simplecast.com/podcasts/6265/rss to https://chantastic.fm/feed.xml.
- [ ] **YouTube RSS ingestion** (back catalog): YouTube Studio → Content → Podcasts → New podcast → "Submit RSS feed" with
      https://chantastic.fm/feed.xml; verify with the code sent to the owner email; choose public/unlisted; all 123 episodes import as videos with static art.
      Decide this alongside the video-first relaunch (it creates 123 public videos).
- [ ] Also check Pocket Casts, Overcast, Castro, Podcast Addict, iHeart, TuneIn pick up the redirect (most follow it automatically).

## 6. After
- [x] Staging keeps `itunes:block` / `noindex`; production omits them now that `indexable: true` (step 1).
- [ ] Submit https://chantastic.fm/sitemap.xml in Google Search Console.
- [ ] Rebrand leftovers: new show art (`image.key`), description/summary/keywords, `links.applePodcasts` slug, owner name.
- [ ] Optional: move to a shared R2 bucket (`podcast-media`) before onboarding birdcallreview.com; keys are already prefixed `reactpodcast/`.
