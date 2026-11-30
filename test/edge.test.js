import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { handleEdge } from '../src/edge.js';
import { env as bindings } from 'cloudflare:workers'; // test/support fake D1 (see vitest.config.mjs)

const S = 'https://podcast-host.chantastic.workers.dev';
const edge = (path, init) => handleEdge(new Request(S + path, init), bindings, { waitUntil() {} });

describe('src/edge.js hands HTML routes to Astro and keeps everything else', () => {
  test.each(['/', '/episodes', '/episodes/112', '/episodes/112/transcript', '/people', '/people/michael-chan', '/sponsors', '/sponsors/retool', '/42', '/nope'])('%s -> Astro', async (p) => {
    expect(await edge(p)).toBeNull();
  });
  test('feed is byte-identical to feeds/reactpodcast.staging.xml (the live staging feed)', async () => {
    const res = await edge('/feed.xml');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/rss+xml; charset=utf-8');
    const xml = await res.text();
    expect(xml).toBe(readFileSync(new URL('../feeds/reactpodcast.staging.xml', import.meta.url), 'utf8'));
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
    expect(xml).toContain(`<loc>${S}/episodes/112/transcript</loc>`);
    expect(xml).toContain(`<loc>${S}/episodes/18/transcript</loc>`);
    expect(xml).toContain(`<loc>${S}/episodes/14/transcript</loc>`);
    for (const p of ['/people', '/people/michael-chan', '/people/cassidy-williams', '/sponsors', '/sponsors/infinite-red']) expect(xml).toContain(`<loc>${S}${p}</loc>`);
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
  test('unknown episode transcript.vtt is 404', async () => {
    expect((await edge('/episodes/999/transcript.vtt')).status).toBe(404);
  });
  test('D1 transcript.vtt is served from R2 with a text/vtt type', async () => {
    const res = await edge('/episodes/18/transcript.vtt');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/vtt; charset=utf-8');
    expect(await res.text()).toMatch(/^WEBVTT/m);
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
  test('feed: chantastic.fm URLs, title, itunes:block, no reactpodcast.com', async () => {
    const xml = await (await at('https://chantastic.fm/feed.xml')).text();
    expect(xml).toBe(readFileSync(new URL('../feeds/reactpodcast.production.xml', import.meta.url), 'utf8'));
    expect(xml).toContain('<atom:link href="https://chantastic.fm/feed.xml" rel="self" type="application/rss+xml"/>');
    expect(xml).toContain('<title>chantastic.fm</title>');
    expect(xml).toContain('<link>https://chantastic.fm/</link>');
    expect(xml).toContain('<itunes:block>yes</itunes:block>');
    expect(xml).toContain('url="https://chantastic.fm/media/reactpodcast/audio/');
    expect(xml).not.toContain('reactpodcast.com');
  });
  test('robots.txt allows Anthropic fetchers and disallows everyone else', async () => {
    expect(await (await at('https://chantastic.fm/robots.txt')).text()).toBe('User-agent: Claude-User\nAllow: /\n\nUser-agent: ClaudeBot\nAllow: /\n\nUser-agent: Claude-SearchBot\nAllow: /\n\nUser-agent: *\nDisallow: /\n');
  });
  test('media outside the show prefix is 404 on chantastic.fm/media', async () => {
    expect((await at('https://chantastic.fm/media/other/a.mp3')).status).toBe(404);
  });
});
