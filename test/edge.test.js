import { describe, test, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { handleEdge } from '../src/edge.js';
import { llmsTxt } from '../src/seo.js';
import { env as bindings } from 'cloudflare:workers'; // test/support fake D1 (see vitest.config.mjs)

const S = 'https://podcast-host.chantastic.workers.dev';
const edge = (path, init) => handleEdge(new Request(S + path, init), bindings, { waitUntil() {} });

describe('src/edge.js hands HTML routes to Astro and keeps everything else', () => {
  test.each(['/', '/episodes', '/episodes/112', '/people', '/people/chantastic', '/sponsors', '/sponsors/retool', '/42', '/nope'])('%s -> Astro', async (p) => {
    expect(await edge(p)).toBeNull();
  });
  test('feed is byte-identical to feeds/reactpodcast.staging.xml (the live staging feed)', async () => {
    const res = await edge('/feed.xml');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/rss+xml; charset=utf-8');
    const xml = await res.text();
    const stagingFeed = new URL('../feeds/reactpodcast.staging.xml', import.meta.url);
    if (process.env.UPDATE_FEEDS) writeFileSync(stagingFeed, xml);
    expect(xml).toBe(readFileSync(stagingFeed, 'utf8'));
    expect(xml).toContain('<itunes:block>yes</itunes:block>');
    expect(res.headers.get('content-length')).toBe(String(new TextEncoder().encode(xml).byteLength));
  });
  test('feed returns 304 for If-None-Match and If-Modified-Since', async () => {
    const res = await edge('/feed.xml');
    expect(res.status).toBe(200);
    const etag = res.headers.get('etag');
    const lastModified = res.headers.get('last-modified');
    expect(etag).toBeTruthy();
    expect(lastModified).toBeTruthy();

    const inm = await edge('/feed.xml', { headers: { 'If-None-Match': etag } });
    expect(inm.status).toBe(304);
    expect(await inm.text()).toBe('');
    expect(inm.headers.get('etag')).toBe(etag);
    expect(inm.headers.get('last-modified')).toBe(lastModified);
    expect(inm.headers.get('content-length')).toBeNull();

    const ims = await edge('/feed.xml', { headers: { 'If-Modified-Since': lastModified } });
    expect(ims.status).toBe(304);
    expect(await ims.text()).toBe('');
    expect(ims.headers.get('etag')).toBe(etag);
    expect(ims.headers.get('last-modified')).toBe(lastModified);
    expect(ims.headers.get('content-length')).toBeNull();

    const later = await edge('/feed.xml', { headers: { 'If-Modified-Since': new Date(Date.parse(lastModified) + 60_000).toUTCString() } });
    expect(later.status).toBe(304);

    const stale = await edge('/feed.xml', { headers: { 'If-Modified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT' } });
    expect(stale.status).toBe(200);
    expect((await stale.text()).length).toBeGreaterThan(0);

    const invalid = await edge('/feed.xml', { headers: { 'If-Modified-Since': 'not a date' } });
    expect(invalid.status).toBe(200);

    // RFC 9110: If-Modified-Since is ignored when If-None-Match is present.
    const both = await edge('/feed.xml', { headers: { 'If-None-Match': '"no-match"', 'If-Modified-Since': lastModified } });
    expect(both.status).toBe(200);
  });
  test('changing an episode row changes Last-Modified and ETag; an older IMS is 200', async () => {
    const before = await edge('/feed.xml');
    const lm1 = before.headers.get('last-modified');
    const etag1 = before.headers.get('etag');
    const row = await bindings.DB.prepare("SELECT guid, summary, updated_at FROM episodes WHERE show_id = 'reactpodcast' AND number = 112").first();
    expect(row).toBeTruthy();
    const newer = new Date(Date.parse(lm1) + 60_000).toISOString();
    await bindings.DB.prepare('UPDATE episodes SET summary = ?, updated_at = ? WHERE show_id = ? AND guid = ?')
      .bind(`${row.summary} x`, newer, 'reactpodcast', row.guid).run();
    try {
      const after = await edge('/feed.xml');
      expect(Date.parse(after.headers.get('last-modified'))).toBeGreaterThan(Date.parse(lm1));
      expect(after.headers.get('etag')).not.toBe(etag1);
      const xml = await after.text();
      expect(xml).toContain(`<lastBuildDate>${new Date(newer).toUTCString().replace(/GMT$/, '+0000')}</lastBuildDate>`);
      const imsOld = await edge('/feed.xml', { headers: { 'If-Modified-Since': 'Sun, 29 Nov 2026 19:00:00 GMT' } });
      expect(imsOld.status).toBe(200);
      expect((await imsOld.text()).length).toBeGreaterThan(0);
      const imsNew = await edge('/feed.xml', { headers: { 'If-Modified-Since': after.headers.get('last-modified') } });
      expect(imsNew.status).toBe(304);
    } finally {
      await bindings.DB.prepare('UPDATE episodes SET summary = ?, updated_at = ? WHERE show_id = ? AND guid = ?')
        .bind(row.summary, row.updated_at, 'reactpodcast', row.guid).run();
    }
    const restored = await edge('/feed.xml');
    expect(restored.headers.get('etag')).toBe(etag1);
    expect(restored.headers.get('last-modified')).toBe(lm1);
  });
  test('robots.txt allows Anthropic fetchers and disallows everyone else on staging', async () => {
    expect(await (await edge('/robots.txt')).text()).toBe('User-agent: Claude-User\nAllow: /\n\nUser-agent: ClaudeBot\nAllow: /\n\nUser-agent: Claude-SearchBot\nAllow: /\n\nUser-agent: *\nDisallow: /\n');
  });
  test('sitemap', async () => {
    const res = await edge('/sitemap.xml');
    expect(res.headers.get('content-type')).toBe('application/xml; charset=utf-8');
    const xml = await res.text();
    expect(xml).toContain(`<loc>${S}/episodes/112</loc>`);
    expect(xml).toContain(`<loc>${S}/episodes/18</loc>`);
    expect(xml).not.toContain('/transcript</loc>');
    expect(xml).not.toContain('/transcripts/');
    for (const p of ['/people', '/people/chantastic', '/people/cassidy-williams', '/sponsors', '/sponsors/infinite-red']) expect(xml).toContain(`<loc>${S}${p}</loc>`);
    expect(xml.match(/<loc>[^<]*\/people\/[^<]+<\/loc>/g)).toHaveLength(99);
    expect(xml.match(/<loc>[^<]*\/sponsors\/[^<]+<\/loc>/g)).toHaveLength(12);
  });
  test('?p=N', async () => {
    const res = await edge('/?p=12');
    expect([res.status, res.headers.get('location')]).toEqual([301, '/episodes']);
  });
  test('method not allowed', async () => {
    expect((await edge('/', { method: 'POST' })).status).toBe(405);
  });
  test('http -> https', async () => {
    const res = await handleEdge(new Request('http://podcast-host.chantastic.workers.dev/episodes'), bindings, {});
    expect([res.status, res.headers.get('location')]).toEqual([301, `${S}/episodes`]);
  });
  test('media outside the show prefix is 404', async () => {
    expect((await edge('/media/othershow/a.mp3')).status).toBe(404);
  });
  test('unknown episode transcript files are 404', async () => {
    expect((await edge('/episodes/999/transcript.vtt')).status).toBe(404);
    expect((await edge('/media/reactpodcast/transcripts/999.vtt')).status).toBe(404);
    expect((await edge('/media/reactpodcast/transcripts/112.vtt')).status).toBe(404);
    expect((await edge('/media/reactpodcast/transcripts/112.srt')).status).toBe(404);
  });
  test('legacy /episodes/N/transcript.vtt redirects to the media VTT URL', async () => {
    const res = await edge('/episodes/18/transcript.vtt');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('/media/reactpodcast/transcripts/18.vtt');
  });
  test('generated VTT and SRT have speaker labels, text/vtt or x-subrip, and X-Robots-Tag: noindex', async () => {
    const vtt = await edge('/media/reactpodcast/transcripts/18.vtt');
    expect(vtt.status).toBe(200);
    expect(vtt.headers.get('content-type')).toBe('text/vtt; charset=utf-8');
    expect(vtt.headers.get('x-robots-tag')).toBe('noindex');
    const vttBody = await vtt.text();
    expect(vttBody).toMatch(/^WEBVTT/m);
    expect(vttBody).toContain('<v Sponsor>This episode of React Podcast is brought to you by ReactTraining.com.');
    expect(vttBody).toContain("<v Michael Chan>This is React Podcast, and I'm Chantastic.");
    const srt = await edge('/media/reactpodcast/transcripts/18.srt');
    expect(srt.status).toBe(200);
    expect(srt.headers.get('content-type')).toBe('application/x-subrip; charset=utf-8');
    expect(srt.headers.get('x-robots-tag')).toBe('noindex');
    const srtBody = await srt.text();
    expect(srtBody).toContain('00:00:06,660 --> 00:00:20,510');
    expect(srtBody).toContain('Sponsor: This episode of React Podcast is brought to you by ReactTraining.com.');
  });
  test('staged transcript drafts (transcripts/versions/...) send X-Robots-Tag: noindex and are not edge-cached', async () => {
    const res = await edge('/media/reactpodcast/transcripts/versions/51/2.vtt');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/vtt; charset=utf-8');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(await res.text()).toMatch(/^WEBVTT/);
    const head = await edge('/media/reactpodcast/transcripts/versions/51/2.vtt', { method: 'HEAD' });
    expect([head.status, head.headers.get('x-robots-tag')]).toEqual([200, 'noindex']);
    const missing = await edge('/media/reactpodcast/transcripts/versions/51/9.vtt');
    expect([missing.status, missing.headers.get('x-robots-tag')]).toEqual([404, 'noindex']);
  });
  test('old transcript HTML paths 301 to the episode anchor', async () => {
    const res = await edge('/episodes/18/transcript');
    expect([res.status, res.headers.get('location')]).toEqual([301, '/episodes/18#transcript']);
    const html = await edge('/episodes/112/transcript');
    expect([html.status, html.headers.get('location')]).toEqual([301, '/episodes/112#transcript']);
  });
});

describe('chantastic.fm (production environment, not indexable until the cutover)', () => {
  const at = (url, init) => handleEdge(new Request(url, init), bindings, { waitUntil() {} });
  test('www.chantastic.fm redirects to the apex, keeping path and query', async () => {
    const res = await at('https://www.chantastic.fm/episodes/12?x=1');
    expect([res.status, res.headers.get('location')]).toEqual([301, 'https://chantastic.fm/episodes/12?x=1']);
  });
  test('reactpodcast.com (once its DNS points here) redirects to chantastic.fm', async () => {
    const res = await at('https://reactpodcast.com/42');
    expect([res.status, res.headers.get('location')]).toEqual([301, 'https://chantastic.fm/42']);
  });
  test('feed: chantastic.fm URLs, title, no itunes:block, podcast:locked yes, no reactpodcast.com', async () => {
    const xml = await (await at('https://chantastic.fm/feed.xml')).text();
    const prodFeed = new URL('../feeds/reactpodcast.production.xml', import.meta.url);
    if (process.env.UPDATE_FEEDS) writeFileSync(prodFeed, xml);
    expect(xml).toBe(readFileSync(prodFeed, 'utf8'));
    expect(xml).toContain('<atom:link href="https://chantastic.fm/feed.xml" rel="self" type="application/rss+xml"/>');
    expect(xml).toContain('<title>chantastic.fm (previously React Podcast)</title>');
    expect(xml).toContain('<link>https://chantastic.fm/</link>');
    expect(xml).not.toContain('itunes:block');
    expect(xml).toContain('<podcast:locked owner="hi+podcast@chan.dev">yes</podcast:locked>');
    expect(xml).toContain('url="https://chantastic.fm/media/reactpodcast/audio/');
    expect(xml).not.toContain('reactpodcast.com');
  });
  test('robots.txt allows everyone and points at the sitemap', async () => {
    expect(await (await at('https://chantastic.fm/robots.txt')).text()).toBe('User-agent: *\nAllow: /\nSitemap: https://chantastic.fm/sitemap.xml\n');
  });
  test('llms.txt is a Markdown map: title, summary, site links, one line per episode with transcript files', async () => {
    const res = await at('https://chantastic.fm/llms.txt');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    const txt = await res.text();
    expect(txt).toMatch(/^# chantastic\.fm \(previously React Podcast\)\n\n> Conversations with people who make things in tech/);
    expect(txt).toContain('- [RSS feed](https://chantastic.fm/feed.xml)');
    expect(txt).toContain('\n## Episodes\n');
    const ep123 = txt.split('\n').find((l) => l.includes('](https://chantastic.fm/episodes/123)'));
    expect(ep123).toMatch(/^- \[123: .+\]\(https:\/\/chantastic\.fm\/episodes\/123\) \(2020-12-17\): \S/);
    expect(txt.match(/^- \[\d+: /gm).length).toBe(123);
  });
  test('llms.txt links WebVTT, SRT and chapters for an episode that has them, and escapes brackets in titles', () => {
    const show = { title: 'Show', description: 'About.', feedPath: '/feed.xml', r2Prefix: 'p/' };
    const env = { siteOrigin: 'https://x.test', mediaOrigin: 'https://x.test/media' };
    const chapters = [0, 60000, 120000].map((start_ms, i) => ({ start_ms, title: `c${i}` }));
    const txt = llmsTxt(show, env, [{ slug: '7', title: 'Seven [live]', publishedAt: '2020-01-02T00:00:00Z', transcriptSummary: 'We talk.', transcriptVttKey: 'k', chapters }]);
    expect(txt).toContain('- [Seven \\[live\\]](https://x.test/episodes/7) (2020-01-02): We talk. Transcript and chapters: [VTT](https://x.test/media/p/transcripts/7.vtt), [SRT](https://x.test/media/p/transcripts/7.srt), [chapters](https://x.test/media/p/chapters/7.json)\n');
  });
  test('security.txt (RFC 9116) names the podcast address and expires within a year', async () => {
    const res = await at('https://chantastic.fm/.well-known/security.txt');
    expect(res.status).toBe(200);
    const txt = await res.text();
    expect(txt).toContain('Contact: mailto:hi+podcast@chan.dev\n');
    expect(txt).toContain('Canonical: https://chantastic.fm/.well-known/security.txt\n');
    const expires = Date.parse(txt.match(/^Expires: (\S+)$/m)[1]);
    expect(expires - Date.now()).toBeGreaterThan(30 * 86400e3);
    expect(expires - Date.now()).toBeLessThan(365 * 86400e3);
    expect(await (await at('https://chantastic.fm/security.txt')).text()).toBe(txt);
  });
  test('media outside the show prefix is 404 on chantastic.fm/media', async () => {
    expect((await at('https://chantastic.fm/media/other/a.mp3')).status).toBe(404);
  });
});

describe('/_jobs (on-demand jobs, src/jobs/http.js)', () => {
  test('does not exist while the JOBS_TOKEN secret is unset, and needs the token when it is', async () => {
    const at = (url, init, b = bindings) => handleEdge(new Request(url, init), b, { waitUntil() {} });
    expect((await at('https://chantastic.fm/_jobs/person-photos', { method: 'POST' })).status).toBe(404);
    expect((await at('https://chantastic.fm/_jobs', {})).status).toBe(404);
    const withToken = Object.assign(Object.create(bindings), { JOBS_TOKEN: 'sekrit' });
    expect((await at('https://chantastic.fm/_jobs/person-photos', { method: 'POST' }, withToken)).status).toBe(401);
    const list = await at('https://chantastic.fm/_jobs', { headers: { authorization: 'Bearer sekrit' } }, withToken);
    expect((await list.json()).jobs).toEqual([
      expect.objectContaining({ name: 'person-photos', cron: null }),
      expect.objectContaining({ name: 'transcribe', cron: null }),
      expect.objectContaining({ name: 'transcribe-sync', cron: null }),
    ]);
  });
});

describe('/_hooks/assemblyai (transcription webhook, src/jobs/transcribe.js)', () => {
  test('does not exist while TRANSCRIBE_WEBHOOK_SECRET is unset, and needs the secret header when it is', async () => {
    const at = (init, b = bindings) => handleEdge(new Request('https://chantastic.fm/_hooks/assemblyai', init), b, { waitUntil() {} });
    expect((await at({ method: 'POST', body: '{}' })).status).toBe(404);
    const withSecret = Object.assign(Object.create(bindings), { TRANSCRIBE_WEBHOOK_SECRET: 'hook' });
    expect((await at({ method: 'POST', body: '{"transcript_id":"x"}' }, withSecret)).status).toBe(401);
    expect((await at({ method: 'POST', body: '{"transcript_id":"x"}', headers: { 'x-webhook-secret': 'nope' } }, withSecret)).status).toBe(401);
    expect((await at({ method: 'GET' }, withSecret)).status).toBe(405);
    expect((await at({ method: 'POST', body: 'not json', headers: { 'x-webhook-secret': 'hook' } }, withSecret)).status).toBe(400);
  });
  test('the show transcription settings load in the Worker bundle', async () => {
    const { showContext } = await import('../src/jobs/transcribe.js');
    const { show, config } = await showContext();
    expect(show.id).toBe('reactpodcast');
    expect(config.speechModel).toBe('assemblyai-stt-3-7');
    expect(config.caps.runUsd).toBeGreaterThan(0);
  });
});
