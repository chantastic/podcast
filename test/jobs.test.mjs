import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JOBS, runScheduled, findJob } from '../src/jobs/index.js';
import { handleJobRequest } from '../src/jobs/http.js';
import { runRemoteJob } from '../scripts/run-job.mjs';
import { decodePng } from '../src/jobs/png.js';
import { personPhotos, isBlank, candidates } from '../src/jobs/person-photos.js';

const fx = (f) => readFileSync(new URL(`./fixtures/jobs/${f}`, import.meta.url));
const root = new URL('../', import.meta.url);

test('jobs are registered; a job cron and wrangler.jsonc triggers match both ways (none today)', () => {
  const w = readFileSync(new URL('wrangler.jsonc', root), 'utf8');
  const m = w.match(/^\s*"triggers":\s*\{\s*"crons":\s*(\[[^\]]*\])/m);
  const crons = m ? JSON.parse(m[1]) : [];
  for (const j of JOBS) assert.ok(j.name && j.description && typeof j.run === 'function', j.name);
  assert.deepEqual([...new Set(JOBS.filter((j) => j.cron).map((j) => j.cron))].sort(), [...crons].sort());
  assert.equal(findJob('person-photos').cron, undefined, 'person-photos runs on demand only');
  assert.equal(new Set(JOBS.map((j) => j.name)).size, JOBS.length);
});

const quiet = async (fn) => { const l = console.log, e = console.error; console.log = console.error = () => {}; try { return await fn(); } finally { console.log = l; console.error = e; } };

test('runScheduled runs only jobs with that cron, honours JOB_<NAME>_DISABLED, and fails loudly', () => quiet(async () => {
  const ran = [];
  const jobs = [{ name: 'a-job', cron: '1 * * * *', run: async () => { ran.push('a'); return { n: 1 }; } },
    { name: 'b-job', run: async () => ran.push('b') },
    { name: 'c-job', cron: '1 * * * *', run: async () => { throw new Error('boom'); } }];
  await assert.rejects(runScheduled({ cron: '1 * * * *', scheduledTime: 0 }, {}, {}, jobs), /c-job/);
  assert.deepEqual(ran, ['a']);
  const r = await runScheduled({ cron: '1 * * * *', scheduledTime: 0 }, { JOB_C_JOB_DISABLED: '1' }, {}, jobs);
  assert.deepEqual(r.map((x) => [x.job, x.ok]), [['a-job', true], ['c-job', false]]);
}));

test('POST /_jobs/<name>: 404 without JOBS_TOKEN, 401 on a wrong token, runs the job with the JSON body', () => quiet(async () => {
  const seen = [];
  const jobs = [{ name: 'demo', description: 'd', run: async (env, p) => { seen.push(p); return { echo: p }; } },
    { name: 'bad', description: 'b', run: async () => { throw new Error('nope'); } }];
  const req = (path, { method = 'POST', token, body } = {}) => new Request(`https://chantastic.fm${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {}, body });
  assert.equal((await handleJobRequest(req('/_jobs/demo', { token: 'x' }), {}, jobs)).status, 404);
  const env = { JOBS_TOKEN: 'sekrit' };
  assert.equal((await handleJobRequest(req('/_jobs/demo', { token: 'wrong' }), env, jobs)).status, 401);
  assert.equal((await handleJobRequest(req('/_jobs/demo'), env, jobs)).status, 401);
  assert.equal((await handleJobRequest(req('/_jobs/nope', { token: 'sekrit' }), env, jobs)).status, 404);
  assert.equal((await handleJobRequest(req('/_jobs/demo', { token: 'sekrit', method: 'GET' }), env, jobs)).status, 405);
  assert.equal((await handleJobRequest(req('/_jobs/demo', { token: 'sekrit', body: '{oops' }), env, jobs)).status, 400);
  const ok = await handleJobRequest(req('/_jobs/demo', { token: 'sekrit', body: '{"slugs":["a"]}' }), env, jobs);
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await ok.json(), { job: 'demo', ok: true, echo: { slugs: ['a'] } });
  assert.equal((await handleJobRequest(req('/_jobs/bad', { token: 'sekrit' }), env, jobs)).status, 500);
  const list = await (await handleJobRequest(req('/_jobs', { token: 'sekrit', method: 'GET' }), env, jobs)).json();
  assert.deepEqual(list.jobs.map((j) => j.name), ['demo', 'bad']);
  assert.equal((await handleJobRequest(req('/_jobs/demo', { token: 'sekrit' }), { ...env, JOB_DEMO_DISABLED: '1' }, jobs)).status, 409);
}));

test('decodePng reads RGB and palette PNGs', async () => {
  const p = await decodePng(fx('photo-32.png'));
  const exp = JSON.parse(fx('photo-32.expected.json'));
  assert.equal(p.width, 32); assert.equal(p.channels, 3);
  assert.deepEqual([...p.pixels.subarray(0, 6)], exp.first);
  assert.equal(p.pixels.reduce((a, b) => a + b, 0), exp.sum);
  const q = await decodePng(fx('x-default-32-palette.png'));
  assert.equal(q.channels, 3); assert.equal(q.pixels.length, 32 * 32 * 3);
});

test('isBlank: identicons and the X default are blank, a photo is not', async () => {
  assert.equal(isBlank(await decodePng(fx('identicon-32.png'))), true);
  assert.equal(isBlank(await decodePng(fx('x-default-32-palette.png'))), true);
  assert.equal(isBlank(await decodePng(fx('photo-32.png'))), false);
});

test('candidates: X first, GitHub fallback, reviewed exclusions skipped', () => {
  const p = { x: 'https://twitter.com/someone', github: 'https://github.com/some-one' };
  assert.deepEqual(candidates(p).map((c) => [c.kind, c.url]), [['x', 'https://unavatar.io/x/someone?fallback=false'], ['github', 'https://github.com/some-one.png?size=400']]);
  assert.deepEqual(candidates({ ...p, image_exclude: 'x' }).map((c) => c.kind), ['github']);
  assert.deepEqual(candidates({ x: p.x, image_exclude: 'x' }), []);
});

// Fakes: source bytes are labels; the Images binding returns the matching 32px PNG fixture / a labelled "JPEG".
function harness(people, sources, objects = {}) {
  const store = new Map(Object.entries(objects));
  const puts = [], writes = [];
  const env = {
    DB: {
      prepare: (sql) => ({
        all: async () => ({ results: people.filter((p) => (/image_key IS NULL ORDER/.test(sql) ? !p.image_key : !!p.image_key)).map((p) => ({ ...p })) }),
        bind: (...args) => ({ run: async () => { writes.push([sql, args]); const p = people.find((x) => x.slug === args[2]); if (p && !p.image_key) { p.image_key = args[0]; p.image_source = args[1]; } } }),
      }),
    },
    MEDIA: {
      list: async ({ prefix }) => ({ objects: [...store].filter(([k]) => k.startsWith(prefix)).map(([key, o]) => ({ key, customMetadata: o.customMetadata })), truncated: false }),
      head: async (k) => (store.has(k) ? { customMetadata: store.get(k).customMetadata } : null),
      get: async (k) => store.has(k) ? { ...store.get(k), arrayBuffer: async () => store.get(k).body } : null,
      put: async (k, body, opts) => { puts.push(k); store.set(k, { body, ...opts }); },
    },
    IMAGES: {
      info: async (s) => { const t = await new Response(s).text(); return t.startsWith('TINY') ? { width: 48, height: 48 } : { width: 400, height: 400 }; },
      input: (s) => ({ transform: (t) => ({ output: async (o) => {
        const label = await new Response(s).text();
        const body = o.format === 'image/png' ? fx(label.startsWith('IDENTICON') ? 'identicon-32.png' : 'photo-32.png') : new TextEncoder().encode(`JPEG ${t.width}x${t.height} q${o.quality} of ${label}`);
        return { response: () => new Response(body) };
      } }) }),
    },
  };
  globalThis.fetch = async (url) => {
    const s = sources[url];
    if (s === 429) return new Response('', { status: 429 });
    if (!s) return new Response('', { status: 404 });
    return new Response(s, { status: 200, headers: { 'content-type': 'image/jpeg' } });
  };
  return { env, store, puts, writes };
}
const text = (b) => new TextDecoder().decode(b);
const NOW = new Date('2026-12-01T11:17:00Z');

const old = (k) => ({ body: new TextEncoder().encode(`old ${k}`), httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { checkedAt: '2026-11-01T00:00:00Z' } });

test('person-photos refresh: X first, GitHub when X is gone or blank, never a blank, never writes D1', async () => {
  const realFetch = globalThis.fetch;
  try {
    const people = [
      { slug: 'ana', image_key: 'reactpodcast/people/ana.jpg', x: 'https://twitter.com/ana', github: 'https://github.com/ana', show_id: 'reactpodcast' },
      { slug: 'bo', image_key: 'reactpodcast/people/bo.jpg', x: 'https://twitter.com/bo', github: 'https://github.com/bo', show_id: 'reactpodcast' },
      { slug: 'cy', image_key: 'reactpodcast/people/cy.jpg', x: 'https://twitter.com/cy', github: 'https://github.com/cy', show_id: 'reactpodcast' },
      { slug: 'di', image_key: 'reactpodcast/people/di.jpg', x: 'https://twitter.com/di', github: 'https://github.com/di', image_exclude: 'x', show_id: 'reactpodcast' },
    ];
    const { env, store, writes } = harness(people, {
      'https://unavatar.io/x/ana?fallback=false': 'PHOTO ana x',
      'https://github.com/ana.png?size=400': 'PHOTO ana gh',
      'https://unavatar.io/x/bo?fallback=false': 'IDENTICON bo',          // blank on X -> GitHub
      'https://github.com/bo.png?size=400': 'PHOTO bo gh',
      'https://unavatar.io/x/cy?fallback=false': 'TINY cy',               // too small, and GitHub is an identicon -> keep
      'https://github.com/cy.png?size=400': 'IDENTICON cy',
      'https://unavatar.io/x/di?fallback=false': 'PHOTO di reused handle', // excluded
      'https://github.com/di.png?size=400': 'PHOTO di gh',
    }, Object.fromEntries(people.map((p) => [p.image_key, old(p.slug)])));
    await assert.rejects(personPhotos(env, {}), /pass/);
    const s = await personPhotos(env, { all: true, now: NOW });
    assert.deepEqual(s.updated, ['ana (x)', 'bo (github)', 'di (github)']);
    assert.equal(s.next, null);
    assert.equal(text(store.get('reactpodcast/people/ana.jpg').body), 'JPEG 400x400 q85 of PHOTO ana x');
    assert.equal(store.get('reactpodcast/people/ana.jpg').httpMetadata.contentType, 'image/jpeg');
    assert.equal(store.get('reactpodcast/people/ana.jpg').customMetadata.source, 'https://x.com/ana');
    assert.equal(text(store.get('reactpodcast/people/bo.jpg').body), 'JPEG 400x400 q85 of PHOTO bo gh');
    assert.equal(text(store.get('reactpodcast/people/di.jpg').body), 'JPEG 400x400 q85 of PHOTO di gh');
    assert.equal(text(store.get('reactpodcast/people/cy.jpg').body), 'old cy', 'kept, not replaced by a blank');
    assert.match(store.get('reactpodcast/people/cy.jpg').customMetadata.lastError, /x: too small.*github: blank/);
    assert.deepEqual(writes, [], 'refresh never writes D1');

    // One slug, same source again -> unchanged (metadata touched only), nothing re-encoded.
    const again = await personPhotos(env, { slugs: ['ana'], now: new Date('2026-12-02T11:17:00Z') });
    assert.deepEqual([again.people, again.unchanged, again.updated], [1, 1, []]);
    assert.equal(store.get('reactpodcast/people/ana.jpg').customMetadata.checkedAt, '2026-12-02T11:17:00.000Z');
  } finally { globalThis.fetch = realFetch; }
});

test('person-photos missing: a new guest gets a photo in R2 and on people.image_key; others are untouched', async () => {
  const realFetch = globalThis.fetch;
  try {
    const people = [
      { slug: 'has', image_key: 'reactpodcast/people/has.jpg', x: 'https://twitter.com/has', show_id: 'reactpodcast' },
      { slug: 'newbie', image_key: null, x: 'https://twitter.com/newbie', github: 'https://github.com/newbie', show_id: 'reactpodcast' },
      { slug: 'ghost', image_key: null, x: 'https://twitter.com/ghost', show_id: 'reactpodcast' },
      { slug: 'nolinks', image_key: null, show_id: 'reactpodcast' },
      { slug: 'unused', image_key: null, x: 'https://twitter.com/unused', show_id: null },
    ];
    const { env, store, writes } = harness(people, { 'https://unavatar.io/x/newbie?fallback=false': 'PHOTO newbie x', 'https://unavatar.io/x/has?fallback=false': 'PHOTO has v2' },
      { 'reactpodcast/people/has.jpg': old('has') });
    const s = await personPhotos(env, { missing: true, now: NOW });
    assert.equal(s.people, 2, 'only people on an episode with a linked profile');
    assert.deepEqual(s.added, [{ slug: 'newbie', source: 'https://x.com/newbie', key: 'reactpodcast/people/newbie.jpg', review: 'auto-added: check it is really them' }]);
    assert.deepEqual(s.none, ['ghost: x: HTTP 404']);
    assert.equal(text(store.get('reactpodcast/people/newbie.jpg').body), 'JPEG 400x400 q85 of PHOTO newbie x');
    assert.equal(text(store.get('reactpodcast/people/has.jpg').body), 'old has');
    assert.deepEqual(writes, [['UPDATE people SET image_key = ?, image_source = ? WHERE slug = ? AND image_key IS NULL', ['reactpodcast/people/newbie.jpg', 'https://x.com/newbie', 'newbie']]]);
    assert.equal((await personPhotos(env, { missing: true, now: NOW })).added.length, 0, 'second run finds nothing new');
  } finally { globalThis.fetch = realFetch; }
});

test('person-photos: an unavatar 429 never falls back to GitHub, and batches report next', async () => {
  const realFetch = globalThis.fetch;
  try {
    const people = ['a', 'b', 'c'].map((s) => ({ slug: s, image_key: `reactpodcast/people/${s}.jpg`, x: `https://twitter.com/${s}`, github: `https://github.com/${s}`, show_id: 'reactpodcast' }));
    const { env, store } = harness(people, { 'https://unavatar.io/x/a?fallback=false': 429, 'https://github.com/a.png?size=400': 'PHOTO a gh', 'https://github.com/b.png?size=400': 'PHOTO b gh',
      'https://unavatar.io/x/c?fallback=false': 'PHOTO c x' }, Object.fromEntries(people.map((p) => [p.image_key, old(p.slug)])));
    const first = await personPhotos(env, { all: true, batch: 2, now: NOW });
    assert.equal(first.next, 2);
    assert.deepEqual(first.updated, []);
    assert.equal(text(store.get('reactpodcast/people/a.jpg').body), 'old a'); assert.equal(text(store.get('reactpodcast/people/b.jpg').body), 'old b');
    assert.equal(store.get('reactpodcast/people/a.jpg').customMetadata.checkedAt, '2026-11-01T00:00:00Z', 'a rate limit is not a check');
    const second = await personPhotos(env, { all: true, batch: 2, offset: 2, now: NOW });
    assert.deepEqual([second.updated, second.next], [['c (x)'], null]);
  } finally { globalThis.fetch = realFetch; }
});

test('scripts/run-job.mjs follows next until the job is done and fails on an error', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body); calls.push([url, init.headers.authorization, body]);
    return new Response(JSON.stringify({ ok: true, next: body.offset < 40 ? body.offset + 20 : null }), { status: 200 });
  };
  const r = await runRemoteJob('person-photos', { all: true }, { token: 't', fetchImpl, origin: 'https://example.test' });
  assert.equal(r.length, 3);
  assert.deepEqual(calls.map((c) => c[2].offset), [0, 20, 40]);
  assert.equal(calls[0][0], 'https://example.test/_jobs/person-photos'); assert.equal(calls[0][1], 'Bearer t');
  await assert.rejects(runRemoteJob('x', {}, { token: 't', fetchImpl: async () => new Response('{"ok":false,"error":"boom"}', { status: 500 }) }), /boom/);
  await assert.rejects(runRemoteJob('x', {}, { token: '' }), /JOBS_TOKEN/);
});
