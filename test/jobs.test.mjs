import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JOBS, runScheduled } from '../src/jobs/index.js';
import { decodePng } from '../src/jobs/png.js';
import { refreshPersonPhotos, isBlank, candidates } from '../src/jobs/person-photos.js';

const fx = (f) => readFileSync(new URL(`./fixtures/jobs/${f}`, import.meta.url));
const root = new URL('../', import.meta.url);

test('every job is registered with a cron that wrangler.jsonc triggers', () => {
  const w = readFileSync(new URL('wrangler.jsonc', root), 'utf8');
  const crons = JSON.parse(w.match(/"crons":\s*(\[[^\]]*\])/)[1]);
  for (const j of JOBS) {
    assert.ok(j.name && j.description && typeof j.run === 'function', j.name);
    assert.ok(crons.includes(j.cron), `${j.name} cron ${j.cron} in wrangler.jsonc`);
  }
  assert.equal(new Set(JOBS.map((j) => j.name)).size, JOBS.length);
});

test('runScheduled runs only the jobs for that cron, honours JOB_<NAME>_DISABLED, and fails loudly', async () => {
  const ran = [];
  const jobs = [{ name: 'a-job', cron: '1 * * * *', run: async () => { ran.push('a'); return { n: 1 }; } },
    { name: 'b-job', cron: '2 * * * *', run: async () => ran.push('b') },
    { name: 'c-job', cron: '1 * * * *', run: async () => { throw new Error('boom'); } }];
  const log = console.log, err = console.error; console.log = console.error = () => {};
  try {
    await assert.rejects(runScheduled({ cron: '1 * * * *', scheduledTime: 0 }, {}, {}, jobs), /c-job/);
    assert.deepEqual(ran, ['a']);
    const r = await runScheduled({ cron: '1 * * * *', scheduledTime: 0 }, { JOB_C_JOB_DISABLED: '1' }, {}, jobs);
    assert.deepEqual(r, [{ job: 'a-job', ok: true, n: 1 }]);
  } finally { console.log = log; console.error = err; }
});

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
  const puts = [];
  const env = {
    DB: { prepare: () => ({ all: async () => ({ results: people.map((p) => ({ ...p })) }) }) },
    MEDIA: {
      list: async ({ prefix }) => ({ objects: [...store].filter(([k]) => k.startsWith(prefix)).map(([key, o]) => ({ key, customMetadata: o.customMetadata })), truncated: false }),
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
    if (!s) return new Response('', { status: 404 });
    return new Response(s, { status: 200, headers: { 'content-type': 'image/jpeg' } });
  };
  return { env, store, puts };
}
const text = (b) => new TextDecoder().decode(b);
const NOW = new Date('2026-12-01T11:17:00Z');

test('person-photos job: X first, GitHub when X is gone or blank, never overwrites with a blank, never writes D1', async () => {
  const realFetch = globalThis.fetch;
  try {
    const people = [
      { slug: 'ana', image_key: 'reactpodcast/people/ana.jpg', x: 'https://twitter.com/ana', github: 'https://github.com/ana' },
      { slug: 'bo', image_key: 'reactpodcast/people/bo.jpg', x: 'https://twitter.com/bo', github: 'https://github.com/bo' },
      { slug: 'cy', image_key: 'reactpodcast/people/cy.jpg', x: 'https://twitter.com/cy', github: 'https://github.com/cy' },
      { slug: 'di', image_key: 'reactpodcast/people/di.jpg', x: 'https://twitter.com/di', github: 'https://github.com/di', image_exclude: 'x' },
    ];
    const old = (k) => ({ body: new TextEncoder().encode(`old ${k}`), httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { checkedAt: '2026-11-01T00:00:00Z' } });
    const { env, store } = harness(people, {
      'https://unavatar.io/x/ana?fallback=false': 'PHOTO ana x',
      'https://github.com/ana.png?size=400': 'PHOTO ana gh',
      'https://unavatar.io/x/bo?fallback=false': 'IDENTICON bo',          // blank on X -> GitHub
      'https://github.com/bo.png?size=400': 'PHOTO bo gh',
      'https://unavatar.io/x/cy?fallback=false': 'TINY cy',               // too small, and GitHub is an identicon -> keep
      'https://github.com/cy.png?size=400': 'IDENTICON cy',
      'https://unavatar.io/x/di?fallback=false': 'PHOTO di reused handle', // excluded
      'https://github.com/di.png?size=400': 'PHOTO di gh',
    }, Object.fromEntries(people.map((p) => [p.image_key, old(p.slug)])));
    const s = await refreshPersonPhotos(env, { now: NOW });
    assert.deepEqual(s.updated, ['ana (x)', 'bo (github)', 'di (github)']);
    assert.equal(text(store.get('reactpodcast/people/ana.jpg').body), 'JPEG 400x400 q85 of PHOTO ana x');
    assert.equal(store.get('reactpodcast/people/ana.jpg').httpMetadata.contentType, 'image/jpeg');
    assert.equal(store.get('reactpodcast/people/ana.jpg').customMetadata.source, 'https://x.com/ana');
    assert.equal(text(store.get('reactpodcast/people/bo.jpg').body), 'JPEG 400x400 q85 of PHOTO bo gh');
    assert.equal(text(store.get('reactpodcast/people/di.jpg').body), 'JPEG 400x400 q85 of PHOTO di gh');
    assert.equal(text(store.get('reactpodcast/people/cy.jpg').body), 'old cy', 'kept, not replaced by a blank');
    assert.match(store.get('reactpodcast/people/cy.jpg').customMetadata.lastError, /x: too small.*github: blank/);
    assert.equal(store.get('reactpodcast/people/cy.jpg').customMetadata.checkedAt, NOW.toISOString());

    // Second run: same sources -> unchanged (metadata touched only), nothing re-encoded.
    const again = await refreshPersonPhotos(env, { now: new Date('2026-12-02T11:17:00Z') });
    assert.equal(again.unchanged, 3);
    assert.equal(text(store.get('reactpodcast/people/ana.jpg').body), 'JPEG 400x400 q85 of PHOTO ana x');
  } finally { globalThis.fetch = realFetch; }
});

test('person-photos job: batch takes the least recently checked first', async () => {
  const realFetch = globalThis.fetch;
  try {
    const people = ['a', 'b', 'c'].map((s) => ({ slug: s, image_key: `reactpodcast/people/${s}.jpg`, x: `https://twitter.com/${s}` }));
    const meta = { a: '2026-11-20T00:00:00Z', b: '2026-11-10T00:00:00Z', c: '2026-11-15T00:00:00Z' };
    const { env } = harness(people, Object.fromEntries(people.map((p) => [`https://unavatar.io/x/${p.slug}?fallback=false`, `PHOTO ${p.slug}`])),
      Object.fromEntries(people.map((p) => [p.image_key, { body: new Uint8Array(), customMetadata: { checkedAt: meta[p.slug] } }])));
    const s = await refreshPersonPhotos(env, { now: NOW, batch: 2 });
    assert.deepEqual(s.updated, ['b (x)', 'c (x)']);
  } finally { globalThis.fetch = realFetch; }
});
