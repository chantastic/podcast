import { describe, test, expect, afterEach } from 'vitest';
import { globalHeaders, withHeaders } from '../src/security.js';
import { resolveRequestHost } from '../src/host.js';
import { resolveHost } from '../shows/index.js';
import { handleEdge } from '../src/edge.js';
import { onRequest } from '../src/middleware.js';
import { env as bindings } from 'cloudflare:workers';

describe('global security headers (src/worker.js)', () => {
  test('nosniff and referrer policy everywhere; HSTS only over https, without includeSubDomains', () => {
    expect(globalHeaders(new URL('https://chantastic.fm/feed.xml'))).toEqual({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'strict-transport-security': 'max-age=31536000' });
    expect(globalHeaders(new URL('http://localhost:4321/'))).not.toHaveProperty('strict-transport-security');
  });
  test('headers a handler already set win; immutable responses are copied, not thrown on', async () => {
    const own = withHeaders(new Response('x', { headers: { 'referrer-policy': 'no-referrer' } }), { 'referrer-policy': 'origin', 'x-a': '1' });
    expect([own.headers.get('referrer-policy'), own.headers.get('x-a')]).toEqual(['no-referrer', '1']);
    const frozen = new Response('body', { status: 206, headers: { 'content-range': 'bytes 0-3/4' } });
    Object.defineProperty(frozen, 'headers', { value: new Proxy(new Headers(frozen.headers), { get: (t, k) => (k === 'set' ? () => { throw new TypeError("Can't modify immutable headers."); } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) }) });
    const copy = withHeaders(frozen, { 'x-content-type-options': 'nosniff' });
    expect(copy).not.toBe(frozen);
    expect([copy.status, copy.headers.get('content-range'), copy.headers.get('x-content-type-options'), await copy.text()]).toEqual([206, 'bytes 0-3/4', 'nosniff', 'body']);
  });
});

describe('localhost (src/host.js)', () => {
  test('under the dev server, localhost serves the staging environment over http with links back to itself', () => {
    const h = resolveRequestHost(new URL('http://localhost:4321/episodes'));
    expect([h.show.id, h.envName, h.role, h.env.siteOrigin, h.env.mediaOrigin, h.env.indexable, h.env.block]).toEqual(['reactpodcast', 'local', 'site+media', 'http://localhost:4321', 'http://localhost:4321/media', false, true]);
    expect(resolveRequestHost(new URL('http://127.0.0.1:8788/')).envName).toBe('local');
  });
  test('the show registry itself never knows localhost (the production path)', () => {
    expect(resolveHost('localhost')).toBeNull();
    expect(resolveRequestHost(new URL('https://example.com/'))).toBeNull();
  });
  test('local pages and feed are noindex and are not bounced to https', async () => {
    const at = (path) => handleEdge(new Request(`http://localhost:4321${path}`), bindings, { waitUntil() {} });
    expect(await at('/episodes/112')).toBeNull(); // HTML -> Astro, not a redirect
    const feed = await at('/feed.xml');
    expect(feed.status).toBe(200);
    const xml = await feed.text();
    expect(xml).toMatch(/<itunes:block>yes<\/itunes:block>/i);
    expect(xml).toContain('<link>http://localhost:4321/</link>');
    const page = await onRequest({ request: new Request('http://localhost:4321/'), locals: {} }, async () => new Response('<p>hi</p>', { headers: { 'content-type': 'text/html' } }));
    expect(page.headers.get('x-robots-tag')).toBe('noindex');
    expect(page.headers.get('content-security-policy')).not.toContain('upgrade-insecure-requests');
  });
  test('media missing from local R2 redirects to the production copy; objects present locally are served', async () => {
    const miss = await handleEdge(new Request('http://localhost:4321/media/reactpodcast/audio/1.mp3'), bindings, { waitUntil() {} });
    expect([miss.status, miss.headers.get('location'), miss.headers.get('cache-control')]).toEqual([302, 'https://chantastic.fm/media/reactpodcast/audio/1.mp3', 'no-store']);
    const vtt = await handleEdge(new Request('http://localhost:4321/media/reactpodcast/transcripts/versions/51/2.vtt'), bindings, { waitUntil() {} });
    expect(vtt.status).toBe(200);
  });
});

describe('media edge cache key (src/media.js)', () => {
  const real = globalThis.caches;
  afterEach(() => { globalThis.caches = real; });
  test('the query string is not part of the key, so ?bust=N cannot force R2 reads', async () => {
    const keys = [];
    globalThis.caches = { default: { match: async (req) => { keys.push(req.url); return undefined; }, put: async (req) => { keys.push(`put ${req.url}`); } } };
    const pending = [];
    for (const q of ['', '?bust=1', '?bust=2']) {
      const res = await handleEdge(new Request(`https://chantastic.fm/media/reactpodcast/test/art.jpg${q}`), bindings, { waitUntil: (p) => pending.push(p) });
      expect(res.status).toBe(200);
    }
    await Promise.all(pending);
    expect(new Set(keys.filter((k) => !k.startsWith('put ')))).toEqual(new Set(['https://chantastic.fm/media/reactpodcast/test/art.jpg']));
  });
});

describe('preview Worker hostnames (src/host.js, wrangler.jsonc env.preview)', () => {
  const SUFFIX = 'podcast-host-preview.chantastic.workers.dev';
  afterEach(() => { delete bindings.PREVIEW_HOST_SUFFIX; });
  test('the production Worker (no PREVIEW_HOST_SUFFIX) does not know preview hostnames', () => {
    expect(resolveRequestHost(new URL(`https://${SUFFIX}/`))).toBeNull();
    expect(resolveRequestHost(new URL(`https://my-branch-${SUFFIX}/`))).toBeNull();
  });
  test('on the preview Worker, its workers.dev name and per-branch preview URLs serve staging at their own origin', () => {
    bindings.PREVIEW_HOST_SUFFIX = SUFFIX;
    for (const host of [SUFFIX, `my-branch-${SUFFIX}`, `0f1e2d3c-${SUFFIX}`]) {
      const h = resolveRequestHost(new URL(`https://${host}/episodes`));
      expect([h.envName, h.env.siteOrigin, h.env.mediaOrigin, h.env.indexable, h.env.block, h.env.mediaFallback, h.env.allowHttp]).toEqual(['preview', `https://${host}`, `https://${host}/media`, false, true, true, undefined]);
    }
    expect(resolveRequestHost(new URL(`https://${SUFFIX}.example.com/`))).toBeNull();
    expect(resolveRequestHost(new URL(`https://not${SUFFIX}/`))).toBeNull();
    expect(resolveRequestHost(new URL('https://chantastic.fm/')).envName).toBe('production');
  });
  test('previews redirect http to https, are noindex, and send missing media to production', async () => {
    bindings.PREVIEW_HOST_SUFFIX = SUFFIX;
    const at = (url) => handleEdge(new Request(url), bindings, { waitUntil() {} });
    const http = await at(`http://pr-9-${SUFFIX}/episodes`);
    expect([http.status, http.headers.get('location')]).toEqual([301, `https://pr-9-${SUFFIX}/episodes`]);
    const feed = await (await at(`https://pr-9-${SUFFIX}/feed.xml`)).text();
    expect(feed).toMatch(/<itunes:block>yes<\/itunes:block>/i);
    expect(feed).toContain(`<link>https://pr-9-${SUFFIX}/</link>`);
    const media = await at(`https://pr-9-${SUFFIX}/media/reactpodcast/audio/1.mp3`);
    expect([media.status, media.headers.get('location')]).toEqual([302, 'https://chantastic.fm/media/reactpodcast/audio/1.mp3']);
    const page = await onRequest({ request: new Request(`https://pr-9-${SUFFIX}/`), locals: {} }, async () => new Response('<p>hi</p>', { headers: { 'content-type': 'text/html' } }));
    expect(page.headers.get('x-robots-tag')).toBe('noindex');
    expect(page.headers.get('content-security-policy')).toContain('upgrade-insecure-requests');
  });
});
