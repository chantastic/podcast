// Promotion (src/transcription/promote.js): a staged transcript goes live in one statement, and can be taken back.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { promoteEpisode, undoPromotion } from '../src/transcription/promote.js';

const root = new URL('../', import.meta.url);
const show = { id: 'reactpodcast', r2Prefix: 'reactpodcast/' };
function harness({ live = true } = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('migrations/', root)).sort()) db.exec(readFileSync(new URL(`migrations/${f}`, root), 'utf8'));
  if (live) db.prepare(`INSERT INTO transcripts (show_id, slug, guid, assemblyai_id, speech_model, text, segments, speakers, speaker_map, audio_duration_seconds, r2_json_key, r2_vtt_key, created_at, updated_at)
    VALUES ('reactpodcast', '61', 'g61', 'old-id', 'm0', 'Old text.', '[{"start_ms":0,"end_ms":9,"speaker":"A","speaker_name":"Michael Chan","text":"Old text."}]', '[{"label":"A","name":"Michael Chan"}]', '{"A":"Michael Chan"}', 2914, 'transcripts/61.json', 'transcripts/61.vtt', 'c0', 'u0')`).run();
  db.prepare(`INSERT INTO transcript_versions (show_id, slug, version, status, fingerprint, provider_id, speech_model, params, cost_estimate_usd, audio_duration_seconds, created_at, updated_at) VALUES ('reactpodcast', '61', 3, 'completed', 'f', 'new-id', 'm1', '{}', 0.2, 2914, 'x', 'x')`).run();
  const sql = [];
  let clock = 0;
  const io = { db: { chunk: 50, all: async (q, p = []) => db.prepare(q).all(...p), run: async (q, p = []) => { sql.push(q); db.prepare(q).run(...p); } }, now: () => new Date(Date.UTC(2026, 11, 1, 0, 0, clock++)), log: () => {} };
  const row = () => db.prepare("SELECT * FROM transcripts WHERE slug = '61'").get();
  const stageA = { version: 3, provider_id: 'new-id', speech_model: 'm1', audio_duration_seconds: 2914 };
  const render = (key, text = 'This is React Podcast.') => ({ cKey: key, keys: { json: `v/61/3.opus.${key}.json`, md: `v/61/3.opus.${key}.md`, vtt: `v/61/3.opus.${key}.vtt` },
    cues: [{ start_ms: 100, end_ms: 1550, speaker: 'A', speaker_name: 'chantastic', text, segment: 0, exact: true }, { start_ms: 1830, end_ms: 2900, speaker: 'B', speaker_name: 'Phani Raju', text: 'Thanks for having me, this sentence is long enough to need more than one chunk.', segment: 1 }],
    named: { speakers: [{ label: 'A', name: 'chantastic', slug: 'chantastic' }, { label: 'B', name: 'Phani Raju', slug: 'phani-raju' }], speakerMap: { A: 'chantastic', B: 'Phani Raju' } } });
  const args = (c, extra = {}) => ({ slug: '61', guid: 'g61', stageA, c, model: 'opus', who: 'chan', ...extra });
  return { db, io, sql, row, render, args, ctx: { show, config: {} } };
}

describe('promote', () => {
  test('the staged cues go live; the row keeps its guid and loses nothing else it needs', async () => {
    const h = harness();
    const r = await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa')));
    assert.equal(r.status, 'promoted');
    const live = h.row();
    assert.deepEqual(JSON.parse(live.segments).map((s) => [s.speaker_name, s.text.slice(0, 22)]), [['chantastic', 'This is React Podcast.'], ['Phani Raju', 'Thanks for having me, ']]);
    assert.deepEqual(Object.keys(JSON.parse(live.segments)[0]), ['start_ms', 'end_ms', 'speaker', 'speaker_name', 'text']);
    assert.deepEqual([live.guid, live.assemblyai_id, live.speech_model, live.r2_json_key, live.r2_vtt_key, live.created_at], ['g61', 'new-id', 'm1', 'v/61/3.opus.aaa.json', 'v/61/3.opus.aaa.vtt', 'c0']);
    assert.equal(JSON.parse(live.speaker_map).A, 'chantastic');
    assert.ok(live.text.startsWith('This is React Podcast. Thanks'));
    assert.equal(h.db.prepare("SELECT promoted_at FROM transcript_versions WHERE slug = '61'").get().promoted_at, r.at);
  });
  test('the live row is written by exactly one statement, however large the transcript', async () => {
    const h = harness();
    await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa')));
    assert.ok(h.sql.filter((q) => /UPDATE transcript_promotions SET segments = segments \|\|/.test(q)).length > 2, 'the large value arrived in chunks');
    assert.equal(h.sql.filter((q) => /INTO transcripts\b|UPDATE transcripts\b|DELETE FROM transcripts\b/.test(q)).length, 1);
  });
  test('undo puts back exactly what was live before', async () => {
    const h = harness();
    const before = h.row();
    await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa')));
    const u = await undoPromotion(h.io, h.ctx, { slug: '61' });
    assert.equal(u.status, 'undone');
    assert.deepEqual(h.row(), before);
    assert.equal(h.db.prepare("SELECT promoted_at FROM transcript_versions WHERE slug = '61'").get().promoted_at, null);
    await assert.rejects(undoPromotion(h.io, h.ctx, { slug: '61' }), /nothing promoted/);
  });
  test('two promotions undo one at a time, newest first', async () => {
    const h = harness();
    const before = h.row();
    await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa')));
    await promoteEpisode(h.io, h.ctx, h.args(h.render('bbb', 'Second render.')));
    assert.ok(h.row().text.startsWith('Second render.'));
    await undoPromotion(h.io, h.ctx, { slug: '61' });
    assert.equal(h.row().r2_json_key, 'v/61/3.opus.aaa.json');
    assert.ok(h.db.prepare("SELECT promoted_at FROM transcript_versions WHERE slug = '61'").get().promoted_at, 'the version is still live through the first promotion');
    await undoPromotion(h.io, h.ctx, { slug: '61' });
    assert.deepEqual(h.row(), before);
  });
  test('an episode with no live transcript gets one; undo removes it', async () => {
    const h = harness({ live: false });
    await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa')));
    assert.equal(h.row().guid, 'g61');
    await undoPromotion(h.io, h.ctx, { slug: '61' });
    assert.equal(h.row(), undefined);
  });
  test('the same render again is skipped; a dry run writes nothing', async () => {
    const h = harness();
    assert.equal((await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa'), { dryRun: true }))).status, 'would promote');
    assert.equal(h.sql.length, 0);
    await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa')));
    const n = h.sql.length;
    assert.equal((await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa')))).status, 'already live');
    assert.equal(h.sql.length, n);
    assert.equal((await undoPromotion(h.io, h.ctx, { slug: '61', dryRun: true })).status, 'would undo');
    assert.equal(h.sql.length, n);
  });
  test('chapters and topics go live with the transcript, and come back off with undo', async () => {
    const h = harness();
    const d = { chapters: [{ start_ms: 0, line: 0, title: 'Welcome' }, { start_ms: 360000, line: 9, title: 'Why' }, { start_ms: 720000, line: 20, title: 'How' }], topics: [{ name: 'React', kind: 'technology', mentions: 9 }], summary: 'What the episode covers.' };
    assert.equal((await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa')))).chapters, 0);
    assert.equal(h.row().chapters, null);
    const r = await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa'), { d }));
    assert.equal(r.status, 'promoted', 'same render, but now it has chapters');
    assert.deepEqual(JSON.parse(h.row().chapters), [{ start_ms: 0, title: 'Welcome' }, { start_ms: 360000, title: 'Why' }, { start_ms: 720000, title: 'How' }]);
    assert.deepEqual(JSON.parse(h.row().topics), d.topics);
    assert.equal(h.row().summary, 'What the episode covers.');
    assert.equal((await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa'), { d }))).status, 'already live');
    assert.equal((await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa')))).status, 'already live', 'a missing stage D record never wipes live chapters');
    assert.ok(h.row().chapters);
    assert.equal((await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa'), { d: { ...d, topics: [{ name: 'Redux', kind: 'technology', mentions: 2 }] } }))).status, 'promoted', 'topics alone changed');
    await undoPromotion(h.io, h.ctx, { slug: '61' });
    await undoPromotion(h.io, h.ctx, { slug: '61' });
    assert.equal(h.row().chapters, null);
    assert.equal(h.row().r2_json_key, 'v/61/3.opus.aaa.json');
  });
  test('undo leaves a transcript alone if something else changed it since', async () => {
    const h = harness();
    await promoteEpisode(h.io, h.ctx, h.args(h.render('aaa')));
    h.db.prepare("UPDATE transcripts SET r2_json_key = 'elsewhere.json' WHERE slug = '61'").run();
    await assert.rejects(undoPromotion(h.io, h.ctx, { slug: '61' }), /changed since/);
    h.db.prepare("UPDATE transcripts SET r2_json_key = 'v/61/3.opus.aaa.json', text = 'edited', updated_at = 'later' WHERE slug = '61'").run();
    await assert.rejects(undoPromotion(h.io, h.ctx, { slug: '61' }), /changed since/, 'same file key, but edited since');
  });
});
