import { describe, test, expect, beforeAll } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolveHost } from '../shows/index.js';
import { matchRoute } from '../src/site.js';
import HomePage from '../src/pages/index.astro';
import EpisodesPage from '../src/pages/episodes/index.astro';
import EpisodePage from '../src/pages/episodes/[slug].astro';
import CatchAllPage from '../src/pages/[...path].astro';
import PeoplePage from '../src/pages/people/index.astro';
import PersonPage from '../src/pages/people/[slug].astro';
import SponsorsPage from '../src/pages/sponsors/index.astro';
import SponsorPage from '../src/pages/sponsors/[slug].astro';
import { onRequest } from '../src/middleware.js';
import { inlineScriptHashes } from '../src/security.js';
import { createHash } from 'node:crypto';
import { env } from 'cloudflare:workers'; // in-memory D1 (test/support)

// Golden files in test/fixtures/pages (production). Refresh with `UPDATE_FIXTURES=1 npx vitest run test/pages.test.js`
// and review the git diff. Staging must render the same page with its own origin and a noindex robots meta.
// Astro writes <!DOCTYPE html> and escapes ' as &#39;; both are the same HTML, so they are normalized.
const fixture = (name) => new URL(`./fixtures/pages/${name}.html`, import.meta.url);
const golden = (name, actual) => {
  if (process.env.UPDATE_FIXTURES) writeFileSync(fixture(name), actual);
  return readFileSync(fixture(name), 'utf8');
};
// The client router's script is referenced by its path on the machine that renders (the build gives it a hashed
// /_astro/ name); the path is replaced so the files are the same on every machine.
const norm = (s) => s.replace(/^<!DOCTYPE html>\n?/i, '<!doctype html>\n').replace(/&#39;/g, "'").replace(/src="[^"]*ClientRouter\.astro[^"]*"/g, 'src="[client-router]"');

const ORIGINS = { staging: 'https://podcast-host.chantastic.workers.dev', production: 'https://chantastic.fm' };
let container;
beforeAll(async () => { container = await AstroContainer.create(); });

async function render(Page, envName, path) {
  const url = ORIGINS[envName] + path;
  const host = resolveHost(new URL(url).hostname);
  return container.renderToResponse(Page, { request: new Request(url), locals: { host }, partial: false });
}

const ROBOTS = '<meta name="robots" content="noindex, nofollow">\n';
// Staging = production with the staging origin for site/media links (canonical and JSON-LD stay on production)
// and the noindex robots meta.
const fromStaging = (html) => html.replaceAll(ORIGINS.staging, ORIGINS.production).replace(ROBOTS, '');

async function checkGolden(name, Page, path, status) {
  const prod = await render(Page, 'production', path);
  expect(prod.status).toBe(status);
  const html = norm(await prod.text());
  expect(html).toBe(golden(`production-${name}`, html));
  const staging = norm(await (await render(Page, 'staging', path)).text());
  expect(staging).toContain(ROBOTS);
  expect(fromStaging(staging)).toBe(html);
}

describe('pages match the golden files (production; staging derived)', () => {
  test.each([
    ['home', HomePage, '/'],
    ['episodes', EpisodesPage, '/episodes'],
    ['episode-1', EpisodePage, '/episodes/1'],
    ['episode-112', EpisodePage, '/episodes/112'],
    ['episode-123', EpisodePage, '/episodes/123'],
    ['people', PeoplePage, '/people'],
    ['person-chantastic', PersonPage, '/people/chantastic'],
    ['person-cassidy-williams', PersonPage, '/people/cassidy-williams'],
    ['sponsors', SponsorsPage, '/sponsors'],
    ['sponsor-infinite-red', SponsorPage, '/sponsors/infinite-red'],
  ])('%s', (name, Page, path) => checkGolden(name, Page, path, 200));

  test('404 page', () => checkGolden('404', CatchAllPage, '/no-such-page', 404));
});

describe('people and sponsors', () => {
  test.each([
    [PersonPage, '/people/no-such-person'], [PersonPage, '/people/Michael-Chan'], [SponsorPage, '/sponsors/no-such-sponsor'],
  ])('unknown slug %s is a 404', async (Page, path) => {
    expect((await render(Page, 'production', path)).status).toBe(404);
  });

  test("an episode lists its guest's other episodes; the hand-written link to the same episode leaves the notes", async () => {
    const html = await (await render(EpisodePage, 'production', '/episodes/123')).text();
    expect(html).toContain('<h2>More with <a href="/people/cassidy-williams">Cassidy Williams</a></h2>');
    expect(html).toContain('<li><a href="/episodes/40">40: Lift as you Climb with Cassidy Williams');
    expect(html).not.toContain('href="https://chantastic.fm/episodes/40"');
    // 70 (Andrew Clark): both of his other episodes, newest first; hosts get no block
    const ep70 = await (await render(EpisodePage, 'production', '/episodes/70')).text();
    expect(ep70).toMatch(/<h2>More with <a href="\/people\/andrew-clark">Andrew Clark<\/a><\/h2>\s*<ul><li><a href="\/episodes\/27">27: [^<]+<\/a>[\s\S]*?<li><a href="\/episodes\/6">6: /);
    expect(ep70).not.toContain('More with <a href="/people/chantastic">');
    // a guest with no other episode: no block
    const ep61 = await (await render(EpisodePage, 'production', '/episodes/61')).text();
    expect(ep61).not.toContain('More with');
  });
  test('episode pages link hosts, guests and sponsors in show-note order', async () => {
    const html = await (await render(EpisodePage, 'production', '/episodes/123')).text();
    expect(html).toContain('Hosted by <a href="/people/chantastic">chantastic</a> · With <a href="/people/cassidy-williams">Cassidy Williams</a>');
    expect(html).toContain('Sponsored by <a href="/sponsors/retool">Retool</a> and <a href="/sponsors/honeybadger">Honeybadger</a>');
    const ep13 = await (await render(EpisodePage, 'production', '/episodes/13')).text();
    expect(ep13).toContain('Hosted by <a href="/people/michael-jackson">Michael Jackson</a> and <a href="/people/chantastic">chantastic</a>');
  });

  test('sponsor headings in any spelling are credited (ep 63 "## Sponsers", ep 99 <h3>Sponsor</h3>)', async () => {
    const html = await (await render(SponsorPage, 'production', '/sponsors/level-up-tutorials')).text();
    expect(html).toContain('<a href="/episodes/63">');
    expect(html).toContain('<a href="/episodes/65">');
    expect(await (await render(EpisodePage, 'production', '/episodes/99')).text()).toContain('Sponsored by <a href="/sponsors/infinite-red">Infinite Red</a>');
  });

  test('person pages carry only durable data: name, personal links, episodes', async () => {
    const html = await (await render(PersonPage, 'production', '/people/chantastic')).text();
    expect(html).toContain('<h1>chantastic</h1>');
    expect(html).toContain('<a href="https://chan.dev" rel="me noopener">Website</a>');
    // Profile links live on the person page (not in each episode's credits).
    expect(html).toContain('<a href="https://egghead.io/instructors/michael-chan?af=1x80ad" rel="me noopener">egghead</a>');
    const ep87 = await (await render(EpisodePage, 'production', '/episodes/87')).text();
    expect(ep87).toContain('<a class="name" href="/people/chantastic">chantastic</a><span class="meta">Host · <a href="https://twitter.com/chantastic">Twitter</a> · <a href="https://github.com/chantastic">GitHub</a> · <a href="https://chan.dev">Website</a></span>');
    expect(html).not.toMatch(/<meta name="robots"/);
    expect(html).toContain('<link rel="canonical" href="https://chantastic.fm/people/chantastic">');
  });

  test("Chan's old person URL /people/michael-chan 301s to /people/chantastic", async () => {
    for (const envName of ['production', 'staging']) {
      const res = await render(PersonPage, envName, '/people/michael-chan');
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe('/people/chantastic');
    }
    expect((await render(PersonPage, 'production', '/people/chantastic')).status).toBe(200);
  });

  test('every person and sponsor in entities.json has a page', async () => {
    const ents = JSON.parse(readFileSync(new URL('../data/reactpodcast/entities.json', import.meta.url)));
    for (const p of ents.people) expect((await render(PersonPage, 'production', `/people/${p.slug}`)).status, p.slug).toBe(200);
    for (const s of ents.sponsors) expect((await render(SponsorPage, 'production', `/sponsors/${s.slug}`)).status, s.slug).toBe(200);
  });

  test('show notes drop cause-style callouts and replace the dead facebook.github.io / conf links', async () => {
    const ep31 = await (await render(EpisodePage, 'production', '/episodes/31')).text();
    expect(ep31).not.toContain('Help Gabe Get Healthy');
    expect(ep31).not.toContain('gofundme.com');
    expect(ep31).toContain('React Holiday');
    const ep123 = await (await render(EpisodePage, 'production', '/episodes/123')).text();
    expect(ep123).not.toContain('Black Lives Matter');
    expect(ep123).not.toContain('eji.org');
    expect(ep123).not.toContain('Equal Justice Initiative');
    const ep114 = await (await render(EpisodePage, 'production', '/episodes/114')).text();
    expect(ep114).not.toContain('Black Lives Matter');
    expect(ep114).toContain('As an Amazon Associate I earn from qualifying Amazon purchases.');
    const ep1 = await (await render(EpisodePage, 'production', '/episodes/1')).text();
    expect(ep1).toContain('https://reactnative.dev/docs/components-and-apis');
    expect(ep1).not.toContain('facebook.github.io/react-native');
    const ep69 = await (await render(EpisodePage, 'production', '/episodes/69')).text();
    expect(ep69).toContain('https://conf2019.reactjs.org/event.html?frank');
    expect(ep69).not.toContain('https://www.youtube.com/watch?v=9JZHodNR184');
    expect(ep69).not.toContain('https://conf.reactjs.org/event.html?frank');
    const ep120 = await (await render(EpisodePage, 'production', '/episodes/120')).text();
    expect(ep120).toContain('https://conf2017.reactjs.org');
    expect(ep120).not.toContain('web.archive.org/web/20200208101702');
    expect(ep120).toContain('https://conf2015.reactjs.org');
    expect(ep120).not.toContain('conf2015.reactjs.org/schedule.html');
  });

  test('Chris Sev and swyx use the approved display names; the old Chris slug redirects', async () => {
    const chris = await render(PersonPage, 'production', '/people/chris-sev');
    expect(chris.status).toBe(200);
    const chrisHtml = await chris.text();
    expect(chrisHtml).toContain('<h1>Chris Sev</h1>');
    expect(chrisHtml).toContain('<a href="/episodes/101">');
    const redir = await render(PersonPage, 'production', '/people/chris-on-code');
    expect(redir.status).toBe(301);
    expect(redir.headers.get('location')).toBe('/people/chris-sev');
    const swyx = await (await render(PersonPage, 'production', '/people/shawn-wang')).text();
    expect(swyx).toContain('<h1>swyx</h1>');
    expect(swyx).toContain('<a href="/episodes/36">');
    expect(swyx).toContain('<a href="/episodes/69">');
    expect(swyx).toContain('<a href="/episodes/114">');
    const ep101 = await (await render(EpisodePage, 'production', '/episodes/101')).text();
    expect(ep101).toContain('<a href="/people/chris-sev">Chris Sev</a>');
    const ep36 = await (await render(EpisodePage, 'production', '/episodes/36')).text();
    expect(ep36).toContain('<a href="/people/shawn-wang">swyx</a>');
  });
});

describe('robots: staging stays noindex, chantastic.fm is indexable (unlocked Dec 1 2026)', () => {
  test('staging meta robots', async () => {
    expect(await (await render(HomePage, 'staging', '/')).text()).toContain('<meta name="robots" content="noindex, nofollow">');
  });
  test('production has no meta robots', async () => {
    expect(await (await render(HomePage, 'production', '/')).text()).not.toMatch(/<meta name="robots"/);
  });
});

describe('chantastic.fm content', () => {
  test('title, canonical, OG and media use chantastic.fm; legacy show-note links are rewritten', async () => {
    const html = await (await render(EpisodePage, 'production', '/episodes/100')).text();
    expect(html).toContain('| chantastic.fm (previously React Podcast)</title>');
    expect(html).toContain('<link rel="canonical" href="https://chantastic.fm/episodes/100">');
    expect(html).toContain('<meta property="og:url" content="https://chantastic.fm/episodes/100">');
    expect(html).toContain('src="https://chantastic.fm/media/reactpodcast/audio/');
    expect(html).not.toContain('reactpodcast.com');
    expect(await (await render(EpisodePage, 'staging', '/episodes/101')).text()).not.toContain('reactpodcast.com');
  });
});

describe('D1 transcripts', () => {
  test('episode 18 shows the transcript on the episode page with named speakers and #t= timestamps', async () => {
    const res = await render(EpisodePage, 'production', '/episodes/18');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<link rel="canonical" href="https://chantastic.fm/episodes/18">');
    expect(html).toContain('<h2 id="transcript">Transcript</h2>');
    expect(html).toContain('href="#transcript">Jump to transcript</a>');
    expect(html).not.toContain('Read the transcript');
    expect(html).not.toContain('href="/episodes/18/transcript"');
    expect(html).not.toMatch(/<details/i);
    expect(html).not.toMatch(/display\s*:\s*none/i);
    expect(html).toContain('<a class="t" href="#t=00:20">[00:00:20]</a>');
    expect(html).toContain('<a href="/people/chantastic">Michael Chan</a>');
    expect(html).toContain('<a href="/people/nikolai-tillmann">Nikolai Tillmann</a>');
    expect(html).toContain('Sponsor:');
    expect(html).not.toContain('/people/sponsor');
    expect(html).not.toMatch(/<meta name="robots"/);
    const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(ld).toBeTruthy();
    expect(ld[1]).not.toContain("I'm Chantastic");
  });

  test('pending episode 14 keeps generic speaker labels on the episode page', async () => {
    const html = await (await render(EpisodePage, 'production', '/episodes/14')).text();
    expect(html).toContain('<h2 id="transcript">Transcript</h2>');
    expect(html).toContain('Speaker A:');
    expect(html).toContain('Speaker B:');
    expect(html).toContain('Speaker C:');
    expect(html).not.toMatch(/href="\/people\/[^"]+">Speaker /);
    expect(html).toContain('href="#t=05:57"');
  });

  test('old transcript URLs 301 to the episode anchor for every episode', async () => {
    for (const [path, location] of [
      ['/episodes/18/transcript', '/episodes/18#transcript'],
      ['/episodes/112/transcript', '/episodes/112#transcript'],
      ['/episodes/1/transcript', '/episodes/1#transcript'],
    ]) {
      const res = await render(CatchAllPage, 'production', path);
      expect([res.status, res.headers.get('location')], path).toEqual([301, location]);
    }
  });
});

describe('fallbacks keep the pre-Astro routing', () => {
  const cases = [
    [EpisodePage, '/episodes/123-XHRPTLZZ', 301, '/episodes/123'],
    [EpisodePage, '/episodes/114/', 301, '/episodes/114'],
    [CatchAllPage, '/episodes/123-XHRPTLZZ/transcript', 301, '/episodes/123#transcript'],
    [CatchAllPage, '/episodes/1/transcript', 301, '/episodes/1#transcript'],
    [CatchAllPage, '/episodes/112/transcript', 301, '/episodes/112#transcript'],
    [EpisodesPage, '/episodes/', 301, '/episodes'],
    [CatchAllPage, '/42', 301, '/episodes/42'],
    [CatchAllPage, '/rss', 301, '/feed.xml'],
    [CatchAllPage, '/2015/03/some-post/', 301, '/episodes'],
    [EpisodePage, '/episodes/999', 404, null],
    [CatchAllPage, '/999', 404, null],
  ];
  test.each(cases)('%#: %s', async (Page, path, status, location) => {
    const res = await render(Page, 'staging', path);
    expect(res.status).toBe(status);
    if (location) {
      expect(res.headers.get('location')).toBe(location);
      expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
    }
  });

  // Short links (/N) are resolved from D1 episode numbers at request time, not a hardcoded list.
  test('a newly added episode number gets a short link with no config change', async () => {
    expect((await render(CatchAllPage, 'production', '/124')).status).toBe(404);
    await env.DB.prepare(`INSERT INTO episodes
      (show_id, number, guid, title, pub_date, published_at, duration, duration_seconds, audio_key, audio_bytes, audio_type, slug)
      VALUES ('reactpodcast', 124, 'test-short-link-124', '124: Test', 'Thu, 01 Jan 2026 00:00:00 +0000', '2026-01-01T00:00:00Z', '00:01:00', 60, 'reactpodcast/audio/124.mp3', 1, 'audio/mpeg', '124')`).run();
    try {
      const res = await render(CatchAllPage, 'production', '/124');
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe('/episodes/124');
    } finally {
      await env.DB.prepare("DELETE FROM episodes WHERE show_id = 'reactpodcast' AND guid = 'test-short-link-124'").run();
    }
    expect((await render(CatchAllPage, 'production', '/124')).status).toBe(404);
  });
});

describe('matchRoute mirrors the old Worker regexes', () => {
  test('routes', () => {
    expect(matchRoute('/')).toEqual({ page: 'home' });
    expect(matchRoute('/episodes')).toEqual({ page: 'episodes' });
    expect(matchRoute('/episodes/')).toEqual({ page: null });
    expect(matchRoute('/episodes/12')).toEqual({ page: 'episode', slug: '12' });
    expect(matchRoute('/episodes/12/transcript')).toEqual({ page: null });
    expect(matchRoute('/episodes/12/')).toEqual({ page: null });
  });
});

describe('middleware', () => {
  const ctx = (url) => ({ request: new Request(url), locals: {} });
  const page = async () => new Response('<p>hi</p>', { status: 200, headers: { 'content-type': 'text/html' } });
  test('staging HTML gets charset, 5-minute cache and x-robots-tag: noindex', async () => {
    const c = ctx('https://podcast-host.chantastic.workers.dev/');
    const res = await onRequest(c, page);
    expect(c.locals.host.show.id).toBe('reactpodcast');
    const h = Object.fromEntries(res.headers);
    expect(h).toMatchObject({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300, must-revalidate', 'x-robots-tag': 'noindex' });
    expect(Object.keys(h).sort()).toEqual(['cache-control', 'content-security-policy', 'content-type', 'cross-origin-opener-policy', 'permissions-policy', 'x-frame-options', 'x-robots-tag']);
  });
  test('HTML gets a CSP: scripts from this origin plus the player by hash, no framing, no plugins', async () => {
    const res = await onRequest(ctx('https://chantastic.fm/'), page);
    const csp = res.headers.get('content-security-policy');
    expect(csp).toMatch(/^default-src 'self'; script-src 'self' 'sha256-[A-Za-z0-9+/]+={0,2}' https:\/\/static\.cloudflareinsights\.com; style-src 'self' 'unsafe-inline';/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);
    for (const d of ["connect-src 'self' https://cloudflareinsights.com", "img-src 'self' https://chantastic.fm data:", "media-src 'self' https://chantastic.fm", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", 'upgrade-insecure-requests']) expect(csp).toContain(d);
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    const staging = (await onRequest(ctx('https://podcast-host.chantastic.workers.dev/'), page)).headers.get('content-security-policy');
    expect(staging).toContain("media-src 'self' https://podcast-host.chantastic.workers.dev https://chantastic.fm");
  });
  test('every inline script a page runs is allowed by the CSP hash (JSON-LD data blocks need none)', async () => {
    const allowed = await inlineScriptHashes();
    const pages = [[HomePage, '/'], [EpisodePage, '/episodes/112'], [EpisodePage, '/episodes/1'], [PersonPage, '/people/chantastic'], [SponsorsPage, '/sponsors'], [CatchAllPage, '/nope']];
    for (const [Page, path] of pages) {
      const html = await (await render(Page, 'production', path)).text();
      const inline = [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)].filter(([, attrs = '']) => !/\bsrc=|type="application\/ld\+json"/.test(attrs));
      expect(inline.length, path).toBeGreaterThan(0);
      for (const [, , body] of inline) expect(allowed, path).toContain(createHash('sha256').update(body).digest('base64'));
    }
  });
  test('chantastic.fm HTML has no x-robots-tag (indexable)', async () => {
    const res = await onRequest(ctx('https://chantastic.fm/'), page);
    expect(res.headers.get('x-robots-tag')).toBeNull();
  });
  test('redirects pass through untouched', async () => {
    const res = await onRequest(ctx('https://chantastic.fm/42'), async () => new Response(null, { status: 301, headers: { location: '/episodes/42' } }));
    expect(res.status).toBe(301);
    expect(res.headers.get('content-type')).toBeNull();
  });
  test('unknown hostnames are rejected', async () => {
    const res = await onRequest(ctx('https://example.com/'), page);
    expect(res.status).toBe(404);
  });
});

describe('review fixes: notes markup, stale links, meta descriptions', () => {
  test('episodes 122 and 123 point the chantastic GitHub link at github.com/chantastic', async () => {
    for (const n of [122, 123]) {
      const html = await (await render(EpisodePage, 'production', `/episodes/${n}`)).text();
      expect(html).toContain('>chantastic</a><span class="meta">Host · <a href="https://twitter.com/chantastic">Twitter</a> · <a href="https://github.com/chantastic">GitHub</a>');
      expect(html).not.toContain('<a href="https://twitter.com/chantastic">Twitter</a> · <a href="https://github.com/timneutkens">GitHub</a>');
    }
  });

  test('episode 123 does not leave an empty People mentioned heading or nest Sponsors in a list item', async () => {
    const html = await (await render(EpisodePage, 'production', '/episodes/123')).text();
    expect(html).not.toContain('People mentioned');
    expect(html).not.toContain('<ul><li><h2>Sponsors</h2></li></ul>');
    expect(html).toContain('<h2>Sponsors</h2>');
  });

  test('episode notes point former simplecast episode URLs at chantastic.fm', async () => {
    const ep112 = await (await render(EpisodePage, 'production', '/episodes/112')).text();
    // 47 is another Kent C. Dodds episode: the page's own "More with" block links it, and the hand-written item is gone
    expect(ep112).toContain('<li><a href="/episodes/47">47: Develop Your Career with Kent C. Dodds</a>');
    expect(ep112).not.toContain('https://chantastic.fm/episodes/47');
    expect(ep112).not.toContain('reactpodcast.simplecast.com');
    const ep99 = await (await render(EpisodePage, 'production', '/episodes/99')).text();
    expect(ep99).toContain('https://chantastic.fm/episodes/75'); // shares no guest with 99: the hand-written link stays, pointed at chantastic.fm
    expect(ep99).not.toContain('reactpodcast.simplecast.com');
    const ep70 = await (await render(EpisodePage, 'production', '/episodes/70')).text();
    // 6 and 27 are Andrew Clark's other episodes: linked by the "More with" block, hand-written items gone
    expect(ep70).toContain('<a href="/episodes/6">6: Async React with Andrew Clark</a>');
    expect(ep70).toContain('<a href="/episodes/27">27: React Today and Tomorrow with the React Core Team</a>');
    expect(ep70).not.toContain('https://chantastic.fm/episodes/6"');
    expect(ep70).not.toContain('reactpodcast.simplecast.fm');
  });

  test('episode 123 meta and WebPage descriptions trim at a word boundary; PodcastEpisode stays full', async () => {
    const html = await (await render(EpisodePage, 'production', '/episodes/123')).text();
    const m = html.match(/<meta name="description" content="([^"]*)">/s);
    expect(m).toBeTruthy();
    const desc = m[1];
    expect(desc).not.toContain('what sk');
    expect(desc.endsWith('…') || desc.endsWith('&hellip;')).toBe(true);
    expect(desc.length).toBeLessThanOrEqual(300);
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
    const page = ld['@graph'].find((n) => n['@type'] === 'WebPage' && n['@id']?.endsWith('/episodes/123'));
    const ep = ld['@graph'].find((n) => n['@type'] === 'PodcastEpisode');
    expect(page.description).toBe(desc);
    expect(page.description).not.toContain('what sk');
    expect(ep.description).toContain('what skills');
    expect(ep.description).not.toMatch(/what sk(?!ills)/);
  });
});

describe('episode pages keep complete show notes when the feed is trimmed', () => {
  test('episode 87 page still includes the sponsor section that exceeds the feed cap', async () => {
    const html = await (await render(EpisodePage, 'production', '/episodes/87')).text();
    expect(html).toContain('<h2>Sponsors</h2>');
    expect(html).toContain('https://reactpodcast.infinite.red');
    expect(html).toContain('Chris Biscardi');
    // The page must not be the trimmed feed copy.
    expect(html).not.toContain('Full show notes: https://chantastic.fm/episodes/87');
  });
});
