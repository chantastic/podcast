import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { handleEdge } from '../src/edge.js';
import { env as bindings } from 'cloudflare:workers'; // test/support fake D1 (see vitest.config.mjs)

const S = 'https://podcast-host.chantastic.workers.dev';
const edge = (path, init) => handleEdge(new Request(S + path, init), bindings, { waitUntil() {} });

describe('src/edge.js hands HTML routes to Astro and keeps everything else', () => {
  test.each(['/', '/episodes', '/episodes/112', '/episodes/112/transcript', '/42', '/nope'])('%s -> Astro', async (p) => {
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
  test('robots.txt disallows staging', async () => {
    expect(await (await edge('/robots.txt')).text()).toBe('User-agent: *\nDisallow: /\n');
  });
  test('sitemap', async () => {
    const res = await edge('/sitemap.xml');
    expect(res.headers.get('content-type')).toBe('application/xml; charset=utf-8');
    expect(await res.text()).toContain(`<loc>${S}/episodes/112/transcript</loc>`);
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
});
