import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { buildSeeds, fingerprint, canonicalJson, estimateUsd, contextPrompt, notesLinks } from '../src/transcription/seeds.js';
import { inputsFromData, loadInputsD1 } from '../src/transcription/inputs.js';
import { requestBody } from '../src/transcription/assemblyai.js';
import { submitRun, syncRun } from '../src/transcription/run.js';
import { nameSpeakers, toSegments } from '../src/transcription/result.js';
import { compare, align, findTerm, draftTokens } from '../src/transcription/diff.js';
import { inline } from '../scripts/transcribe-io.mjs';
import { parseArgs, renderReport } from '../scripts/transcribe.mjs';
import { JOBS } from '../src/jobs/index.js';

const root = new URL('../', import.meta.url);
const J = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const config = J('shows/transcription/reactpodcast.json');
const show = J('shows/reactpodcast.json');
const entities = J('data/reactpodcast/entities.json');
const episodes = (() => { const e = J('data/reactpodcast/episodes.json'); return e.episodes || e; })();

const person = (slug, name, role, aliases = [], links = {}) => ({ slug, name, role, aliases, links });
const sample = () => ({
  config: { contextName: 'Test Show', glossary: ['React', 'JSX', 'GraphQL', 'JAMstack'] },
  episode: { number: 9, slug: '9', title: '9: Ada Lovelace on Engines', summary: 'We talk about engines with Ada.', notesHtml: '<p><a href="https://x.dev">Analytical Engine</a> <a href="https://a.dev">The Problem of the Day</a> <a href="https://b.dev">A very long link text with many words</a> <a href="https://jamstack.org">JAMStack</a> <a href="https://c.dev">https://c.dev/raw</a></p>' },
  people: [person('host', 'Pat Host', 'host'), person('ada', 'Ada Lovelace', 'guest', [{ alias: 'Ada Byron', kind: 'former_name' }, { alias: 'Ada Lovelase', kind: 'typo' }, { alias: 'ADA', kind: 'variant' }, { alias: 'Countess', kind: 'spoken' }, { alias: 'Mystery', kind: null }], { website: 'https://www.ada.example', x: 'https://twitter.com/ada' })],
  sponsors: [{ slug: 'acme', name: 'Acme Cloud', url: 'https://acme.example/podcast?utm=1' }],
  episodeTerms: ['Difference Engine'],
});

describe('seed terms', () => {
  test('sources, alias kinds, filters and priority', () => {
    const r = buildSeeds(sample());
    assert.deepEqual(r.keyterms, ['Difference Engine', 'Pat Host', 'Ada Lovelace', 'Ada Byron', 'Countess', 'Acme Cloud', 'React', 'JSX', 'GraphQL', 'JAMstack', 'Analytical Engine', 'Engines']);
    assert.ok(!r.keyterms.some((t) => /example|x\.dev|jamstack\.org/.test(t)), 'never an href target');
    assert.ok(!r.keyterms.includes('Ada Lovelase'), 'typo aliases are never seeded');
    assert.ok(!r.keyterms.includes('ADA') && !r.keyterms.includes('Mystery'), 'variant and unclassified aliases are not seeded');
    assert.deepEqual(r.terms.find((t) => t.term === 'Ada Byron').sources, ['person:ada:former_name']);
    assert.deepEqual(r.conflicts, [{ kept: 'JAMstack', keptFrom: 'glossary', other: 'JAMStack', otherFrom: 'link' }]);
    const why = Object.fromEntries(r.dropped.map((d) => [d.term, d.why]));
    assert.equal(why['The Problem of the Day'], 'common words');
    assert.equal(why['A very long link text with many words'], 'more than 6 words');
    assert.equal(why.Ada, 'already inside a term');
    assert.ok(!r.keyterms.some((t) => /https?:/.test(t)));
    assert.deepEqual(r.aliases.map((a) => [a.alias, a.kind, a.seeded]), [['Ada Byron', 'former_name', true], ['Ada Lovelase', 'typo', false], ['ADA', 'variant', false], ['Countess', 'spoken', true], ['Mystery', 'unclassified', false]]);
  });
  test('visible link text only: rendered credits and sponsor CTAs count, hrefs never do', () => {
    const s = sample();
    s.sponsors[0].cta = 'Acme runs your stuff.';
    s.sponsors.push({ slug: 'quiet', name: 'Quiet Co', url: 'https://quiet.example' }); // no CTA: not rendered from entities
    const r = buildSeeds({ ...s, notesFromEntities: true });
    assert.ok(r.keyterms.includes('acme.example/podcast?utm=1') || r.keyterms.includes('acme.example/podcast'), JSON.stringify(r.keyterms));
    assert.ok(!r.keyterms.includes('quiet.example') && r.keyterms.includes('Quiet Co'));
    assert.ok(!r.keyterms.includes('ada.example'), 'a person website shows as "Website", so its domain is not seeded');
    assert.ok(r.dropped.some((d) => d.term === 'Website' && d.why === 'common words'));
    assert.ok(!buildSeeds(s).keyterms.includes('Acme Cloud') === false);
  });
  test('the glossary decides casing', () => {
    const s = sample(); s.people[0].name = 'chantastic'; s.config.glossary.push('Chantastic');
    const r = buildSeeds(s);
    assert.ok(r.keyterms.includes('Chantastic') && !r.keyterms.includes('chantastic'));
    assert.equal(r.keyterms.indexOf('Chantastic'), 1, 'keeps the person position');
    assert.deepEqual(r.conflicts.find((c) => c.kept === 'Chantastic'), { kept: 'Chantastic', keptFrom: 'glossary', other: 'chantastic', otherFrom: 'person:host' });
  });
  test('the description is the prompt, not key terms', () => {
    const p = contextPrompt(sample());
    assert.equal(p, 'Test Show episode 9: "Ada Lovelace on Engines". Pat Host talks with Ada Lovelace. We talk about engines with Ada.');
    assert.ok(!buildSeeds(sample()).keyterms.includes('We talk about engines with Ada'));
  });
  test('limits: <= 1000 terms, <= 6 words each', () => {
    const s = sample(); s.config.glossary = Array.from({ length: 1200 }, (_, i) => `Term${i}`);
    const r = buildSeeds(s);
    assert.equal(r.keyterms.length, 1000);
    assert.ok(r.dropped.some((d) => d.why === 'over 1000 terms'));
    for (const e of [51, 57, 61, 67].map((n) => buildSeeds({ config, ...inputsFromData(entities, episodes, n) }))) assert.ok(e.keyterms.every((t) => t.split(/\s+/).length <= 6 && t.length >= 3));
  });
  test('real data: alias kinds, extra seeds, link-text-only, glossary casing', () => {
    const k = (n) => buildSeeds({ config, ...inputsFromData(entities, episodes, n), notesFromEntities: show.notesFromEntities === true }).keyterms;
    assert.ok(k(57).includes('Emma Wedekind') && k(57).includes('Emma Bostian'));
    assert.ok(!k(61).includes('Rajuyn'));
    assert.ok(k(61).includes('Phani Raju') && !k(61).includes('phanatic.github.io'), 'website shows as "Website": not seeded');
    for (const t of ['Michel Weststrate', 'Immer', 'Mendix', 'Reactive Conf', 'spec.fm']) assert.ok(k(51).includes(t), t);
    assert.ok(!k(51).includes('Michel Westrate'), 'typo alias for Michel');
    assert.ok(!k(51).includes('michel.codes') && !k(51).includes('g2i.co') === false, 'g2i.co is the CTA link text');
    for (const t of ['Swizec Teller', 'Infinite Red', 'Toptal', 'reactpodcast.infinite.red', 'toptal.com/freelance/jobs']) assert.ok(k(67).includes(t), t);
    assert.ok(!k(67).includes('swizec.com') && !k(67).includes('toptal.com'));
    for (const n of [51, 61, 67]) { assert.ok(k(n).includes('Chantastic') && !k(n).includes('chantastic')); assert.ok(!k(n).includes('Packt')); }
  });
  test('notes links decode entities', () => {
    assert.deepEqual(notesLinks('<a href="https://a.b/?x=1&amp;y=2">Tom &amp; Jerry</a>'), [{ href: 'https://a.b/?x=1&y=2', text: 'Tom & Jerry' }]);
  });
  test('fingerprint is order-independent and changes with the hints', async () => {
    assert.equal(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] }), '{"a":[2,{"c":2,"d":1}],"b":1}');
    assert.equal(await fingerprint({ a: 1, b: 2 }), await fingerprint({ b: 2, a: 1 }));
    assert.notEqual(await fingerprint({ k: ['A'] }), await fingerprint({ k: ['A', 'B'] }));
  });
  test('cost', () => {
    assert.equal(estimateUsd(3600, config.pricing), 0.33);
    assert.equal(estimateUsd(3600, config.pricing, { keyterms: false, prompt: false }), 0.23);
    assert.equal(estimateUsd(1800, config.pricing, { keyterms: true, prompt: false, speakerLabels: true }), 0.14);
  });
  test('provider request', () => {
    assert.deepEqual(requestBody({ audioUrl: 'https://m/a.mp3', model: 'm1', keyterms: ['A'], prompt: 'P', webhook: { url: 'https://h', headerName: 'x-h', headerValue: 's' } }),
      { audio_url: 'https://m/a.mp3', speech_models: ['m1'], speaker_labels: true, punctuate: true, format_text: true, keyterms_prompt: ['A'], prompt: 'P', webhook_url: 'https://h', webhook_auth_header_name: 'x-h', webhook_auth_header_value: 's' });
    assert.ok(!('keyterms_prompt' in requestBody({ audioUrl: 'u', model: 'm' })));
  });
});

// In-memory D1 (all migrations) + R2 + AssemblyAI.
function harness({ month = '2026-11' } = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('migrations/', root)).sort()) db.exec(readFileSync(new URL(`migrations/${f}`, root), 'utf8'));
  const ins = (sql, ...p) => db.prepare(sql).run(...p);
  ins(`INSERT INTO episodes (show_id, number, guid, title, pub_date, published_at, duration, duration_seconds, audio_key, audio_bytes, audio_type, slug, summary, content_html)
       VALUES ('reactpodcast', 61, 'g61', '61: Phani Raju on the GitHub Package Registry', 'x', '2019-08-29T12:00:00Z', '00:48:34', 2914, 'reactpodcast/audio/061.mp3', 1, 'audio/mpeg', '61', 'This week we sit down with Phani Raju.', '<a href="https://github.blog">The GitHub Blog</a>')`);
  ins("INSERT INTO people (slug, name) VALUES ('chantastic', 'chantastic'), ('phani-raju', 'Phani Raju')");
  ins("INSERT INTO person_aliases (alias, person_slug, kind) VALUES ('Rajuyn', 'phani-raju', 'typo'), ('Michael Chan', 'chantastic', 'spoken')");
  ins("INSERT INTO person_links (person_slug, kind, url) VALUES ('phani-raju', 'website', 'https://phanatic.github.io')");
  ins("INSERT INTO episode_people (show_id, episode_guid, person_slug, role, position) VALUES ('reactpodcast', 'g61', 'chantastic', 'host', 0), ('reactpodcast', 'g61', 'phani-raju', 'guest', 1)");
  const liveSegments = [{ start_ms: 0, end_ms: 4000, speaker: 'A', speaker_name: 'Michael Chan', text: 'Welcome Funny Raju.' }, { start_ms: 4000, end_ms: 9000, speaker: 'B', speaker_name: 'Phani Raju', text: 'Thanks, my site is fnatic.github.io.' }];
  const liveSpeakers = [{ label: 'A', name: 'Michael Chan', slug: 'michael-chan', talk_time_ms: 4000, turns: 1 }, { label: 'B', name: 'Phani Raju', slug: 'phani-raju', talk_time_ms: 5000, turns: 1 }];
  ins(`INSERT INTO transcripts (show_id, slug, guid, assemblyai_id, speech_model, text, segments, speakers, speaker_map, audio_duration_seconds, r2_json_key, created_at, updated_at)
       VALUES ('reactpodcast', '61', 'g61', 'live-61', 'assemblyai-stt-3-7', 'Welcome Funny Raju. Thanks, my site is fnatic.github.io.', ?, ?, '{"A":"Michael Chan","B":"Phani Raju"}', 2914, 'transcripts/61.json', 't', 't')`, JSON.stringify(liveSegments), JSON.stringify(liveSpeakers));
  const liveRow = () => db.prepare("SELECT * FROM transcripts WHERE slug = '61'").get();
  const media = new Map([['reactpodcast/audio/061.mp3', { body: 'mp3', etag: 'etag61' }]]);
  const calls = [];
  const results = new Map();
  let n = 0;
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body && JSON.parse(init.body) });
    if (init.method === 'POST') { const id = `tx${++n}`; results.set(id, { id, status: 'queued', req: JSON.parse(init.body) }); return new Response(JSON.stringify({ id, status: 'queued' })); }
    const id = url.split('/').pop();
    return new Response(JSON.stringify(results.get(id)));
  };
  const io = {
    db: { all: async (sql, p = []) => db.prepare(sql).all(...p), run: async (sql, p = []) => { db.prepare(sql).run(...p); }, chunk: 25 },
    media: { head: async (k) => (media.has(k) ? { etag: media.get(k).etag, size: 3 } : null), get: async (k) => media.get(k)?.body ?? null, put: async (k, body) => { media.set(k, { body }); } },
    fetch, apiKey: 'test-key', now: () => new Date(`${month}-15T12:00:00Z`), log: () => {},
  };
  const complete = (id, words) => {
    const utterances = [{ speaker: 'A', start: 0, end: 4000, text: words.slice(0, 3).map((w) => w[0]).join(' ') }, { speaker: 'B', start: 4000, end: 9000, text: words.slice(3).map((w) => w[0]).join(' ') }];
    results.set(id, { id, status: 'completed', speech_model_used: 'assemblyai-stt-3-7', audio_duration: 2914, text: words.map((w) => w[0]).join(' '), utterances, words: words.map(([text, start], i) => ({ text, start, end: start + 300, speaker: i < 3 ? 'A' : 'B' })) });
  };
  return { db, io, media, calls, results, complete, liveRow, ctx: { show, config } };
}
const DRAFT_WORDS = [['Welcome', 0], ['Phani', 600], ['Raju.', 1100], ['Thanks,', 4000], ['my', 4500], ['site', 4800], ['is', 5100], ['phanatic.github.io.', 5400]];

describe('transcribe job (fake D1/R2/provider)', () => {
  test('loads D1 inputs with alias kinds', async () => {
    const h = harness();
    const { inputs, missing } = await loadInputsD1(h.io.db, 'reactpodcast', ['61', '999']);
    assert.deepEqual(missing, ['999']);
    assert.deepEqual(inputs[0].people.map((p) => [p.slug, p.role, p.aliases]), [['chantastic', 'host', [{ alias: 'Michael Chan', kind: 'spoken' }]], ['phani-raju', 'guest', [{ alias: 'Rajuyn', kind: 'typo' }]]]);
  });
  test('dry run plans and spends nothing', async () => {
    const h = harness();
    const r = await submitRun(h.io, h.ctx, { episodes: [61], dryRun: true });
    assert.equal(h.calls.length, 0);
    assert.equal(h.db.prepare('SELECT COUNT(*) n FROM transcript_versions').get().n, 0);
    assert.equal(r.runUsd, estimateUsd(2914, config.pricing));
    assert.ok(r.episodes[0].keyterms > 40);
  });
  test('caps refuse the whole run before anything is sent', async () => {
    const h = harness();
    await assert.rejects(submitRun(h.io, h.ctx, { episodes: [61], maxRunUsd: 0.1 }), /over the run cap/);
    h.db.prepare(`INSERT INTO transcript_versions (show_id, slug, version, status, fingerprint, provider_id, params, cost_estimate_usd, created_at, updated_at) VALUES ('reactpodcast', '1', 1, 'completed', 'f', 'old', '{}', 9.9, '2026-11-01T00:00:00Z', 'x')`).run();
    await assert.rejects(submitRun(h.io, h.ctx, { episodes: [61] }), /over the month cap/);
    await assert.rejects(submitRun(h.io, h.ctx, { episodes: [1, 2, 3, 4, 5, 6] }), /maxEpisodesPerRun/);
    assert.equal(h.calls.length, 0);
    const next = harness({ month: '2026-12' }); // a new month starts from zero
    next.db.prepare(`INSERT INTO transcript_versions (show_id, slug, version, status, fingerprint, provider_id, params, cost_estimate_usd, created_at, updated_at) VALUES ('reactpodcast', '1', 1, 'completed', 'f', 'old', '{}', 9.9, '2026-11-01T00:00:00Z', 'x')`).run();
    assert.equal((await submitRun(next.io, next.ctx, { episodes: [61], dryRun: true })).monthSpentUsd, 0);
  });
  test('submit -> sync writes a NEW draft version; live is untouched; same fingerprint skips', async () => {
    const h = harness();
    const before = h.liveRow();
    const r = await submitRun(h.io, h.ctx, { episodes: [61] });
    assert.equal(r.episodes[0].version, 1);
    const sent = h.calls[0].body;
    assert.deepEqual(sent.speech_models, ['assemblyai-stt-3-7']);
    assert.equal(sent.audio_url, 'https://chantastic.fm/media/reactpodcast/audio/061.mp3');
    assert.ok(sent.keyterms_prompt.includes('Phani Raju') && !sent.keyterms_prompt.includes('phanatic.github.io') && !sent.keyterms_prompt.includes('Rajuyn'));
    assert.match(sent.prompt, /Phani Raju/);
    assert.equal((await syncRun(h.io, h.ctx, {})).pending, 1, 'still queued');
    h.complete('tx1', DRAFT_WORDS);
    const s = await syncRun(h.io, h.ctx, {});
    assert.equal(s.results[0].status, 'completed');
    const v = h.db.prepare("SELECT * FROM transcript_versions WHERE slug = '61' AND version = 1").get();
    assert.equal(v.status, 'completed');
    assert.equal(v.provider_id, 'tx1');
    assert.equal(v.r2_json_key, 'reactpodcast/transcripts/versions/61/1.json');
    assert.ok(JSON.parse(v.segments).length === 2 && v.text.includes('phanatic.github.io'), 'chunked columns round-trip');
    assert.deepEqual(JSON.parse(v.speaker_map), { A: 'Michael Chan', B: 'Phani Raju' });
    assert.ok(h.media.has('reactpodcast/transcripts/versions/61/1.vtt') && h.media.has('reactpodcast/transcripts/versions/61/1.md'));
    assert.deepEqual(h.liveRow(), before, 'live transcripts row unchanged');
    const again = await submitRun(h.io, h.ctx, { episodes: [61] });
    assert.match(again.episodes[0].skipped, /same fingerprint as version 1/);
    assert.equal(h.calls.filter((c) => c.method === 'POST').length, 1, 'no second submission');
  });
  test('forced failures leave live untouched and do not block a retry', async () => {
    const h = harness();
    const before = h.liveRow();
    await submitRun(h.io, h.ctx, { episodes: [61] });
    h.complete('tx1', DRAFT_WORDS);
    const s = await syncRun(h.io, h.ctx, { forceFailure: 'store' });
    assert.equal(s.results[0].status, 'failed');
    assert.equal(h.db.prepare("SELECT status FROM transcript_versions WHERE version = 1").get().status, 'failed');
    assert.ok(![...h.media.keys()].some((k) => k.includes('/versions/')), 'nothing written to R2');
    assert.deepEqual(h.liveRow(), before);
    const retry = await submitRun(h.io, h.ctx, { episodes: [61] });
    assert.equal(retry.episodes[0].version, 2, 'failed versions do not count for the fingerprint skip');
    // provider-side failure
    h.results.set('tx2', { id: 'tx2', status: 'error', error: 'Download error, unable to download' });
    assert.equal((await syncRun(h.io, h.ctx, {})).results[0].status, 'failed');
    assert.match(h.db.prepare('SELECT error FROM transcript_versions WHERE version = 2').get().error, /Download error/);
    const spent = (await submitRun(h.io, h.ctx, { episodes: [61], dryRun: true, force: true })).monthSpentUsd;
    assert.equal(spent, estimateUsd(2914, config.pricing), 'the store failure (v1, billed) counts; the provider failure (v2) does not');
    // 'audio' sends a URL that does not exist
    const h2 = harness();
    await submitRun(h2.io, h2.ctx, { episodes: [61], forceFailure: 'audio' });
    assert.match(h2.calls[0].body.audio_url, /does-not-exist/);
  });
  test('a hand-edited live transcript is skipped unless the run approves it; promote refuses too', async () => {
    const h = harness();
    h.db.prepare("UPDATE transcripts SET hand_edited = 1, hand_edit_note = 'name pass' WHERE slug = '61'").run();
    const r = await submitRun(h.io, h.ctx, { episodes: [61] });
    assert.match(r.episodes[0].skipped, /hand-edited \(name pass\); needs approval/);
    assert.equal(h.calls.length, 0);
    assert.equal(r.runUsd, 0);
    const ok = await submitRun(h.io, h.ctx, { episodes: [61], approveHandEdited: ['61'] });
    assert.equal(ok.episodes[0].handEditApproved, true);
    assert.equal(ok.episodes[0].version, 1);
    assert.equal(h.db.prepare("SELECT hand_edited FROM transcripts WHERE slug = '61'").get().hand_edited, 1, 'flag untouched');
  });
  test('submit errors mark the version failed', async () => {
    const h = harness();
    h.io.fetch = async () => new Response('{"error":"bad key"}', { status: 401 });
    const r = await submitRun(h.io, h.ctx, { episodes: [61] });
    assert.match(r.episodes[0].failed, /HTTP 401 bad key/);
    assert.equal(h.db.prepare('SELECT status, provider_id FROM transcript_versions').get().status, 'failed');
    assert.equal((await submitRun(h.io, h.ctx, { episodes: [61], dryRun: true })).monthSpentUsd, 0, 'never reached the provider: no spend');
  });
});

describe('speakers and comparison', () => {
  test('speaker labels take the live speaker they overlap most', () => {
    const segs = toSegments({ utterances: [{ speaker: 'X', start: 0, end: 3900, text: 'hi' }, { speaker: 'Y', start: 4100, end: 9000, text: 'yo' }, { speaker: 'Z', start: 20000, end: 21000, text: 'ad' }] });
    const r = nameSpeakers(segs, { segments: [{ start_ms: 0, end_ms: 4000, speaker: 'A', speaker_name: 'Host' }, { start_ms: 4000, end_ms: 9000, speaker: 'B', speaker_name: 'Guest' }], speakers: [{ label: 'A', name: 'Host', slug: 'host' }] });
    assert.deepEqual(r.speakerMap, { X: 'Host', Y: 'Guest', Z: 'Speaker Z' });
    assert.equal(r.speakers[0].slug, 'host');
    assert.equal(r.doubts.length, 1);
  });
  test('alignment', () => {
    const t = (s) => s.split(' ').map((w) => ({ w, n: w.toLowerCase() }));
    assert.deepEqual(align(t('a b c d e'), t('a x c d e f')).map((o) => [o.op, o.a, o.b]), [['eq', [0, 1], [0, 1]], ['chg', [1, 2], [1, 2]], ['eq', [2, 5], [2, 5]], ['chg', [5, 5], [5, 6]]]);
  });
  test('term finding: exact, glued/domain, near', () => {
    const toks = draftTokens({ words: ['Hi', 'Swizzic', 'Steller,', 'see', 'swizec.com', 'and', 'Swizec', 'Teller.'].map((text, i) => ({ text, start: i * 100 })) });
    const r = findTerm(toks, 'Swizec Teller');
    assert.deepEqual(r.exact.map((x) => x.i), [6]);
    assert.deepEqual(r.near.map((x) => x.i), [1]);
    assert.deepEqual(findTerm(toks, 'swizec.com').exact.map((x) => x.i), [4]);
  });
  test('compare: counts, expected fixes, name changes, regressions', () => {
    const live = { segments: [{ start_ms: 0, end_ms: 9000, speaker: 'A', speaker_name: 'Host', text: 'Welcome Funny Raju to React Podcast. We love GraphQL and dogs today.' }] };
    const words = 'Welcome Phani Raju to React Podcast. We love Graph Kuel and dogs today.'.split(' ').map((text, i) => ({ text, start: i * 500 }));
    const r = compare({ live, draft: { words }, keyterms: ['Phani Raju', 'GraphQL', 'React Podcast'], expected: [{ term: 'Phani Raju' }, { term: 'GraphQL' }], dict: new Set(['welcome', 'to', 'we', 'love', 'and', 'dogs', 'today', 'funny']) });
    assert.deepEqual(r.words, { live: 12, draft: 13, removed: 2, added: 3, changedHunks: 2, casingOrPunctuationOnly: 0, diffRate: 20.8 });
    assert.deepEqual(r.fixes.map((f) => [f.term, f.live.exact, f.draft.exact, f.verdict]), [['Phani Raju', 0, 1, 'landed'], ['GraphQL', 1, 0, 'REGRESSED']]);
    const fix = r.changes.find((c) => c.kind === 'term-gained');
    assert.deepEqual([fix.live, fix.draft, fix.gained, fix.draftMs], ['Funny', 'Phani', ['Phani Raju'], 500]);
    assert.ok(r.regressions.some((c) => c.kind === 'regression:term-lost' && c.live === 'GraphQL' && c.draft === 'Graph Kuel'));
    const md = renderReport({ slug: '9', episode: { title: 'T' }, live: { provider_id: 'l', model: 'm' }, draft: { version: 1, provider_id: 'd', model: 'm', cost_usd: 0.1, speakers: [], keyterms: 3 }, ...r });
    assert.match(md, /\| Phani Raju \| 0 \(0\) \| 1 \(0\) \| \*\*landed\*\* \|/);
    assert.match(md, /## Regressions/);
  });
});

test('over-correction check lists every seeded term that replaced a different capitalised word', () => {
  const live = { segments: [{ start_ms: 0, end_ms: 9000, speaker: 'A', speaker_name: 'H', text: 'I work at Mendix. Thanks Funny Raju. We use Immer.' }] };
  const words = 'I work at MobX. Thanks Phani Raju. We use Immer.'.split(' ').map((text, i) => ({ text, start: i * 500 }));
  const r = compare({ live, draft: { words }, keyterms: ['MobX', 'Phani Raju', 'Immer'], dict: new Set(['i', 'work', 'at', 'thanks', 'we', 'use', 'funny']) });
  assert.deepEqual(r.overCorrections.map((c) => [c.live, c.draft, c.overCorrection.terms, c.overCorrection.oldWords, c.overCorrection.soundsAlike]),
    [['Mendix.', 'MobX.', ['MobX'], ['Mendix.'], false], ['Funny', 'Phani', ['Phani Raju'], ['Funny'], true]]);
});

test('compare: hint overreach and lost names are flagged for review', () => {
  const live = { segments: [{ start_ms: 0, end_ms: 9000, speaker: 'A', speaker_name: 'H', text: 'I work at Mendix today. It was a Packt book. Visit reactpodcast.com/67 now.' }] };
  const words = 'I work at MobX today. It was a Packed book. Visit reactpodcast.infinite.red now.'.split(' ').map((text, i) => ({ text, start: i * 500 }));
  const r = compare({ live, draft: { words }, keyterms: ['MobX', 'reactpodcast.infinite.red'], dict: new Set(['i', 'work', 'at', 'today', 'it', 'was', 'a', 'packed', 'book', 'visit', 'now']) });
  assert.deepEqual(r.changes.map((c) => [c.live, c.draft, c.kind]), [['Mendix', 'MobX', 'review:hint-replaced-name'], ['Packt', 'Packed', 'regression?:name-lost'], ['reactpodcast.com/67', 'reactpodcast.infinite.red', 'review:hint-replaced-domain']]);
  assert.equal(r.review.length, 2);
});

describe('CLI helpers and registry', () => {
  test('wrangler parameter inlining quotes safely', () => {
    assert.equal(inline('SELECT ? , ?, ?, ?', ["it's", 3, null, true]), "SELECT 'it''s' , 3, NULL, 1");
    assert.throws(() => inline('SELECT ?', []), /too few/);
    assert.throws(() => inline('SELECT 1', [1]), /too many/);
  });
  test('args', () => {
    assert.deepEqual(parseArgs(['run', '61', '51', '--dry-run', '--max-usd', '1.5', '--expect', 'A B', '--expect', 'C']), { _: ['run', '61', '51'], expect: ['A B', 'C'], dryRun: true, maxUsd: '1.5' });
  });
  test('transcribe jobs are registered, on demand only', () => {
    for (const name of ['transcribe', 'transcribe-sync']) { const j = JOBS.find((x) => x.name === name); assert.ok(j); assert.equal(j.cron, undefined); }
  });
});
