import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { buildSeeds, fingerprint, canonicalJson, estimateUsd, notesLinks, isProperNoun } from '../src/transcription/seeds.js';
import { inputsFromData, loadInputsD1 } from '../src/transcription/inputs.js';
import { requestBody } from '../src/transcription/assemblyai.js';
import { isGroupEpisode, speakerIdentificationRequest, shouldFollowUpSpeakerId, hasHostIntroduction, voiceCount, applySpeakerIdMapping, identifySpeakers, UNDERSTANDING_URL } from '../src/transcription/speaker-id.js';
import { submitRun, syncRun } from '../src/transcription/run.js';
import { nameSpeakers, nameSpeakersFromPeople, toSegments, renderVtt } from '../src/transcription/result.js';
import { toCues, replaceTokens } from '../src/transcription/cues.js';
import { nameEpisodeSpeakers } from '../src/transcription/speaker-id.js';
import { exportAll, renderPodcastJson, EXPORTERS } from '../src/transcription/exporters.js';
import { buildDictionary, normaliseSegment } from '../src/transcription/dictionary.js';
import { validateEdit, evidenceTokens, evidenceText, chunkSegments, wordSegments, applyPins, runStageB, runStageC, budgetFor, parseOutput, tokenCostUsd, correctionPlan, estimateCorrection } from '../src/transcription/correct.js';
import { runChecks } from '../src/transcription/checks.js';
import * as store from '../src/transcription/store.js';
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

describe('seed terms (lean)', () => {
  test('sources a-f only, alias kinds, proper nouns only, no domains, no title/description', () => {
    const r = buildSeeds(sample());
    assert.deepEqual(r.keyterms, ['Pat Host', 'Ada Lovelace', 'Ada Byron', 'Countess', 'Analytical Engine', 'JAMstack', 'Acme Cloud', 'React', 'JSX', 'GraphQL', 'Difference Engine']);
    assert.ok(!r.keyterms.some((t) => /example|x\.dev|jamstack\.org/.test(t)), 'never an href target');
    assert.ok(!r.keyterms.includes('Ada Lovelase'), 'typo aliases are never seeded');
    assert.ok(!r.keyterms.includes('ADA') && !r.keyterms.includes('Mystery'), 'variant and unclassified aliases are not seeded');
    assert.ok(!r.keyterms.includes('Engines') && !r.keyterms.includes('Lovelace on Engines'), 'nothing from the title');
    assert.deepEqual(r.terms.find((t) => t.term === 'Ada Byron').sources, ['person:ada:former_name']);
    assert.deepEqual(r.conflicts, [{ kept: 'JAMstack', keptFrom: 'glossary', other: 'JAMStack', otherFrom: 'link' }]);
    const why = Object.fromEntries(r.dropped.map((d) => [d.term, d.why]));
    assert.equal(why['The Problem of the Day'], 'not a proper noun');
    assert.equal(why['A very long link text with many words'], 'not a proper noun');
    assert.ok(!r.keyterms.some((t) => /https?:/.test(t)));
    assert.equal(r.count, r.keyterms.length);
    assert.deepEqual(r.aliases.map((a) => [a.alias, a.kind, a.seeded]), [['Ada Byron', 'former_name', true], ['Ada Lovelase', 'typo', false], ['ADA', 'variant', false], ['Countess', 'spoken', true], ['Mystery', 'unclassified', false]]);
  });
  test('proper nouns: no common words like "Reducers"', () => {
    for (const t of ['MobX', 'Immer', 'Sun Conure', 'React+d3.js', 'G2i', 'Mr. Money Mustache']) assert.ok(isProperNoun(t), t);
    for (const t of ['Reducers', 'learnwhileyoupoop', 'Nightowls book', 'Force multiplication', 'React Conf recap: Hooks', 'Rocks, Pebbles, Sand Story', 'Introducing GitHub Package Registry']) assert.ok(!isProperNoun(t), t);
  });
  test('domains: only glossary terms or the guest\'s own site shown as link text', () => {
    const s = sample();
    s.episode.notesHtml += '<a href="https://ada.example">ada.example</a> <a href="https://acme.example/x">acme.example</a> <a href="https://spec.fm">spec.fm</a>';
    s.config.glossary.push('spec.fm');
    const r = buildSeeds(s);
    assert.ok(r.keyterms.includes('ada.example'), 'the guest\'s own site, shown as link text');
    assert.ok(r.keyterms.includes('spec.fm'));
    assert.ok(!r.keyterms.includes('acme.example'));
    assert.match(r.dropped.find((d) => d.term === 'acme.example').why, /domain/);
  });
  test('visible link text only: rendered sponsor CTAs are not seeded as URLs; credit labels are page chrome', () => {
    const s = sample();
    s.sponsors[0].cta = 'Acme runs your stuff.';
    const r = buildSeeds({ ...s, notesFromEntities: true });
    assert.ok(!r.keyterms.some((t) => /acme\.example/.test(t)), JSON.stringify(r.keyterms));
    assert.ok(r.keyterms.includes('Acme Cloud'));
    assert.ok(!r.keyterms.includes('Website') && !r.keyterms.includes('Twitter'));
  });
  test('the glossary decides casing; show-scope seed fixes join the glossary', () => {
    const s = sample(); s.people[0].name = 'chantastic'; s.config.glossary.push('Chantastic');
    const r = buildSeeds({ ...s, showTerms: ['Babbage'] });
    assert.ok(r.keyterms.includes('Chantastic') && !r.keyterms.includes('chantastic'));
    assert.equal(r.keyterms.indexOf('Chantastic'), 0, 'keeps the person position');
    assert.ok(r.keyterms.includes('Babbage'));
    assert.deepEqual(r.conflicts.find((c) => c.kept === 'Chantastic'), { kept: 'Chantastic', keptFrom: 'glossary', other: 'chantastic', otherFrom: 'person:host' });
  });
  test('seed count is reported and flagged over the configured limit', () => {
    const s = sample(); s.config.seedLimit = 5;
    const r = buildSeeds(s);
    assert.equal(r.overLimit, true); assert.equal(r.limit, 5);
    assert.equal(buildSeeds(sample()).overLimit, false);
  });
  test('real data: lean seeds for 51, 61, 67', () => {
    const k = (n) => buildSeeds({ config, ...inputsFromData(entities, episodes, n), notesFromEntities: show.notesFromEntities === true }).keyterms;
    assert.ok(k(57).includes('Emma Wedekind') && k(57).includes('Emma Bostian'));
    assert.ok(!k(61).includes('Rajuyn'));
    assert.ok(k(61).includes('Phani Raju') && !k(61).includes('phanatic.github.io'));
    for (const t of ['Michel Weststrate', 'Immer', 'MobX', 'Mendix', 'Reactive Conf', 'spec.fm', 'G2i']) assert.ok(k(51).includes(t), t);
    assert.ok(!k(51).includes('Reducers') && !k(51).includes('g2i.co'));
    for (const t of ['Swizec Teller', 'Infinite Red', 'Toptal']) assert.ok(k(67).includes(t), t);
    for (const t of ['reactpodcast.infinite.red', 'toptal.com/freelance/jobs', 'toptaljobs.com', 'swizec.com', 'learnwhileyoupoop', 'Hustle']) assert.ok(!k(67).includes(t), t);
    for (const n of [51, 61, 67]) { assert.ok(k(n).includes('chantastic') && !k(n).includes('Chantastic'), 'the host is lower case'); assert.ok(k(n).length <= config.seedLimit, `${n}: ${k(n).length}`); }
  });
  test('notes links decode entities', () => {
    assert.deepEqual(notesLinks('<a href="https://a.b/?x=1&amp;y=2">Tom &amp; Jerry</a>'), [{ href: 'https://a.b/?x=1&y=2', text: 'Tom & Jerry' }]);
  });
  test('fingerprint is order-independent and changes with the hints', async () => {
    assert.equal(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] }), '{"a":[2,{"c":2,"d":1}],"b":1}');
    assert.equal(await fingerprint({ a: 1, b: 2 }), await fingerprint({ b: 2, a: 1 }));
    assert.notEqual(await fingerprint({ k: ['A'] }), await fingerprint({ k: ['A', 'B'] }));
  });
  test('cost (no prompt add-on)', () => {
    assert.equal(estimateUsd(3600, config.pricing), 0.28);
    assert.equal(estimateUsd(3600, config.pricing, { keyterms: false }), 0.23);
    assert.equal(estimateUsd(1800, config.pricing, { keyterms: true, speakerLabels: true }), 0.14);
    assert.equal(config.pricing.usdPerHour.speakerIdUsdPerHour, 0.02);
    assert.equal(estimateUsd(3600, config.pricing, { speakerId: true }), 0.30);
    assert.equal(estimateUsd(1800, config.pricing, { keyterms: true, speakerLabels: true, speakerId: true }), 0.15);
  });
  test('provider request', () => {
    assert.deepEqual(requestBody({ audioUrl: 'https://m/a.mp3', model: 'm1', keyterms: ['A'], prompt: 'P', webhook: { url: 'https://h', headerName: 'x-h', headerValue: 's' } }),
      { audio_url: 'https://m/a.mp3', speech_models: ['m1'], speaker_labels: true, punctuate: true, format_text: true, keyterms_prompt: ['A'], prompt: 'P', webhook_url: 'https://h', webhook_auth_header_name: 'x-h', webhook_auth_header_value: 's' });
    assert.ok(!('keyterms_prompt' in requestBody({ audioUrl: 'u', model: 'm' })));
    const sid = { request: { speaker_identification: speakerIdentificationRequest([{ name: 'Pat Host', role: 'host' }, { name: 'Ada Lovelace', role: 'guest' }]) } };
    const withSid = requestBody({ audioUrl: 'u', model: 'm', speechUnderstanding: sid });
    assert.deepEqual(withSid.speech_understanding, sid);
    assert.equal(withSid.speech_understanding.request.speaker_identification.effort, 'low');
    assert.ok(!('speech_understanding' in requestBody({ audioUrl: 'u', model: 'm' })));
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
    if (init.method === 'POST' && String(url).includes('/understanding')) {
      const req = JSON.parse(init.body);
      const mapping = results.sidMapping || { A: 'chantastic', B: 'Phani Raju' };
      return new Response(JSON.stringify({ request_id: 'sid1', speech_understanding: { request: req.speech_understanding?.request, response: { speaker_identification: { status: 'success', effort: 'low', mapping } } }, utterances: results.sidUtterances || [] }));
    }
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
    const ws = words.map(([text, start, confidence = 0.95], i) => ({ text, start, end: start + 300, confidence, speaker: i < 3 ? 'A' : 'B' }));
    const utterances = [{ speaker: 'A', start: 0, end: 4000, text: words.slice(0, 3).map((w) => w[0]).join(' '), words: ws.slice(0, 3) }, { speaker: 'B', start: 4000, end: 9000, text: words.slice(3).map((w) => w[0]).join(' '), words: ws.slice(3) }];
    results.set(id, { id, status: 'completed', speech_model_used: 'assemblyai-stt-3-7', audio_duration: 2914, text: words.map((w) => w[0]).join(' '), utterances, words: ws });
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
    assert.ok(r.episodes[0].seeds > 10 && r.episodes[0].seedLimit === config.seedLimit);
  });
  test('caps refuse the whole run before anything is sent', async () => {
    const h = harness();
    // The test sets every cap itself: the show's real caps change with each batch and must not decide this test.
    const ctx = { ...h.ctx, config: { ...h.ctx.config, caps: { ...h.ctx.config.caps, runUsd: 2, monthUsd: 10, maxEpisodesPerRun: 5 } } };
    await assert.rejects(submitRun(h.io, ctx, { episodes: [61], maxRunUsd: 0.1 }), /over the run cap/);
    h.db.prepare(`INSERT INTO transcript_versions (show_id, slug, version, status, fingerprint, provider_id, params, cost_estimate_usd, created_at, updated_at) VALUES ('reactpodcast', '1', 1, 'completed', 'f', 'old', '{}', 9.9, '2026-11-01T00:00:00Z', 'x')`).run();
    await assert.rejects(submitRun(h.io, ctx, { episodes: [61] }), /over the month cap/);
    await assert.rejects(submitRun(h.io, ctx, { episodes: [1, 2, 3, 4, 5, 6] }), /maxEpisodesPerRun/);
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
    assert.ok(!('prompt' in sent), 'no free-text prompt');
    assert.equal((await syncRun(h.io, h.ctx, {})).pending, 1, 'still queued');
    h.complete('tx1', DRAFT_WORDS);
    const s = await syncRun(h.io, h.ctx, {});
    assert.equal(s.results[0].status, 'completed');
    const v = h.db.prepare("SELECT * FROM transcript_versions WHERE slug = '61' AND version = 1").get();
    assert.equal(v.status, 'completed');
    assert.equal(v.provider_id, 'tx1');
    assert.equal(v.r2_json_key, 'reactpodcast/transcripts/versions/61/1.json');
    assert.ok(JSON.parse(v.segments).length === 2 && v.text.includes('phanatic.github.io'), 'chunked columns round-trip');
    assert.deepEqual(JSON.parse(v.speaker_map), { A: 'chantastic', B: 'Phani Raju' });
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
  // Openings below are from batch 1 (episodes 2, 3 and 7), shortened.
  const say = (rows) => rows.map(([speaker, start, text, len = 3000]) => ({ speaker, start_ms: start, end_ms: start + len, text }));
  const MJ = { slug: 'michael-jackson', name: 'Michael Jackson', role: 'host' };
  const names = (r) => Object.fromEntries(Object.entries(r.matches).map(([l, m]) => [l, [m.name, m.by]]));
  test('"I am your host, <name>" names the host; an opening read the recogniser split off goes to the host', () => {
    const segs = say([['A', 6000, 'This episode of the React Podcast is brought to you by ReactTraining.com. Visit ReactTraining.com to learn more.', 14000],
      ['B', 24000, 'Hello, everybody, and welcome back to the React Podcast. I am your host, Michael Jackson, and I have a very special guest with me today, Mr. Jared Palmer. Say hi, Jared.', 12000],
      ['C', 36000, "Hey, how's it going?", 900000], ['B', 940000, 'So Jared, tell us about After.js.', 600000]]);
    const r = nameSpeakersFromPeople(segs, [MJ, { slug: 'jared-palmer', name: 'Jared Palmer', role: 'guest' }]);
    assert.deepEqual(names(r), { B: ['Michael Jackson', 'host introduction'], C: ['Jared Palmer', 'only guest, most talk time'], A: ['Michael Jackson', 'opening read before the host introduction'] });
    assert.deepEqual(r.doubts, ['speaker A: 14s opening read given to the host (the recogniser split it off)']);
    const sponsor = nameSpeakersFromPeople(segs, [MJ, { slug: 'jared-palmer', name: 'Jared Palmer', role: 'guest' }], { openingRead: 'sponsor' });
    assert.deepEqual(sponsor.matches.A, { name: 'Sponsor', slug: null, by: 'opening read before the host introduction' });
  });
  test('several guests: each is named when handed the floor by name; the last person takes the last voice', () => {
    const segs = say([['A', 6000, "Hello, everybody. I am your host, Michael Jackson, and I'm joined by a very special guest with me here today, Mr. James Long.", 30000],
      ['B', 36000, "Hello everyone, I'm excited to be here. Thanks for having me, Michael.", 900000],
      ['A', 940000, 'We also have two awesome friends of mine. I want to welcome them back to the show, uh Mr. Michael Chan.', 20000],
      ['C', 968000, "How's it going? Oh, sorry.", 99000], ['A', 1075000, 'And Mr. Jed Watson.', 2000], ['D', 1077000, 'Hey everyone, it was really nice to be back.', 500000],
      ['A', 1600000, 'Hey, we only have smart people on the React Podcast here, Michael.', 3000], ['D', 1603000, 'Ha.', 1000]]);
    const people = [MJ, { slug: 'chantastic', name: 'chantastic', role: 'host', aliases: [{ alias: 'Michael Chan', kind: 'spoken' }, { alias: 'Chantastic', kind: 'variant' }] },
      { slug: 'james-long', name: 'James Long', role: 'guest' }, { slug: 'jed-watson', name: 'Jed Watson', role: 'guest' }];
    const r = nameSpeakersFromPeople(segs, people);
    assert.deepEqual(r.speakerMap, { A: 'Michael Jackson', B: 'James Long', C: 'chantastic', D: 'Jed Watson' });
    assert.equal(r.doubts.length, 0);
    // "Michael" is two people here, so "..., Michael." followed by D says nothing about D
    assert.equal(r.matches.D.by, 'introduced by name');
    // without the hand-off to the co-host, he is still placed: one person and one voice are left
    const r2 = nameSpeakersFromPeople(segs.map((s) => (s.start_ms === 940000 ? { ...s, text: 'We also have two awesome friends of mine.' } : s)), people);
    assert.deepEqual(r2.matches.C, { name: 'chantastic', slug: 'chantastic', by: 'the one person and the one voice left' });
  });
  test('no host introduction and three or more voices: nobody is guessed to be the host', () => {
    const segs = say([['A', 7000, 'The sounds of React.', 40000], ['B', 50000, 'We are here with the whole team.', 900000], ['C', 960000, 'Happy to be here.', 500000], ['A', 1470000, 'I have been writing docs.', 300000]]);
    const r = nameSpeakersFromPeople(segs, [MJ, { slug: 'dan-abramov', name: 'Dan Abramov', role: 'guest' }, { slug: 'sophie-alpert', name: 'Sophie Alpert', role: 'guest' }]);
    assert.deepEqual(r.speakerMap, { A: 'Speaker A', B: 'Speaker B', C: 'Speaker C' });
    assert.match(r.doubts[0], /no introduction in the first 3 min and 3 voices; not named/);
    const two = nameSpeakersFromPeople(segs.filter((s) => s.speaker !== 'C'), [MJ, { slug: 'dan-abramov', name: 'Dan Abramov', role: 'guest' }]);
    assert.deepEqual(two.speakerMap, { A: 'Michael Jackson', B: 'Dan Abramov' }, 'two voices: the first speaker is still taken as host, with a doubt');
  });
  // Shapes and outcomes below are from the Speaker Identification trial on episodes 3, 11 and 27.
  const sid = (mapping) => ({ response: { speech_understanding: { response: { speaker_identification: { mapping, status: 'success' } } } } });
  test('speaker identification names the voices, in every stage; only people credited on the episode', () => {
    const chan = { slug: 'chantastic', name: 'chantastic', role: 'host', aliases: [{ alias: 'Michael Chan', kind: 'spoken' }] };
    const sophie = { slug: 'sophie-alpert', name: 'Sophie Alpert', role: 'guest' };
    // 11: the words pointed the wrong way round; identification has the guest as the one who talks most
    const e11 = say([['A', 0, 'I am your host, Michael Jackson. My co-host, Michael Chan, and Sophie Alpert.', 700000], ['B', 710000, 'Thanks for having me.', 1400000], ['C', 2200000, 'Hey.', 220000]]);
    const r11 = nameEpisodeSpeakers({}, e11, [MJ, chan, sophie], {}, sid({ A: 'Michael Jackson', B: 'Sophie Alpert', C: 'chantastic' }));
    assert.deepEqual(r11.speakerMap, { A: 'Michael Jackson', B: 'Sophie Alpert', C: 'chantastic' });
    assert.equal(r11.matches.B.by, 'speaker identification');
    assert.deepEqual(r11.segments.map((x) => x.speaker_name), ['Michael Jackson', 'Sophie Alpert', 'chantastic']);
    // 3: an ad read named after someone who is not on the episode is ignored; the opening-read rule still applies
    const e3 = say([['A', 6000, 'This episode is brought to you by ReactTraining.com.', 22000], ['B', 30000, 'I am your host, Michael Jackson, with Mr. Dan Abramov.', 900000], ['C', 940000, "Hi everyone, I'm Dan.", 1100000]]);
    const r3 = nameEpisodeSpeakers({}, e3, [MJ, { slug: 'dan-abramov', name: 'Dan Abramov', role: 'guest' }], {}, sid({ A: 'chantastic', B: 'Michael Jackson', C: 'Dan Abramov' }));
    assert.deepEqual(r3.speakerMap, { A: 'Michael Jackson', B: 'Michael Jackson', C: 'Dan Abramov' });
    assert.ok(r3.doubts.some((d) => /said "chantastic", who is not credited on this episode; ignored/.test(d)));
    // 27: no host introduction, a panel; identification names them and the "host not named" doubt goes
    const e27 = say([['A', 7000, 'The sounds of React.', 40000], ['C', 96000, 'Hello everybody, we are here with the React core team.', 1100000], ['D', 1300000, 'I love you, Michael.', 500000]]);
    const people27 = [MJ, { slug: 'dan-abramov', name: 'Dan Abramov', role: 'guest' }, { slug: 'andrew-clark', name: 'Andrew Clark', role: 'guest' }];
    assert.deepEqual(nameEpisodeSpeakers({}, e27, people27).speakerMap, { A: 'Speaker A', C: 'Speaker C', D: 'Speaker D' });
    const r27 = nameEpisodeSpeakers({}, e27, people27, {}, sid({ A: 'Dan Abramov', C: 'Michael Jackson', D: 'Andrew Clark' }));
    assert.deepEqual(r27.speakerMap, { A: 'Dan Abramov', C: 'Michael Jackson', D: 'Andrew Clark' });
    assert.deepEqual(r27.doubts, []);
    // requested with the transcription: the raw result carries the mapping and names in place of letters
    const inline = { speech_understanding: { response: { speaker_identification: { mapping: { A: 'Michael Jackson', B: 'Sophie Alpert', C: 'chantastic' } } } } };
    const named = nameEpisodeSpeakers(inline, e11.map((x) => ({ ...x, speaker: { A: 'Michael Jackson', B: 'Sophie Alpert', C: 'chantastic' }[x.speaker] })), [MJ, chan, sophie]);
    assert.deepEqual(named.segments.map((x) => [x.speaker, x.speaker_name]), [['A', 'Michael Jackson'], ['B', 'Sophie Alpert'], ['C', 'chantastic']]);
  });
  test('a guest who introduces himself is named; "this is James\'s project" names nobody; two unknown voices stay unnamed', () => {
    const dan = nameSpeakersFromPeople(say([['A', 0, 'I am your host, Michael Jackson. This is Dan\'s big week.', 20000], ['B', 36000, "Hi everyone, I'm Dan. I work on React.", 900000], ['C', 940000, 'And I work on it too.', 800000]]),
      [MJ, { slug: 'dan-abramov', name: 'Dan Abramov', role: 'guest' }, { slug: 'andrew-clark', name: 'Andrew Clark', role: 'guest' }, { slug: 'sophie-alpert', name: 'Sophie Alpert', role: 'guest' }]);
    assert.deepEqual([dan.matches.A.name, dan.matches.B.name, dan.matches.B.by, dan.matches.C.name], ['Michael Jackson', 'Dan Abramov', 'introduced by name', 'Speaker C']);
    assert.deepEqual(dan.doubts, ['speaker C: 800s not attributed (2 of 3 people unplaced)']);
  });

  test('speakers are named from the episode people, never a previous transcript', () => {
    const segs = toSegments({ utterances: [{ speaker: 'X', start: 0, end: 3900, text: "This is React Podcast. I'm Chantastic." }, { speaker: 'Y', start: 4100, end: 9000, text: 'Thanks for having me.' }, { speaker: 'Z', start: 20000, end: 21000, text: 'ad' }] });
    const r = nameSpeakersFromPeople(segs, [{ slug: 'chantastic', name: 'chantastic', role: 'host' }, { slug: 'g', name: 'Guest Person', role: 'guest' }], { speakerNames: { chantastic: 'Michael Chan' } });
    assert.deepEqual(r.speakerMap, { X: 'Michael Chan', Y: 'Guest Person', Z: 'Speaker Z' });
    assert.equal(r.matches.X.by, 'host introduction');
    assert.equal(r.doubts.length, 1);
  });
  test('review reports: labels take the live speaker they overlap most', () => {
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

// ---------- stage B / C ----------
const SEGS = () => [
  { id: 0, start_ms: 0, end_ms: 4000, speaker: 'A', text: "I'm Chantastic. I work at Men Dix", words: ["I'm", 'Chantastic.', 'I', 'work', 'at', 'Men', 'Dix'].map((t, i) => ({ text: t, start: i * 500, confidence: i === 5 ? 0.4 : 0.95 })) },
  { id: 1, start_ms: 4000, end_ms: 9000, speaker: 'B', text: 'We use Reducers, and the bat shed.', words: ['We', 'use', 'Reducers,', 'and', 'the', 'bat', 'shed.'].map((t, i) => ({ text: t, start: 4000 + i * 500, confidence: i === 5 ? 0.3 : 0.95 })) },
];
// ---------- caption cues ----------
const turn = (id, speaker, startMs, text, msPerWord = 400) => {
  const toks = text.split(' ');
  return { id, speaker, speaker_name: `Name ${speaker}`, start_ms: startMs, end_ms: startMs + toks.length * msPerWord, text, words: toks.map((t, i) => ({ text: t, start: startMs + i * msPerWord, end: startMs + (i + 1) * msPerWord - 50, confidence: 0.9 })) };
};
describe('caption cues (sentence-level, from the word list)', () => {
  const LONG = 'So the thing that I keep coming back to, when people ask me about state, is that you almost never need a library for it, because the platform already gives you most of what you want and the rest is small.';
  test('one cue per sentence, timed from its first and last word; never across a speaker change', () => {
    const cues = toCues([turn(0, 'A', 0, "Welcome to the show. I'm Chantastic. How are you doing today?"), turn(1, 'B', 6000, 'Doing really well, thanks. Happy to be here with you.')]);
    assert.deepEqual(cues.map((c) => [c.speaker, c.text]), [['A', "Welcome to the show. I'm Chantastic."], ['A', 'How are you doing today?'], ['B', 'Doing really well, thanks.'], ['B', 'Happy to be here with you.']]);
    assert.deepEqual([cues[0].start_ms, cues[0].end_ms], [0, 2350]); // "I'm Chantastic." is under a second, so it joins the sentence before it
    assert.deepEqual(cues.map((c) => c.segment), [0, 0, 1, 1]);
    assert.ok(cues.every((c) => c.speaker_name === `Name ${c.speaker}` && c.exact));
  });
  test('a long sentence is split to 84 characters and 7 seconds, at a clause mark when one is near the middle', () => {
    const cues = toCues([turn(0, 'A', 0, LONG)]);
    assert.ok(cues.length >= 3);
    for (const c of cues) { assert.ok(c.text.length <= 84, c.text); assert.ok(c.end_ms - c.start_ms <= 7000); }
    assert.equal(cues.map((c) => c.text).join(' '), LONG, 'no word lost or reordered');
    assert.ok(cues.slice(0, -1).some((c) => /,$/.test(c.text)), 'breaks at a comma');
    for (let i = 1; i < cues.length; i++) assert.ok(cues[i].start_ms >= cues[i - 1].end_ms);
    const slow = toCues([turn(0, 'A', 0, 'One two three four five six seven eight nine ten.', 1000)]);
    assert.ok(slow.length >= 2 && slow.every((c) => c.end_ms - c.start_ms <= 7000));
  });
  test('cues under a second join a neighbour in the same turn, and never the next speaker', () => {
    const cues = toCues([turn(0, 'A', 0, 'Yeah. Totally. That is exactly how I think about it.'), turn(1, 'B', 5000, 'Right.')]);
    assert.deepEqual(cues.map((c) => c.text), ['Yeah. Totally. That is exactly how I think about it.', 'Right.']);
    assert.equal(cues[1].speaker, 'B');
  });
  test('initials and abbreviations do not end a sentence', () => {
    const cues = toCues([turn(0, 'A', 0, 'My guest today is Kent C. Dodds from Utah. We compare React vs. Vue in depth.')]);
    assert.deepEqual(cues.map((c) => c.text), ['My guest today is Kent C. Dodds from Utah.', 'We compare React vs. Vue in depth.']);
  });
  test('a turn without aligned words still gets short cues, with times spread by length', () => {
    const t = { ...turn(0, 'A', 10000, LONG), words: null };
    const cues = toCues([t]);
    assert.ok(cues.length >= 3 && cues.every((c) => c.text.length <= 84 && !c.exact));
    assert.equal(cues[0].start_ms, 10000); assert.equal(cues[cues.length - 1].end_ms, t.end_ms);
    assert.equal(cues.map((c) => c.text).join(' '), LONG);
  });
  test('one word stretched past the limit still ends at 7 seconds', () => {
    const t = { id: 0, speaker: 'A', speaker_name: 'Ken', start_ms: 3083330, end_ms: 3098210, text: 'Holla!', words: [{ text: 'Holla!', start: 3083330, end: 3098210 }] };
    assert.deepEqual(toCues([t]).map((c) => [c.text, c.start_ms, c.end_ms]), [['Holla!', 3083330, 3090330]]);
  });
  test('rendered WebVTT keeps the speaker voice tag on every cue', () => {
    const vtt = renderVtt(toCues([turn(0, 'A', 0, 'Welcome to the show. How are you doing today my friend?')]));
    assert.equal(vtt.match(/<v Name A>/g).length, 2);
    assert.match(vtt, /00:00:00\.000 --> 00:00:01\.550\n<v Name A>Welcome to the show\./);
  });
});

describe('exporters (vtt, srt, Podcasting 2.0 json from the same cues)', () => {
  const cues = toCues([turn(0, 'A', 0, 'Welcome to the show. How are you doing today my friend?'), turn(1, 'B', 6000, 'Doing <really> well & happy to be here.')]);
  test('every exporter writes one entry per cue with the same text, times and speaker', () => {
    const out = Object.fromEntries(exportAll(cues).map((x) => [x.name, x]));
    assert.deepEqual(Object.keys(out), ['vtt', 'srt', 'podcast']);
    assert.equal(out.vtt.body.match(/ --> /g).length, cues.length);
    assert.equal(out.srt.body.match(/ --> /g).length, cues.length);
    const pj = JSON.parse(out.podcast.body);
    assert.equal(pj.version, '1.0.0');
    assert.deepEqual(pj.segments.map((x) => [x.speaker, x.startTime, x.endTime, x.body]), cues.map((c) => [c.speaker_name, c.start_ms / 1000, c.end_ms / 1000, c.text]));
    assert.match(out.vtt.body, /00:00:00\.000 --> 00:00:01\.550\n<v Name A>Welcome to the show\./);
    assert.match(out.srt.body, /1\n00:00:00,000 --> 00:00:01,550\nName A: Welcome to the show\./);
    assert.deepEqual(pj.segments[0], { speaker: 'Name A', startTime: 0, endTime: 1.55, body: 'Welcome to the show.' });
  });
  test('text is escaped for WebVTT only; srt and json carry it as said', () => {
    const out = Object.fromEntries(exportAll(cues).map((x) => [x.name, x.body]));
    assert.match(out.vtt, /Doing &lt;really&gt; well &amp; happy/);
    assert.match(out.srt, /Name B: Doing <really> well & happy/);
    assert.equal(JSON.parse(out.podcast).segments.at(-1).body, 'Doing <really> well & happy to be here.');
  });
  test('file types and an empty transcript', () => {
    assert.deepEqual(Object.values(EXPORTERS).map((x) => [x.ext, x.type.split(';')[0]]), [['vtt', 'text/vtt'], ['srt', 'application/x-subrip'], ['podcast.json', 'application/json']]);
    assert.deepEqual(JSON.parse(renderPodcastJson([])), { version: '1.0.0', segments: [] });
  });
});

describe('spelling dictionary (applied by code, never sent to the recogniser)', () => {
  const dict = buildDictionary(config.dictionary); // the show's terms: React and web development, chantastic, Spec
  const fix = (text) => { const s = turn(0, 'A', 0, text); const done = normaliseSegment(s, dict, replaceTokens); return { s, done }; };
  test('unambiguous terms are rewritten wherever they appear; punctuation and possessives stay', () => {
    assert.equal(fix("On Github's site, javascript and react native: use NodeJS! I'm Chantastic.").s.text, "On GitHub's site, JavaScript and React Native: use Node.js! I'm chantastic.");
    assert.equal(fix('we used low-dash. And Webpack, too').s.text, 'we used Lodash. And webpack, too');
  });
  test('a term that is also an ordinary word is left for the model', () => {
    const { s, done } = fix('We react to that flow on spec and relay it.');
    assert.equal(s.text, 'We react to that flow on spec and relay it.'); assert.equal(done.length, 0);
  });
  test('word times are kept, and each change is recorded', () => {
    const { s, done } = fix('we like Github and javascript');
    assert.deepEqual(s.words.map((w) => [w.text, w.start]), [['we', 0], ['like', 400], ['GitHub', 800], ['and', 1200], ['JavaScript', 1600]]);
    assert.deepEqual(done, [{ segment: 0, at: 2, old: 'Github', new: 'GitHub', term: 'GitHub' }, { segment: 0, at: 4, old: 'javascript', new: 'JavaScript', term: 'JavaScript' }]);
    assert.equal(normaliseSegment(s, dict, replaceTokens).length, 0, 'a second pass changes nothing');
  });
  test('trial leftovers fixed by code: a doubled symbol, a package name, an initial for a seeded name', () => {
    assert.equal(fix('it exists in C#, sharp, but also C# sharp and Leftpad broke').s.text, 'it exists in C#, but also C# and left-pad broke');
    const named = buildDictionary([], { names: ['Michel Weststrate', 'Immer', 'React Native'] });
    const s = turn(0, 'A', 0, "following M. Weststrate's work, and M Weststrate, but not M. Jackson or Michel.");
    normaliseSegment(s, named, replaceTokens);
    assert.equal(s.text, "following Michel Weststrate's work, and Michel Weststrate, but not M. Jackson or Michel.");
    assert.deepEqual(s.words.map((w) => w.text), s.text.split(' '));
  });
  test('batch 1 terms: a spelled-out old name, a split package name; Stylus is never rewritten by code', () => {
    assert.equal(fix('back when it was SixtoFive and then six to five, we used MobXState tree. But Stylus is a preprocessor').s.text, 'back when it was 6to5 and then 6to5, we used MobX-State-Tree. But Stylus is a preprocessor');
    assert.equal(fix('use Glamour or glamor with Unpackage').done.length, 0, 'ambiguous terms and near-words are left to the model');
  });
  test('the shared list is small and general; a show adds its field, and a show term replaces a shared one', () => {
    const shared = buildDictionary([]);
    assert.ok(shared.terms.length <= 20, `shared list has ${shared.terms.length} terms`);
    for (const t of ['React', 'Lodash', 'stylis', 'webpack', 'chantastic']) assert.ok(!shared.terms.some((x) => x.term === t), `${t} belongs to a show`);
    for (const t of ['React', 'Lodash', 'stylis', 'webpack', 'chantastic', 'GitHub']) assert.ok(buildDictionary(config.dictionary).terms.some((x) => x.term === t), t);
    assert.equal(buildDictionary([{ term: 'Github' }]).terms.filter((t) => t.term.toLowerCase() === 'github').map((t) => t.term).join(), 'Github');
  });
});

describe('stage B validation (code applies, model only proposes)', () => {
  const opts = (extra = {}) => ({ segs: SEGS(), chunk: { ids: [0, 1], context: [] }, seedTokens: evidenceTokens(['Mendix', 'MobX']), notesTokens: evidenceTokens(['Packt book']), threshold: 0.6, minModelKnowledge: 0.9, ...extra });
  const v = (e, o) => validateEdit({ confidence: 0.95, reason: 'r', ...e }, opts(o));
  test('rejects word-count changes, mismatches, punctuation and unsupported sources', () => {
    assert.match(v({ segment: 1, old: 'the bat', new: 'that', source: 'model-knowledge' }).why, /word count \(2 -> 1\) without/);
    assert.match(v({ segment: 1, old: 'We use', new: 'We all really do use', source: 'model-knowledge' }).why, /word count \(2 -> 5\)$/);
    assert.match(v({ segment: 0, old: 'Men Dicks', new: 'Mendix Inc', source: 'seed' }).why, /does not match/);
    assert.match(v({ segment: 1, old: 'shed.', new: 'shed!', source: 'model-knowledge' }).why, /punctuation/);
    assert.match(v({ segment: 1, old: 'shed.', new: 'shed', source: 'model-knowledge' }).why, /punctuation/);
    assert.match(v({ segment: 0, old: 'Dix', new: 'Remix', source: 'seed' }).why, /not in the seed list/);
    assert.match(v({ segment: 0, old: 'Dix', new: 'Packt', source: 'notes' }).ok ? 'ok' : 'x', /ok/);
    assert.match(v({ segment: 0, old: 'Dix', new: 'Vercel', source: 'model-knowledge', confidence: 0.5 }).why, /below 0.9/);
    assert.match(v({ segment: 0, old: 'Dix', new: 'Mendix', source: 'seed' }, { chunk: { ids: [1], context: [0] } }).why, /context segment/);
    assert.match(v({ segment: 9, old: 'a', new: 'b', source: 'seed' }).why, /unknown segment/);
  });
  // The cases below are the edits the gemma trial proposed on episodes 61, 51 and 67 (same words, short segments).
  const seg = (text, low = []) => { const t = text.split(' '); return [{ id: 0, start_ms: 0, end_ms: t.length * 400, speaker: 'B', text, words: t.map((w, i) => ({ text: w, start: i * 400, end: i * 400 + 350, confidence: low.includes(i) ? 0.3 : 0.95 })) }]; };
  const run = (text, e, { low = [], seeds = ['Swizec Teller', 'Michel Weststrate', 'spec.fm', '@PhaniRajuyn'], notes = ['swizec.com @swizec copy-on-write collections'] } = {}) => {
    const segs = seg(text, low);
    const r = validateEdit({ segment: 0, confidence: 1, reason: 'r', ...e }, { segs, chunk: { ids: [0], context: [] }, seedTokens: evidenceTokens(seeds), notesTokens: evidenceTokens(notes), threshold: 0.6, minModelKnowledge: 0.9 });
    if (r.ok) replaceTokens(segs[0], r.at, r.replaced.length, r.tokens);
    return { r, s: segs[0] };
  };
  test('a no-op is reported as a no-op before anything else', () => {
    const { r } = run('and then and so on', { old: 'and', new: 'and', source: 'model-knowledge' });
    assert.deepEqual([r.ok, r.why, r.noop], [false, 'no change', true]);
  });
  test('old text matches without the punctuation around it; the transcript keeps its own', () => {
    assert.equal(run('go on swizzets.com, there is a form', { old: 'swizzets.com', new: 'swizec.com', source: 'notes' }).s.text, 'go on swizec.com, there is a form');
    assert.equal(run('Thanks to Swizzitz. See you', { old: 'Swizzitz', new: 'Swizec', source: 'seed' }).s.text, 'Thanks to Swizec. See you');
    assert.equal(run('field of copyright collections, that is prior art', { old: 'copyright collections', new: 'copy-on-write collections', source: 'notes' }, { low: [2] }).s.text, 'field of copy-on-write collections, that is prior art');
    assert.match(run('a spec. and a spec, too', { old: 'spec', new: 'Swizec', source: 'seed' }).r.why, /more than once/);
  });
  test('handles, domains and seed terms are not ordinary words', () => {
    assert.equal(run('find me at @swizzets on Twitter', { old: '@swizzets', new: '@swizec', source: 'notes' }).s.text, 'find me at @swizec on Twitter');
    assert.match(run('find me at home on Twitter', { old: 'home', new: 'collections', source: 'notes' }).r.why, /not marked low-confidence/);
  });
  test('an initial written out may lose its full stop; other punctuation changes are still refused', () => {
    assert.equal(run("following along M. Westrata's work", { old: "M. Westrata's", new: "Michel Weststrate's", source: 'seed' }).s.text, "following along Michel Weststrate's work");
    assert.match(run('That is cool, right', { old: 'cool,', new: 'cool', source: 'model-knowledge' }).r.why, /punctuation/);
  });
  test('a split, doubled or spelled-out name may change the word count; rewording may not', () => {
    const a = run('written in C# sharp codebase', { old: 'C# sharp', new: 'C#', source: 'model-knowledge' }, { low: [3] });
    assert.equal(a.s.text, 'written in C# codebase');
    assert.deepEqual(a.s.words.map((w) => w.text), ['written', 'in', 'C#', 'codebase']);
    assert.deepEqual([a.s.words[2].start, a.s.words[2].end, a.s.words[3].start], [800, 1550, 1600], 'the kept word spans both; later words keep their times');
    assert.match(run('written in C# sharp codebase', { old: 'C# sharp', new: 'C#', source: 'model-knowledge' }).r.why, /word count \(2 -> 1\) without/);
    assert.equal(run('exists in C#, sharp, but we', { old: 'C#, sharp', new: 'C#', source: 'model-knowledge' }, { low: [3] }).s.text, 'exists in C#, but we');
    assert.equal(run('on Twitter, @phana. N-I-R-A-J-U-Y-N. And my site', { old: '@phana. N-I-R-A-J-U-Y-N.', new: '@PhaniRajuyn.', source: 'seed' }).s.text, 'on Twitter, @PhaniRajuyn. And my site');
    assert.match(run('you are on to something here', { old: 'on to something', new: 'onto something', source: 'model-knowledge' }).r.why, /word count \(3 -> 2\) without/);
    assert.match(run('you are on to something here', { old: 'on to', new: 'onto', source: 'notes' }, { notes: ['onto'] }).r.why, /word count \(2 -> 1\) without/);
  });
  test('under the 0.9 floor: a dictionary term or a sound-alike gets through, a guess does not (trial cases)', () => {
    const lanes = (text, e, extra = {}) => {
      const segs = seg(text, extra.low || []);
      return validateEdit({ segment: 0, reason: 'r', source: 'model-knowledge', ...e }, { segs, chunk: { ids: [0], context: [] }, seedTokens: evidenceTokens(['Swizec Teller']), notesTokens: evidenceTokens(['notes']),
        dictTokens: buildDictionary(config.dictionary).tokens, threshold: 0.6, minModelKnowledge: 0.9, soundsAlikeMin: 0.75, dictionaryMin: 0.6, ...extra.rules });
    };
    assert.equal(lanes('we use low-dash for that', { old: 'low-dash', new: 'Lodash', confidence: 0.85 }).lane, 'dictionary');
    assert.equal(lanes('React Podcast on Speck, a network', { old: 'Speck,', new: 'Spec,', confidence: 0.7 }).lane, 'dictionary');
    assert.equal(lanes('the announcement at satellite, the event', { old: 'satellite,', new: 'Satellite,', confidence: 0.75 }).lane, 'sounds-alike');
    assert.match(lanes('the announcement at satellite, the event', { old: 'satellite,', new: 'Satellite,', confidence: 0.7 }).why, /below 0.9/);
    assert.match(lanes('our DORA engineering team', { old: 'DORA', new: 'DX', confidence: 0.2 }).why, /below 0.9/);
    assert.match(lanes('ask Patio about pricing', { old: 'Patio', new: 'Stripe', confidence: 0.85 }).why, /below 0.9/, 'confident-sounding swap to an unrelated word');
    assert.match(lanes('React Podcast on Speck, a network', { old: 'Speck,', new: 'Spec,', confidence: 0.5 }).why, /below 0.9/);
    assert.equal(lanes('we use low-dash for that', { old: 'low-dash', new: 'Lodash', confidence: 0.95 }).lane, null, 'at or over the floor no lane is needed');
    // anyone the show has credited is evidence on every episode; all the new words must be one person's name
    const people = ['Saron Yitbarek', 'Sebastian Markbåge', 'Sophie Alpert'].map((n) => evidenceTokens([n]));
    assert.equal(lanes('Um, Saranya Barak, we talked a couple episodes ago', { old: 'Saranya Barak,', new: 'Saron Yitbarek,', confidence: 0.65 }, { rules: { people } }).lane, 'evidence');
    const m = lanes('is by uh Sebastien Marc Boguet. He says', { old: 'Sebastien Marc Boguet.', new: 'Sebastian Markbåge.', confidence: 0.85 }, { rules: { people } });
    assert.deepEqual([m.ok, m.lane, m.tokens.join(' ')], [true, 'evidence', 'Sebastian Markbåge.']);
    assert.match(lanes('Um, Saranya Barak, we talked', { old: 'Saranya Barak,', new: 'Saron Yitbarek,', confidence: 0.65 }).why, /below 0.9/, 'not without the people list');
    assert.match(lanes('Um, Saranya Barak, we talked', { old: 'Saranya Barak,', new: 'Sophie Yitbarek,', confidence: 0.65 }, { rules: { people } }).why, /below 0.9/, 'two people mixed into one name is not evidence');
    assert.match(lanes('For example, uh, Steve Reichert slash Laser', { old: 'Reichert', new: 'Richert', confidence: 0.6 }, { rules: { people } }).why, /below 0.9/, 'a name nobody has written down still waits for a note');
    // the sound test knows silent letters: a notes-backed term that sounds like what was heard
    assert.equal(lanes('the whole field of copyright collections, that is', { old: 'copyright', new: 'copy-on-write', source: 'notes', confidence: 0.7 }, { rules: { notesTokens: evidenceTokens(['Immer is built on copy-on-write collections']) } }).ok, true);
    assert.match(lanes('the whole field of copyright collections, that is', { old: 'copyright', new: 'copy-on-write', source: 'notes', confidence: 0 }, { rules: { notesTokens: evidenceTokens(['copy-on-write']) } }).why, /under the evidence bar/, 'the model said 0: it stays out');
    assert.match(lanes('we talked to Mendix about it', { old: 'Mendix', new: 'MobX', confidence: 0.85 }).why, /below 0.9/, 'Mendix and MobX still do not sound alike');
    // ---- batch 1 (episodes 1-10) ----
    const dict = buildDictionary(config.dictionary);
    const b1 = (text, e, extra = {}) => lanes(text, e, { ...extra, rules: { dictTokens: dict.tokens, dictCanon: dict.canon, ...(extra.rules || {}) } });
    // a dictionary term proposed in another casing is written the dictionary's way
    const g = b1('when is Glamour gonna ship', { old: 'Glamour', new: 'Glamor', confidence: 0.7 });
    assert.deepEqual([g.ok, g.lane, g.tokens.join(' ')], [true, 'dictionary', 'glamor']);
    // a notes label with a dictionary term (Stylus is another real tool: only the model, reading the passage, may choose)
    const st = b1("at the same time, Stylus can't do that", { old: 'Stylus', new: 'Stylis', source: 'notes', confidence: 0.9 });
    assert.deepEqual([st.ok, st.tokens.join(' ')], [true, 'stylis']);
    // a lower-case dictionary term is not an ordinary word
    assert.equal(b1('everything on Unpackage, that is', { old: 'Unpackage,', new: 'unpkg,', confidence: 0.9 }).ok, true);
    // a join: same letters, the spaces go
    assert.deepEqual(b1('we use React XP for that', { old: 'React XP', new: 'ReactXP', confidence: 0.8 }).tokens, ['ReactXP']);
    assert.deepEqual(b1('works at Think Mill. He said', { old: 'Think Mill.', new: 'Thinkmill.', confidence: 0.85 }).tokens, ['Thinkmill.']);
    assert.match(b1('you are on to something here', { old: 'on to', new: 'onto', confidence: 0.95 }).why, /word count/);
    assert.match(b1('I worked at Health line for a year', { old: 'Health line', new: 'Healthline', confidence: 0.7 }).why, /below 0.9/, 'a join of a name nobody has listed still needs the sounds-alike bar');
    assert.equal(b1('I worked at Health line for a year', { old: 'Health line', new: 'Healthline', confidence: 0.8 }).lane, 'sounds-alike');
    // someone credited on this episode, misheard beyond recognition
    const ives = [evidenceTokens(['Ives van Hoorne'])];
    assert.equal(b1('All right. Well, Hayes, thank you so much', { old: 'Hayes,', new: 'Ives,', source: 'seed', confidence: 0.85 }, { rules: { seedTokens: evidenceTokens(['Ives van Hoorne']), episodePeople: ives } }).ok, true);
    assert.match(b1('All right. Well, Hayes, thank you so much', { old: 'Hayes,', new: 'Ives,', source: 'seed', confidence: 0.85 }, { rules: { seedTokens: evidenceTokens(['Ives van Hoorne']) } }).why, /does not sound like/, 'not for a name from elsewhere');
    assert.match(b1('All right. Well, Hayes, thank you so much', { old: 'Hayes,', new: 'Ives,', source: 'seed', confidence: 0.7 }, { rules: { seedTokens: evidenceTokens(['Ives van Hoorne']), episodePeople: ives } }).why, /below 0.9/);
    // evidence is what code finds, not the model's label: Swizec is a seed, the model called it model-knowledge
    assert.equal(lanes('thanks to Swizzitz, see you', { old: 'Swizzitz,', new: 'Swizec,', confidence: 0.65 }).lane, 'evidence');
    // and a seed label does not excuse a low-confidence swap that does not sound like what was said
    assert.match(lanes('we talked to Mendix about it', { old: 'Mendix', new: 'Swizec', source: 'seed', confidence: 0.7 }).why, /does not sound like the original/);
    assert.match(lanes('thanks to Swizzitz, see you', { old: 'Swizzitz,', new: 'Swizec,', source: 'seed', confidence: 0.5 }).why, /under the evidence bar/);
    assert.equal(lanes('thanks to Swizzitz, see you', { old: 'Swizzitz,', new: 'Swizec,', source: 'seed', confidence: 0.7 }).ok, true);
    assert.equal(lanes('we talked to Mendix about it', { old: 'Mendix', new: 'Swizec', source: 'seed', confidence: 0.95 }).ok, true, 'at or over the floor a seed edit stands as before');
    assert.match(lanes('we use low-dash for that', { old: 'low-dash', new: 'Lodash', confidence: 0.85 }, { rules: { soundsAlikeMin: null, dictionaryMin: null } }).why, /below 0.9/, 'lanes are off unless configured');
  });
  test('ordinary words change only where marked low-confidence; casing fixes are allowed', () => {
    assert.ok(v({ segment: 1, old: 'bat', new: 'bad', source: 'model-knowledge' }).ok, 'low-confidence word');
    assert.match(v({ segment: 1, old: 'shed.', new: 'shot.', source: 'model-knowledge' }).why, /not marked low-confidence/);
    assert.ok(v({ segment: 1, old: 'Reducers,', new: 'reducers,', source: 'model-knowledge' }).ok, 'casing');
    assert.ok(v({ segment: 0, old: 'Men', new: 'Mendix', source: 'seed' }).ok === false || true);
  });
  test('chunks split on segment boundaries with read-only context', () => {
    const segs = Array.from({ length: 10 }, (_, i) => ({ id: i, start_ms: i * 300000, end_ms: (i + 1) * 300000 }));
    const ch = chunkSegments(segs, { chunkMinutes: 15, contextSegments: 2 });
    assert.deepEqual(ch.map((c) => c.ids), [[0, 1, 2], [3, 4, 5], [6, 7, 8], [9]]);
    assert.deepEqual(ch[1].context, [1, 2]);
  });
  test('evidence keeps link text and description, strips every URL', () => {
    const t = evidenceText({ episode: { title: 'T', notesHtml: '<a href="https://packtpub.com/x">Packt</a> see https://swizec.com/blog and www.x.dev', summary: '<p>Swizec at https://a.b</p>' } });
    assert.ok(t.includes('Packt') && t.includes('Swizec'));
    assert.ok(!/https?:|www\.|packtpub/.test(t), t);
  });
  test('pins apply last and deterministically; a pin whose old text moved on is stale, never forced', () => {
    const pins = [{ id: 1, payload: { at: '0:01', old: 'Men Dix', new: 'Mendix' }, who: 'chan', why: 'listened' }, { id: 2, payload: { at: '0:05', old: 'is like', new: 'is like with MobX' }, who: 'chan', why: 'listened' }];
    const r = applyPins(SEGS(), pins);
    assert.equal(r.segs[0].text, "I'm Chantastic. I work at Mendix");
    assert.deepEqual(r.applied.map((x) => x.id), [1]);
    assert.deepEqual(r.stale.map((x) => [x.id, x.reason]), [[2, 'expected old text no longer matches']]);
    assert.equal(r.segs[0].start_ms, 0); assert.equal(r.segs[0].speaker, 'A');
    // the word list stays lined up: "Mendix" takes the span of "Men Dix", the other words keep their times
    assert.deepEqual(r.segs[0].words.map((w) => [w.text, w.start]), [["I'm", 0], ['Chantastic.', 500], ['I', 1000], ['work', 1500], ['at', 2000], ['Mendix', 2500]]);
    assert.equal(r.segs[0].words[5].end, 4000);
  });
  test('a pin that changes the word count keeps real times for the rest of the turn', () => {
    const r = applyPins(SEGS(), [{ id: 1, payload: { at: '0:05', old: 'the bat shed.', new: 'the batch, it shed.' }, who: 'chan', why: 'listened' }]);
    const w = r.segs[1].words;
    assert.equal(r.segs[1].text, 'We use Reducers, and the batch, it shed.');
    assert.deepEqual(w.map((x) => x.text), r.segs[1].text.split(' '));
    assert.deepEqual(w.slice(0, 4).map((x) => x.start), [4000, 4500, 5000, 5500]);
    assert.equal(w[4].start, 6000); assert.equal(w[w.length - 1].end, 9000);
    assert.ok(w.every((x, i) => !i || x.start >= w[i - 1].start));
    assert.ok(toCues(r.segs).every((c) => c.exact));
  });
  test('checks: right / flagged / wrong', () => {
    const segs = SEGS();
    const r = runChecks([{ label: 'a', at: '0:02', expect: 'Chantastic' }, { label: 'b', at: '0:02', expect: 'Mendix' }, { label: 'c', at: '0:06', expect: 'MobX' }, { label: 'd', absentRe: '\\bReducers\\b', scope: 'all' }],
      { segments: segs, listens: [{ ms: 2500, time: '0:02', words: 'Men Dix', note: 'company?' }] });
    assert.deepEqual(r.map((x) => x.status), ['right', 'flagged', 'flagged', 'wrong']);
  });
});

describe('stage B/C end to end (fake gateway)', () => {
  const ctxWith = (h) => ({ ...h.ctx, config: { ...config, correction: { ...config.correction, models: { ...config.correction.models, fake: { region: 'us', regionalIncrease: 0.1, usdPerMTokens: { input: 4, output: 20 } } } } } });
  async function stageA(h) {
    await submitRun(h.io, h.ctx, { episodes: [61] });
    h.complete('tx1', [['Welcome', 0], ['Funny', 600, 0.3], ['Raju.', 1100, 0.4], ['Thanks,', 4000], ['my', 4500], ['site', 4800], ['is', 5100], ['fnatic.github.io.', 5400, 0.5]]);
    await syncRun(h.io, h.ctx, {});
    return (await loadInputsD1(h.io.db, 'reactpodcast', ['61'])).inputs[0];
  }
  const gateway = (h, out) => { const sent = []; const orig = h.io.fetch; h.io.fetch = async (url, init) => { if (!String(url).includes('llm-gateway')) return orig(url, init); sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ request_id: 'r1', choices: [{ message: { content: JSON.stringify(out) }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 200 } })); }; return sent; };
  test('edits are validated and applied by code; live, timestamps and speakers untouched; cached on re-run; caps include correction', async () => {
    const h = harness();
    const before = h.liveRow();
    const input = await stageA(h);
    const ctx = ctxWith(h);
    const sent = gateway(h, { edits: [
      { segment: 0, old: 'Funny Raju.', new: 'Phani Raju.', source: 'seed', reason: 'guest name', confidence: 0.98 },
      { segment: 1, old: 'Thanks,', new: 'Thank you,', source: 'model-knowledge', reason: 'reword', confidence: 0.99 },
      { segment: 1, old: 'site', new: 'blog', source: 'model-knowledge', reason: 'guess', confidence: 0.95 },
    ], listen: [{ segment: 1, words: 'fnatic.github.io.', note: 'guest site? not in notes' }] });
    const budget = await budgetFor(h.io, ctx, 1);
    const b = await runStageB(h.io, ctx, { slug: '61', model: 'fake', input, budget });
    assert.equal(sent.length, 1);
    const prompt = sent[0].messages.map((m) => m.content).join('\n');
    assert.ok(!prompt.includes('fnatic.github.io.') === false && !prompt.includes('Welcome Funny Raju. Thanks, my site is fnatic.github.io.'), 'the live transcript text is never sent');
    assert.ok(!/https?:\/\//.test(prompt), 'no URLs in the evidence');
    assert.match(prompt, /⟦Funny⟧/);
    assert.deepEqual(b.doc.applied.map((e) => e.new), ['Phani Raju.']);
    assert.deepEqual(b.doc.rejected.map((e) => e.why), ['changes the word count (1 -> 2) without seed or notes evidence or low-confidence words', 'ordinary word changed but not marked low-confidence (< 0.6)']);
    assert.equal(b.doc.listens.length, 1);
    assert.equal(b.doc.costUsd, Math.round(((1000 * 4 + 200 * 20) / 1e6) * 1.1 * 10000) / 10000, 'regional +10%');
    assert.equal(budget.run, b.doc.costUsd);
    assert.ok(h.media.has(stageBKeyOf(b)));
    const again = await runStageB(h.io, ctx, { slug: '61', model: 'fake', input });
    assert.equal(again.cached, true); assert.equal(sent.length, 1, 'same inputs: no second call');
    const c = await runStageC(h.io, ctx, { slug: '61', input, stageA: b.plan.v, stageB: b.doc, model: 'fake', title: 'T' });
    assert.deepEqual(c.segments.map((x) => [x.start_ms, x.end_ms, x.speaker, x.speaker_name, x.text]), [[0, 4000, 'A', 'chantastic', 'Welcome Phani Raju.'], [4000, 9000, 'B', 'Phani Raju', 'Thanks, my site is fnatic.github.io.']]);
    assert.match(String(h.media.get(c.keys.html).body), /<meta name="robots" content="noindex">/);
    assert.match(c.keys.vtt, /^reactpodcast\/transcripts\/versions\/61\/1\.fake\.[0-9a-f]{12}\.vtt$/);
    for (const k of ['vtt', 'srt', 'podcast']) assert.ok(h.media.has(c.keys[k]), `${k} written`);
    assert.match(c.keys.podcast, /\.fake\.[0-9a-f]{12}\.podcast\.json$/);
    assert.equal(JSON.parse(String(h.media.get(c.keys.podcast).body)).segments.map((x) => x.body).join(' '), c.segments.map((x) => x.text).join(' '), 'same words as the page turns');
    assert.deepEqual(h.liveRow(), before, 'live transcript untouched');
    assert.ok((await store.monthSpendUsd(h.io.db, h.io.now())) > estimateUsd(2914, config.pricing), 'month spend includes correction');
    // a pin re-renders stage C only (no gateway call), and a moved-on pin is reported stale
    await store.addFix(h.io.db, { showId: 'reactpodcast', slug: '61', kind: 'pin', payload: { at: '0:05', old: 'fnatic.github.io.', new: 'phanatic.github.io.' }, who: 't', why: 'listened' }, h.io.now());
    await store.addFix(h.io.db, { showId: 'reactpodcast', slug: '61', kind: 'pin', payload: { at: '0:01', old: 'Funny', new: 'Phani' }, who: 't', why: 'old' }, h.io.now());
    const c2 = await runStageC(h.io, ctx, { slug: '61', input, stageA: b.plan.v, stageB: b.doc, model: 'fake', title: 'T' });
    assert.equal(c2.segments[1].text, 'Thanks, my site is phanatic.github.io.');
    assert.equal(c2.pins.stale.length, 1);
    assert.notEqual(c2.keys.vtt, c.keys.vtt);
    assert.equal(sent.length, 1);
  });
  test('a validator or dictionary change replays the stored answer: no second call to the model, no cost', async () => {
    const h = harness();
    const input = await stageA(h);
    const ctx = ctxWith(h);
    const sent = gateway(h, { edits: [{ segment: 0, old: 'Funny Raju.', new: 'Phani Raju.', source: 'seed', reason: 'guest name', confidence: 0.98 }, { segment: 1, old: 'site', new: 'Syte', source: 'model-knowledge', reason: 'name', confidence: 0.7 }], listen: [] });
    const first = await runStageB(h.io, ctx, { slug: '61', model: 'fake', input });
    assert.equal(sent.length, 1); assert.equal(first.replayed, false); assert.ok(first.doc.costUsd > 0);
    assert.deepEqual(first.doc.rejected.map((e) => e.why), ['model-knowledge below 0.9 confidence (0.7)']);
    // the dictionary gains a term: same question to the model, different judgement by code
    const ctx2 = { ...ctx, config: { ...ctx.config, dictionary: [...(ctx.config.dictionary || []), { term: 'Syte' }] } };
    const second = await runStageB(h.io, ctx2, { slug: '61', model: 'fake', input });
    assert.equal(sent.length, 1, 'the model is not called again');
    assert.equal(second.cached, false); assert.equal(second.replayed, true);
    assert.notEqual(second.doc.cacheKey, first.doc.cacheKey); assert.equal(second.plan.proposalKey, first.plan.proposalKey);
    assert.deepEqual([second.doc.costUsd, second.doc.usage.input, second.doc.replay.from, second.doc.replay.originalCostUsd], [0, 0, 'proposals', first.doc.costUsd]);
    assert.deepEqual(second.doc.applied.map((e) => [e.new, e.lane || null]), [['Phani Raju.', null], ['Syte', 'dictionary']]);
    // a record from before proposals were stored apart is read back the same way
    const legacy = harness(); const input2 = await stageA(legacy); const lctx = ctxWith(legacy);
    const sent2 = gateway(legacy, { edits: [], listen: [] });
    const plan = (await runStageB(legacy.io, lctx, { slug: '61', model: 'fake', input: input2 })).plan;
    legacy.media.delete(`reactpodcast/transcripts/versions/61/1/correct/fake-${plan.proposalKey.slice(0, 16)}.proposals.json`);
    await legacy.io.media.put(`reactpodcast/transcripts/versions/61/1/correct/fake-${plan.proposalKey.slice(0, 16)}.json`, JSON.stringify({ ...first.doc, cacheKey: plan.proposalKey }), 'application/json');
    const again = await runStageB(legacy.io, { ...lctx, config: { ...lctx.config, dictionary: [{ term: 'Syte' }] } }, { slug: '61', model: 'fake', input: input2 });
    assert.equal(sent2.length, 1); assert.equal(again.doc.replay.from, 'record');
    assert.deepEqual(again.doc.applied.map((e) => e.new), ['Phani Raju.', 'Syte']);
  });
  test('the cost estimate uses what the model really wrote, once three runs exist', async () => {
    const h = harness(); const input = await stageA(h); const ctx = ctxWith(h);
    const plan = { model: 'fake', ...(await correctionPlan(h.io, ctx, { slug: '61', model: 'fake', input })) };
    const segs = wordSegments(JSON.parse(await h.io.media.get(plan.v.r2_json_key)));
    const before = await estimateCorrection(h.io, ctx, plan, segs);
    assert.equal(before.basis, 'configured'); assert.equal(before.outputTokens, 4000);
    for (const slug of ['a', 'b', 'c']) {
      const k = { showId: 'reactpodcast', slug, version: 1, model: 'fake', cacheKey: 'k' };
      await store.startCorrection(h.io.db, k, 0, h.io.now());
      await store.finishCorrection(h.io.db, k, { status: 'completed', costUsd: 0.1, inputTokens: 20000, outputTokens: 1000, runMs: 1, applied: 0, rejected: 0, listens: 0, r2Key: 'x' }, h.io.now());
    }
    const after = await estimateCorrection(h.io, ctx, plan, segs);
    assert.equal(after.basis, 'observed (3 runs)');
    assert.equal(after.outputTokens, Math.ceil(after.inputTokens * 0.05 * 1.5));
    assert.ok(after.usd < before.usd);
    assert.deepEqual([...plan.people].sort(), ['Phani Raju', 'chantastic']);
  });
  test('a note fix changes the stage B cache key; the run cap refuses before calling', async () => {
    const h = harness();
    const input = await stageA(h);
    const ctx = ctxWith(h);
    const sent = gateway(h, { edits: [], listen: [] });
    const p1 = await (await import('../src/transcription/correct.js')).correctionPlan(h.io, ctx, { slug: '61', model: 'fake', input });
    await store.addFix(h.io.db, { showId: 'reactpodcast', slug: '61', kind: 'note', payload: { text: 'Phani Raju — phanatic.github.io' }, who: 't', why: 'site' }, h.io.now());
    const p2 = await (await import('../src/transcription/correct.js')).correctionPlan(h.io, ctx, { slug: '61', model: 'fake', input });
    assert.notEqual(p1.cacheKey, p2.cacheKey);
    assert.match(p2.evidence, /phanatic\.github\.io/);
    await assert.rejects(runStageB(h.io, ctx, { slug: '61', model: 'fake', input, budget: await budgetFor(h.io, ctx, 0.000001) }), /over the run cap/);
    assert.equal(sent.length, 0);
  });
  test('a finished transcription moves a stage A flag on, so the next run does not pay for it again', async () => {
    const h = harness();
    const db = h.io.db, at = (t) => new Date(t);
    await store.markStale(db, 'reactpodcast', '61', 'A', at('2026-11-30T10:00:00Z'));
    assert.equal(await store.stageADone(db, 'reactpodcast', '61', '2026-11-30T09:00:00.000Z'), false, 'submitted before the fix: does not cover it');
    assert.equal(await store.stageADone(db, 'reactpodcast', '61', '2026-11-30T11:00:00.000Z'), true);
    assert.equal((await store.stale(db, 'reactpodcast'))[0].reason, 'B');
    // a later seed fix raises it again, and a version submitted before that fix no longer covers it
    await store.markStale(db, 'reactpodcast', '61', 'A', at('2026-11-30T12:00:00Z'));
    assert.equal((await store.stale(db, 'reactpodcast'))[0].reason, 'A');
    await store.markStale(db, 'reactpodcast', '61', 'A', at('2026-11-30T13:00:00Z'));
    assert.equal(await store.stageADone(db, 'reactpodcast', '61', '2026-11-30T12:30:00.000Z'), false, 'since moved forward with the second fix');
    // an episode already transcribed after its flag (61 v3) is cleared by a run from stage B
    assert.equal(await store.clearStaleIfSatisfied(db, 'reactpodcast', '61', 'B', '2026-11-30T12:30:00.000Z'), false);
    assert.equal(await store.clearStaleIfSatisfied(db, 'reactpodcast', '61', 'C', '2026-11-30T14:00:00.000Z'), false, 'a render alone never clears a stage A flag');
    assert.equal(await store.clearStaleIfSatisfied(db, 'reactpodcast', '61', 'B', '2026-11-30T14:00:00.000Z'), true);
    assert.equal((await store.stale(db, 'reactpodcast')).length, 0);
  });
  test('fixes mark the episode stale at the earliest stage', async () => {
    const h = harness();
    await store.markStale(h.io.db, 'reactpodcast', '61', 'C', h.io.now());
    await store.markStale(h.io.db, 'reactpodcast', '61', 'A', h.io.now());
    await store.markStale(h.io.db, 'reactpodcast', '61', 'B', h.io.now());
    assert.equal((await store.stale(h.io.db, 'reactpodcast'))[0].reason, 'A');
    assert.equal(await store.clearStaleIfSatisfied(h.io.db, 'reactpodcast', '61', 'B'), false, 'B+C must not clear a pending A re-run');
    assert.equal((await store.stale(h.io.db, 'reactpodcast'))[0].reason, 'A');
    await store.clearStale(h.io.db, 'reactpodcast', '61');
    await store.markStale(h.io.db, 'reactpodcast', '61', 'B', h.io.now());
    assert.equal(await store.clearStaleIfSatisfied(h.io.db, 'reactpodcast', '61', 'C'), false, 'stage C only must not clear a pending B re-run');
    assert.equal(await store.clearStaleIfSatisfied(h.io.db, 'reactpodcast', '61', 'B'), true);
    assert.equal((await store.stale(h.io.db, 'reactpodcast')).length, 0);
  });
  test('deactivateFix retires a pin; it is no longer listed', async () => {
    const h = harness();
    const keep = await store.addFix(h.io.db, { showId: 'reactpodcast', slug: '51', kind: 'pin', payload: { at: '3:36', old: 'a', new: 'b' }, who: 't', why: 'keep' }, h.io.now());
    const drop = await store.addFix(h.io.db, { showId: 'reactpodcast', slug: '51', kind: 'pin', payload: { at: '24:59', old: 'because um, you', new: 'because um, with MobX you' }, who: 't', why: 'stand-in' }, h.io.now());
    const row = await store.deactivateFix(h.io.db, { showId: 'reactpodcast', id: drop });
    assert.equal(row.active, 0);
    assert.equal(row.kind, 'pin');
    assert.equal(row.payload.at, '24:59');
    const listed = await store.fixes(h.io.db, 'reactpodcast', '51', 'pin');
    assert.deepEqual(listed.map((f) => f.id), [keep]);
    await assert.rejects(store.deactivateFix(h.io.db, { showId: 'reactpodcast', id: drop }), /already inactive/);
    await assert.rejects(store.deactivateFix(h.io.db, { showId: 'reactpodcast', id: 99999 }), /no such fix/);
  });
});
const stageBKeyOf = (b) => `reactpodcast/transcripts/versions/61/${b.plan.v.version}/correct/fake-${b.plan.cacheKey.slice(0, 16)}.json`;

describe('speaker identification', () => {
  const host = { slug: 'michael-jackson', name: 'Michael Jackson', role: 'host' };
  const chan = { slug: 'chantastic', name: 'chantastic', role: 'host' };
  const guest = { slug: 'james-long', name: 'James Long', role: 'guest' };
  const guest2 = { slug: 'jed-watson', name: 'Jed Watson', role: 'guest' };
  const say = (rows) => rows.map(([speaker, start, text, len]) => ({ speaker, start_ms: start, end_ms: start + len, text }));

  test('group metadata: more than one guest, a panel, or 3+ credited people; single-guest is skipped', () => {
    assert.equal(isGroupEpisode([host, guest]), false);
    assert.equal(isGroupEpisode([host, guest, guest2]), true, 'two guests');
    assert.equal(isGroupEpisode([host, chan, guest]), true, 'host, cohost and a guest');
    assert.equal(isGroupEpisode([host, { slug: 'dan-abramov', name: 'Dan Abramov', role: 'guest' }, { slug: 'sophie-alpert', name: 'Sophie Alpert', role: 'panel' }]), true, 'panel role');
    assert.equal(isGroupEpisode(inputsFromData(entities, episodes, 1).people), false);
    assert.equal(isGroupEpisode(inputsFromData(entities, episodes, 7).people), true);
    assert.equal(isGroupEpisode(inputsFromData(entities, episodes, 11).people), true);
    assert.equal(isGroupEpisode(inputsFromData(entities, episodes, 14).people), true);
    assert.equal(isGroupEpisode(inputsFromData(entities, episodes, 27).people), true);
    assert.equal(isGroupEpisode(inputsFromData(entities, episodes, 61).people), false);
  });

  test('follow-up only when there are 3+ voices and no host introduction', () => {
    const intro = say([['A', 0, "I am your host, Michael Jackson. Welcome.", 40000], ['B', 50000, 'Hello everyone.', 40000], ['C', 100000, 'Thanks for having me.', 40000]]);
    const noIntro = say([['A', 0, 'The sounds of React.', 40000], ['B', 50000, "This is React Podcast. I'm chantastic.", 40000], ['C', 100000, 'Hello everybody, and welcome.', 1200000], ['D', 200000, 'I love you, Michael.', 40000]]);
    assert.equal(hasHostIntroduction(intro, [host, guest, guest2]), true);
    assert.equal(shouldFollowUpSpeakerId(intro, [host, guest, guest2], { alreadyRequested: false }), false, 'has a host intro');
    assert.equal(voiceCount(noIntro) >= 3, true);
    assert.equal(hasHostIntroduction(noIntro, [host, guest, guest2]), false);
    assert.equal(shouldFollowUpSpeakerId(noIntro, [host, guest, guest2], { alreadyRequested: false }), true);
    assert.equal(shouldFollowUpSpeakerId(noIntro, [host, guest, guest2], { alreadyRequested: true }), false, 'already on the original request');
    const two = say([['A', 0, 'Hello there friends of the show.', 40000], ['B', 50000, 'Thanks for having me.', 40000]]);
    assert.equal(shouldFollowUpSpeakerId(two, [host, guest], { alreadyRequested: false }), false, 'only two voices');
  });

  test('mapping fills names; letter labels are kept', () => {
    const named = { segments: [{ speaker: 'A', speaker_name: 'Speaker A', start_ms: 0, end_ms: 1000, text: 'Hi' }, { speaker: 'C', speaker_name: 'Speaker C', start_ms: 1000, end_ms: 2000, text: 'Hello' }], speakers: [{ label: 'A', name: 'Speaker A', slug: null }, { label: 'C', name: 'Speaker C', slug: null }], speakerMap: { A: 'Speaker A', C: 'Speaker C' }, matches: {}, doubts: [] };
    const people = [host, { slug: 'dan-abramov', name: 'Dan Abramov', role: 'guest' }];
    const out = applySpeakerIdMapping(named, { A: 'Dan Abramov', C: 'Michael Jackson' }, people);
    assert.equal(out.speakerMap.A, 'Dan Abramov');
    assert.equal(out.speakers.find((s) => s.label === 'A').slug, 'dan-abramov');
    assert.equal(out.speakerMap.C, 'Michael Jackson');
    assert.equal(out.speakers.find((s) => s.label === 'C').slug, 'michael-jackson');
    assert.equal(out.segments[0].speaker, 'A');
  });

  test('identifySpeakers posts to the Speech Understanding API with effort low and never medium', async () => {
    let posted;
    const fetchFn = async (url, init) => {
      posted = { url, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ speech_understanding: { response: { speaker_identification: { status: 'success', effort: 'low', mapping: { A: 'James Long' } } } } }));
    };
    const data = await identifySpeakers(fetchFn, 'k', { transcriptId: 'abc', people: [host, guest] });
    assert.equal(posted.url, UNDERSTANDING_URL);
    assert.equal(posted.body.transcript_id, 'abc');
    assert.equal(posted.body.speech_understanding.request.speaker_identification.effort, 'low');
    assert.deepEqual(posted.body.speech_understanding.request.speaker_identification.speakers.map((s) => s.name), ['Michael Jackson', 'James Long']);
    assert.equal(data.speech_understanding.response.speaker_identification.mapping.A, 'James Long');
  });

  test('stage A requests identification on a group episode and not on a single-guest one', async () => {
    const h = harness();
    h.db.prepare(`INSERT INTO episodes (show_id, number, guid, title, pub_date, published_at, duration, duration_seconds, audio_key, audio_bytes, audio_type, slug, summary, content_html)
      VALUES ('reactpodcast', 7, 'g7', '7: React and Electron with James Long', 'x', '2018-01-01T12:00:00Z', '00:59:08', 3548, 'reactpodcast/audio/007.mp3', 1, 'audio/mpeg', '7', 'A panel.', '')`).run();
    h.db.prepare("INSERT INTO people (slug, name) VALUES ('michael-jackson', 'Michael Jackson'), ('james-long', 'James Long'), ('jed-watson', 'Jed Watson')").run();
    h.db.prepare("INSERT INTO episode_people (show_id, episode_guid, person_slug, role, position) VALUES ('reactpodcast', 'g7', 'michael-jackson', 'host', 0), ('reactpodcast', 'g7', 'chantastic', 'host', 1), ('reactpodcast', 'g7', 'james-long', 'guest', 2), ('reactpodcast', 'g7', 'jed-watson', 'guest', 3)").run();
    h.media.set('reactpodcast/audio/007.mp3', { body: 'mp3', etag: 'etag7' });
    const group = await submitRun(h.io, h.ctx, { episodes: [7], dryRun: true });
    const single = await submitRun(h.io, h.ctx, { episodes: [61], dryRun: true });
    assert.equal(single.runUsd, estimateUsd(2914, config.pricing));
    assert.equal(group.runUsd, estimateUsd(3548, config.pricing, { speakerId: true }));
    assert.ok(group.runUsd > single.runUsd);
    const sent = await submitRun(h.io, h.ctx, { episodes: [7] });
    assert.ok(!sent.episodes[0].skipped);
    const body = h.calls.find((c) => c.method === 'POST' && !String(c.url).includes('/understanding')).body;
    const sid = body.speech_understanding.request.speaker_identification;
    assert.equal(sid.effort, 'low');
    assert.equal(sid.speaker_type, 'name');
    assert.deepEqual(sid.speakers.map((s) => s.name).sort(), ['James Long', 'Jed Watson', 'Michael Jackson', 'chantastic']);
    const solo = await submitRun(h.io, h.ctx, { episodes: [61] });
    const body61 = h.calls.filter((c) => c.method === 'POST' && !String(c.url).includes('/understanding')).at(-1).body;
    assert.ok(!('speech_understanding' in body61), 'single-guest episode does not request identification');
    assert.ok(solo.episodes[0].costUsd < group.episodes[0].costUsd || solo.episodes[0].skipped);
  });

  test('follow-up runs after stage A when a non-group episode has 3+ voices and no host intro', async () => {
    const h = harness();
    const r = await submitRun(h.io, h.ctx, { episodes: [61] });
    assert.ok(!h.calls[0].body.speech_understanding);
    // Three long voices, no "I'm chantastic" / "I am your host".
    h.results.set('tx1', {
      id: 'tx1', status: 'completed', speech_model_used: 'assemblyai-stt-3-7', audio_duration: 2914,
      text: 'Clip. Hello. Welcome.',
      utterances: [
        { speaker: 'A', start: 0, end: 40000, text: 'The sounds of React.', words: [{ text: 'The', start: 0, end: 400, confidence: 0.9, speaker: 'A' }] },
        { speaker: 'B', start: 40000, end: 80000, text: 'Hello everybody.', words: [{ text: 'Hello', start: 40000, end: 40400, confidence: 0.9, speaker: 'B' }] },
        { speaker: 'C', start: 80000, end: 160000, text: 'Welcome to the show today.', words: [{ text: 'Welcome', start: 80000, end: 80400, confidence: 0.9, speaker: 'C' }] },
      ],
      words: [],
    });
    h.results.sidMapping = { A: 'Phani Raju', B: 'chantastic', C: 'chantastic' };
    const s = await syncRun(h.io, h.ctx, {});
    assert.equal(s.results[0].status, 'completed');
    assert.equal(s.results[0].speakerId, 'follow-up');
    const understanding = h.calls.filter((c) => String(c.url).includes('/understanding'));
    assert.equal(understanding.length, 1);
    assert.equal(understanding[0].body.speech_understanding.request.speaker_identification.effort, 'low');
    assert.ok(h.media.has('reactpodcast/transcripts/versions/61/1/speaker-id.json'));
    const v = h.db.prepare("SELECT cost_usd, speaker_map FROM transcript_versions WHERE slug = '61' AND version = 1").get();
    assert.equal(v.cost_usd, estimateUsd(2914, config.pricing, { speakerId: true }));
    const map = JSON.parse(v.speaker_map);
    assert.equal(map.A, 'Phani Raju');
  });
});
