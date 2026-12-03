import { describe, test, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { handleEdge } from '../src/edge.js';
import { feedBuiltAt } from '../src/feed.js';
import { env as bindings } from 'cloudflare:workers';

const S = 'https://podcast-host.chantastic.workers.dev';
const show = JSON.parse(readFileSync(new URL('../shows/reactpodcast.json', import.meta.url), 'utf8'));
const deployAt = (id, timestamp) => ({ ...bindings, CF_VERSION_METADATA: { id, tag: '', timestamp } });
const get = async (b, headers = {}) => {
  const res = await handleEdge(new Request(`${S}/feed.xml`, { headers }), b, { waitUntil() {} });
  return { status: res.status, etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified'), length: res.headers.get('content-length'), bytes: new Uint8Array(await res.arrayBuffer()) };
};

afterEach(() => vi.useRealTimers());

describe('feed dates come from content, never from the deploy or the clock', () => {
  test('a redeploy with no content change serves identical bytes, ETag and Last-Modified (plain and gzip)', async () => {
    for (const enc of [{}, { 'accept-encoding': 'gzip' }]) {
      vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-01T00:00:00Z'));
      const a = await get(deployAt('version-a', '2026-12-01T00:00:00.000Z'), enc);
      vi.setSystemTime(new Date('2027-06-15T12:34:56Z'));
      const b = await get(deployAt('version-b', '2027-06-15T12:34:56.000Z'), enc);
      vi.useRealTimers();
      const none = await get({ ...bindings, CF_VERSION_METADATA: undefined }, enc);
      for (const x of [b, none]) {
        expect(x.status).toBe(200);
        expect(x.lastModified).toBe(a.lastModified);
        expect(x.etag).toBe(a.etag);
        expect(x.length).toBe(a.length);
        expect(Buffer.from(x.bytes).equals(Buffer.from(a.bytes))).toBe(true);
      }
      // A client holding the pre-deploy validators gets a 304 after the redeploy.
      expect((await get(deployAt('version-c', '2028-01-01T00:00:00.000Z'), { 'if-modified-since': a.lastModified })).status).toBe(304);
      expect((await get(deployAt('version-c', '2028-01-01T00:00:00.000Z'), { 'if-none-match': a.etag })).status).toBe(304);
    }
  });
  test('Last-Modified and lastBuildDate are the newest content date (show floor, episodes, transcripts)', async () => {
    const { results } = await bindings.DB.prepare("SELECT MAX(e.updated_at) e, MAX(t.updated_at) t FROM episodes e LEFT JOIN transcripts t ON t.show_id = e.show_id AND t.slug = e.slug WHERE e.show_id = 'reactpodcast'").all();
    const newest = Math.max(Date.parse(show.feedUpdatedAt), ...[results[0].e, results[0].t].filter(Boolean).map(Date.parse));
    const r = await get(deployAt('v', '2099-01-01T00:00:00.000Z'));
    expect(r.lastModified).toBe(new Date(newest).toUTCString());
    expect(new TextDecoder().decode(r.bytes)).toContain(`<lastBuildDate>${new Date(newest).toUTCString().replace(/GMT$/, '+0000')}</lastBuildDate>`);
  });
  test('a transcript row change moves Last-Modified forward (it adds the podcast:transcript tags)', async () => {
    const before = await get(bindings);
    const [row] = (await bindings.DB.prepare("SELECT slug, updated_at FROM transcripts WHERE show_id = 'reactpodcast' LIMIT 1").all()).results;
    if (!row) return; // fixture without transcripts
    const newer = new Date(Date.parse(before.lastModified) + 60_000).toISOString();
    await bindings.DB.prepare("UPDATE transcripts SET updated_at = ? WHERE show_id = 'reactpodcast' AND slug = ?").bind(newer, row.slug).run();
    try {
      expect(Date.parse((await get(bindings)).lastModified)).toBe(Date.parse(newer) - (Date.parse(newer) % 1000));
    } finally {
      await bindings.DB.prepare("UPDATE transcripts SET updated_at = ? WHERE show_id = 'reactpodcast' AND slug = ?").bind(row.updated_at, row.slug).run();
    }
    expect((await get(bindings)).lastModified).toBe(before.lastModified);
  });
  test('feedBuiltAt ignores anything but content and is deterministic with no dates', () => {
    expect(feedBuiltAt({}, []).httpDate).toBe(new Date(0).toUTCString());
    expect(feedBuiltAt({ feedUpdatedAt: 'Sun, 29 Nov 2026 19:00:00 +0000' }, [{ updatedAt: '2026-11-30T06:29:24Z' }, { updatedAt: null, transcriptUpdatedAt: '2026-11-30T02:48:19Z' }]).httpDate).toBe('Mon, 30 Nov 2026 06:29:24 GMT');
  });
  test('feed format lock: a change to the feed bytes from code or config must bump show.feedUpdatedAt', () => {
    // The hash leaves out <lastBuildDate> (it is the date itself). If this fails after a code or config change
    // altered the feed (UPDATE_FEEDS=1 rewrote feeds/reactpodcast.production.xml): set feedUpdatedAt in
    // shows/reactpodcast.json to now (RFC 2822 UTC) and copy it plus the new sha256 into feeds/reactpodcast.format.json.
    // Otherwise clients using If-Modified-Since would keep a stale feed. (A change that comes only from fixture data
    // mirrors a D1 change, which moves updated_at on its own: update sha256 alone and say so in the PR.)
    const lock = JSON.parse(readFileSync(new URL('../feeds/reactpodcast.format.json', import.meta.url), 'utf8'));
    const sha256 = createHash('sha256').update(readFileSync(new URL('../feeds/reactpodcast.production.xml', import.meta.url), 'utf8').replace(/<lastBuildDate>[^<]*<\/lastBuildDate>/, '')).digest('hex');
    expect({ sha256, feedUpdatedAt: show.feedUpdatedAt }).toEqual({ sha256: lock.sha256, feedUpdatedAt: lock.feedUpdatedAt });
  });
});
