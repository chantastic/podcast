# React Podcast cutover checklist (run in order — each step needs Chan's go-ahead)

Staging (live now): https://podcast-host.chantastic.workers.dev/feed.xml
Production feed (after step 3): https://reactpodcast.com/feed.xml

## 0. Before anything
- [ ] **Export Simplecast analytics** (Simplecast → React Podcast → Analytics → export CSVs for all-time downloads,
      per-episode, listening methods, locations). Analytics do not transfer and may disappear once the 301 is set.
- [x] **Owner email decided:** `itunes:owner` email is **hi+podcast@chan.dev** (set in `shows/reactpodcast.json`). Per-episode `<author>` still carries Simplecast's shows@spec.fm.
- [ ] Confirm Chan still has access to Apple Podcasts Connect for show id 1341969432 (it may live under Spec's account).
- [ ] **Ask Spec to hand Apple Podcasts Connect back to Chan** (before the Simplecast 301): Spec adds Chan's Apple ID as an Admin on the show's provider in Podcasts Connect (Users and Roles), or transfers the show to Chan's own provider. Draft email in `docs/spec-apple-connect-email.md`.
- [ ] Approve the feed (feed-rebuild/diff-production-vs-simplecast.txt) and the redirect table (docs/redirects.csv).

## 1. Move DNS for reactpodcast.com to Cloudflare (DNS change — needs approval)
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

## 2. Point the hostnames at the Worker (DNS change — needs approval)
- [ ] Delete the three apex A records and the www CNAME.
- [ ] Workers → podcast-host → Settings → Domains & Routes → add **Custom Domains**:
      `reactpodcast.com`, `www.reactpodcast.com`, `media.reactpodcast.com`
      (Cloudflare creates the proxied records and certificates; equivalently add
      `"routes": [{"pattern":"reactpodcast.com","custom_domain":true}, …]` to wrangler.jsonc and `npm run deploy`).
- [ ] SSL/TLS → Edge Certificates → **Always Use HTTPS: on**.
- [ ] Verify: `curl -I https://reactpodcast.com/feed.xml` (200, rss), `curl -I -H 'Range: bytes=0-99' https://media.reactpodcast.com/reactpodcast/audio/001.mp3` (206),
      second request shows `cf-cache-status: HIT`, `https://www.reactpodcast.com/episodes/1` → 301, `https://reactpodcast.com/42` → 301 `/episodes/42`.
- [ ] Re-run Cast Feed Validator and the W3C validator on https://reactpodcast.com/feed.xml.

## 3. Simplecast 301 (deactivates the Simplecast feed — only after step 2 verifies)
- [ ] Simplecast → Show settings → Advanced/Distribution → **Redirect feed** to `https://reactpodcast.com/feed.xml`.
- [ ] Verify `curl -I https://feeds.simplecast.com/JoR28o79` → 301 to the new URL, and
      `curl -IL https://rss.simplecast.com/podcasts/6265/rss` ends at the new feed (today it 301s to feeds.simplecast.com).
- [ ] Keep the Simplecast account (do **not** cancel) until every directory below shows the new URL (≥ 4–6 weeks).

## 4. Directories
- [ ] **Apple Podcasts Connect** (id 1341969432): the 301 + `itunes:new-feed-url` migrate it automatically; confirm the feed URL
      under Show → Availability/RSS shows https://reactpodcast.com/feed.xml and "Refresh feed". Check that no episodes duplicated.
- [ ] **Spotify for Creators**: claim/“switch hosting provider” to the new RSS (code goes to the owner email) or confirm it followed the 301.
- [ ] **Amazon Music / Audible podcasters** (podcasters.amazon.com): update RSS URL or confirm the redirect was picked up.
- [ ] **Podcast Index**: search podcastindex.org for the show; confirm the new URL and `podcast:guid` 8c5ef15f-90a8-5bfd-a70e-2dcbd04f1231;
      ping `https://api.podcastindex.org/api/1.0/hub/pubnotify?url=https://reactpodcast.com/feed.xml`.
- [ ] **spec.fm**: ask Spec to change the show page's feed link from https://rss.simplecast.com/podcasts/6265/rss to https://reactpodcast.com/feed.xml.
- [ ] **YouTube RSS ingestion** (back catalog): YouTube Studio → Content → Podcasts → New podcast → "Submit RSS feed" with
      https://reactpodcast.com/feed.xml; verify with the code sent to the owner email; choose public/unlisted; all 123 episodes import as videos with static art.
      Decide this alongside the video-first relaunch (it creates 123 public videos).
- [ ] Also check Pocket Casts, Overcast, Castro, Podcast Addict, iHeart, TuneIn pick up the redirect (most follow it automatically).

## 5. After
- [ ] Remove `itunes:block` / `noindex` concerns: staging keeps them; production omits them by config (`indexable: true`).
- [ ] Submit https://reactpodcast.com/sitemap.xml in Google Search Console.
- [ ] Optional: move to a shared R2 bucket (`podcast-media`) before onboarding birdcallreview.com; keys are already prefixed `reactpodcast/`.
