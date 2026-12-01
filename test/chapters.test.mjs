// Stage D (src/transcription/chapters.js): chapters and topics from the corrected transcript.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chapterLines, judgeAnswer, judgeSummary, renderChaptersJson, renderChapterLines, mentions, runStageD, chaptersPlan, CHAPTER_SCHEMA } from '../src/transcription/chapters.js';

const config = JSON.parse(readFileSync(new URL('../shows/transcription/reactpodcast.json', import.meta.url), 'utf8'));
const show = { id: 'reactpodcast', r2Prefix: 'reactpodcast/' };
const min = (m, s = 0) => (m * 60 + s) * 1000;
// A 40-minute episode: the host asks, the guest answers for two minutes, twenty times.
const cues = [];
for (let i = 0; i < 20; i++) {
  cues.push({ start_ms: min(i * 2), end_ms: min(i * 2, 5), speaker: 'A', speaker_name: 'chantastic', text: i === 0 ? 'This is React Podcast.' : `Question ${i} about Redwood?` });
  for (let j = 0; j < 4; j++) cues.push({ start_ms: min(i * 2, 10 + j * 12), end_ms: min(i * 2, 20 + j * 12), speaker: 'B', speaker_name: 'Tom Preston-Werner', text: `Answer ${i}.${j} mentions GraphQL and Prisma.` });
}
const lines = chapterLines(cues);
const lineAt = (ms) => lines.find((l) => l.start_ms === ms).id;

describe('chapter lines', () => {
  test('one speaker per line, at most half a minute, numbered in order', () => {
    assert.ok(lines.every((l, i) => l.id === i && l.end_ms - l.start_ms <= 30000));
    assert.equal(lines[0].text, 'This is React Podcast.');
    assert.equal(lines[1].speaker, 'Tom Preston-Werner');
    assert.ok(lines.length < cues.length, 'sentences are joined');
  });
});

describe('judging the answer', () => {
  const good = { chapters: [{ line: 0, title: 'Welcome' }, { line: lineAt(min(6)), title: 'Why Redwood.' }, { line: lineAt(min(20)), title: 'GraphQL and Prisma' }, { line: lineAt(min(38)), title: 'Where to find Tom' }], topics: [{ name: 'Redwood', kind: 'technology' }, { name: 'graphql', kind: 'technology' }] };
  test('times come from the lines; trailing punctuation goes', () => {
    const r = judgeAnswer(good, lines);
    assert.deepEqual(r.chapters.map((c) => [c.start_ms, c.title]), [[0, 'Welcome'], [min(6), 'Why Redwood'], [min(20), 'GraphQL and Prisma'], [min(38), 'Where to find Tom']]);
    assert.deepEqual(r.chaptersRefused, []);
  });
  test('refuses lines that do not exist, run backwards, crowd the last chapter, or repeat a title', () => {
    const r = judgeAnswer({ topics: [], chapters: [...good.chapters.slice(0, 2), { line: 9999, title: 'Nowhere' }, { line: lineAt(min(4)), title: 'Backwards' }, { line: lineAt(min(6, 10)), title: 'Too soon' }, { line: lineAt(min(12)), title: 'why redwood' }, { line: lineAt(min(14)), title: 'x'.repeat(61) }, ...good.chapters.slice(2)] }, lines);
    assert.deepEqual(r.chaptersRefused.map((c) => c.why), ['no such line', 'out of order', 'starts under 120s after the chapter before it', 'same title as an earlier chapter', 'title over 60 characters']);
    assert.equal(r.chapters.length, 4);
  });
  test('the first chapter is always at zero', () => {
    const late = judgeAnswer({ topics: [], chapters: [{ line: lineAt(min(4)), title: 'Why Redwood' }, ...good.chapters.slice(2)] }, lines);
    assert.deepEqual(late.chapters[0], { start_ms: 0, line: 0, title: 'Introduction', added: true });
    // The added chapter obeys the same rules: a first chapter under the minimum gap is moved, not preceded.
    const close = judgeAnswer({ topics: [], chapters: [{ line: lineAt(min(2)), title: 'Why Redwood' }, ...good.chapters.slice(2)] }, lines, { minGapMs: 300000 });
    assert.deepEqual([close.chapters[0].start_ms, close.chapters[0].title], [0, 'Why Redwood']);
    const twin = judgeAnswer({ topics: [], chapters: [{ line: lineAt(min(4)), title: 'Why Redwood' }, { line: lineAt(min(8)), title: 'introduction' }, ...good.chapters.slice(2)] }, lines, { maxChapters: 3 });
    assert.deepEqual(twin.chapters.map((c) => c.title), ['Introduction', 'Why Redwood', 'GraphQL and Prisma']);
    assert.deepEqual(twin.chaptersRefused.map((c) => c.why), ['over 3 chapters', 'same title as the added opening chapter']);
    const near = judgeAnswer({ topics: [], chapters: [{ line: 1, title: 'Welcome' }, ...good.chapters.slice(1)] }, lines);
    assert.equal(near.chapters[0].start_ms, 0);
  });
  test('fewer than three usable chapters writes none, and says so', () => {
    const r = judgeAnswer({ topics: [], chapters: good.chapters.slice(0, 2) }, lines);
    assert.deepEqual(r.chapters, []);
    assert.match(r.note, /only 2 usable chapters/);
  });
  test('a topic has to be said in the episode', () => {
    const r = judgeAnswer({ chapters: [], topics: [...good.topics, { name: 'Gatsby', kind: 'technology' }, { name: 'GraphQL', kind: 'technology' }, { name: 'Prisma', kind: 'gadget' }] }, lines);
    assert.deepEqual(r.topics.map((t) => t.name), ['Redwood', 'graphql']);
    assert.ok(r.topics[1].mentions === 80);
    assert.deepEqual(r.topicsRefused.map((t) => t.why), ['not said in the episode', 'listed twice', 'unknown kind']);
  });
  test('mentions match whole words, with punctuation in names', () => {
    assert.equal(mentions('We use Next.js and next.js, not Nextjs.', 'Next.js'), 2);
    assert.equal(mentions('Reactive, not react-ish? React.', 'React'), 2);
    assert.equal(mentions('C# and C++', 'C#'), 1);
  });
});

describe('the summary', () => {
  const text = 'Tom Preston-Werner talks about RedwoodJS, GraphQL and Prisma. He co-founded GitHub.';
  const good = 'Tom Preston-Werner explains why he built RedwoodJS and how it pairs GraphQL with Prisma. He also looks back at GitHub.';
  test('kept when every name in it is said in the episode or is in the title', () => {
    assert.deepEqual(judgeSummary(`  ${good}  `, text), { summary: good });
    assert.equal(judgeSummary(good.replace('GitHub', 'Jamstack'), text, '117: Bringing full-stack to Jamstack').summary, good.replace('GitHub', 'Jamstack'));
  });
  test('refused, never repaired: a name that was not said, wrong size, markup', () => {
    assert.equal(judgeSummary(good.replace('GitHub', 'Vercel'), text).summaryRefused, 'names not said in the episode: Vercel');
    assert.equal(judgeSummary('Too short.', text).summaryRefused, 'under 80 characters');
    assert.equal(judgeSummary(`${good} ${'and more '.repeat(40)}`, text).summaryRefused, 'over 400 characters');
    assert.equal(judgeSummary(good.replace('RedwoodJS', '**RedwoodJS**'), text).summaryRefused, 'markup or a link');
    assert.deepEqual(judgeSummary('', text), { summary: null, summaryRefused: 'empty' });
  });
  test('the stage record carries it', () => {
    const said = 'The guest answers twenty questions about Redwood and keeps coming back to GraphQL and Prisma along the way.';
    assert.equal(judgeAnswer({ chapters: [], topics: [], summary: said }, lines).summary, said);
  });
});

describe('exporters', () => {
  const ch = [{ start_ms: 0, title: 'Welcome' }, { start_ms: 3725999, title: 'Sign-off' }];
  test('Podcasting 2.0 chapters file: whole seconds, title', () => assert.deepEqual(JSON.parse(renderChaptersJson(ch)), { version: '1.2.0', chapters: [{ startTime: 0, title: 'Welcome' }, { startTime: 3725, title: 'Sign-off' }] }));
  test('description lines start at 00:00:00', () => assert.equal(renderChapterLines(ch), '00:00:00 Welcome\n01:02:05 Sign-off'));
});

describe('the stage (fake gateway, R2, D1)', () => {
  const answer = { chapters: [{ line: 0, title: 'Welcome' }, { line: lineAt(min(6)), title: 'Why Redwood' }, { line: lineAt(min(20)), title: 'GraphQL and Prisma' }], topics: [{ name: 'Redwood', kind: 'technology' }, { name: 'Gatsby', kind: 'technology' }] };
  const harness = () => {
    const media = new Map(), sql = [], sent = [];
    const io = { db: { all: async () => [], run: async (q, p) => { sql.push([q, p]); } }, media: { get: async (k) => media.get(k) ?? null, put: async (k, b) => { media.set(k, b); } }, apiKey: 'k', now: () => new Date('2026-11-30T12:00:00Z'),
      fetch: async (url, init) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ request_id: 'r1', choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: 'stop' }], usage: { prompt_tokens: 20000, completion_tokens: 500 } })); } };
    const spent = [];
    const budget = { check: (usd) => { if (usd > 1) throw new Error('over the run cap'); }, spend: (usd) => spent.push(usd) };
    return { io, media, sql, sent, spent, budget, ctx: { show, config } };
  };
  const args = { slug: '117', version: 1, model: 'claude-opus-5-5', title: '117: Tom Preston-Werner on Redwood', cues, base: 'reactpodcast/transcripts/versions/117/1.claude-opus-5-5.abc' };

  test('asks once with the schema, writes the record and both chapter files, counts the spend', async () => {
    const h = harness();
    const r = await runStageD(h.io, h.ctx, { ...args, budget: h.budget });
    assert.equal(h.sent.length, 1);
    assert.deepEqual(h.sent[0].response_format.json_schema, { name: 'episode_chapters', strict: true, schema: CHAPTER_SCHEMA });
    assert.equal(h.sent[0].max_tokens, 2000);
    assert.ok(h.sent[0].messages[1].content.includes('[0] 00:00:00 chantastic: This is React Podcast.'));
    assert.equal(r.doc.costUsd, 0.09);
    assert.deepEqual(h.spent, [0.09]);
    assert.deepEqual(r.doc.topics.map((t) => t.name), ['Redwood']);
    assert.equal(h.media.get(`${args.base}.chapters.txt`), '00:00:00 Welcome\n00:06:00 Why Redwood\n00:20:00 GraphQL and Prisma\n');
    assert.equal(JSON.parse(h.media.get(`${args.base}.chapters.json`)).chapters.length, 3);
    assert.equal(JSON.parse(h.media.get(`${args.base}.d.json`)).stage, 'D');
    // Recorded beside stage B for the month cap, under a model name stage B's estimates never read.
    assert.ok(h.sql.every(([, p]) => p.includes('chapters:claude-opus-5-5')));
  });
  test('the same transcript again is free; new judging rules re-judge the stored answer', async () => {
    const h = harness();
    await runStageD(h.io, h.ctx, { ...args, budget: h.budget });
    const again = await runStageD(h.io, { ...h.ctx, config: { ...config, chapters: { ...config.chapters, minGapMs: 600000 } } }, { ...args, budget: h.budget });
    assert.equal(h.sent.length, 1, 'no second call');
    assert.equal(again.replayed, true);
    assert.equal(again.doc.costUsd, 0);
    assert.deepEqual(h.spent, [0.09]);
    assert.deepEqual(again.doc.chapters, [], 'ten-minute spacing leaves two chapters, so none are written');
    assert.deepEqual(JSON.parse(h.media.get(`${args.base}.chapters.json`)).chapters, [], 'the earlier chapters file is overwritten');
    assert.equal(h.media.get(`${args.base}.chapters.txt`), '');
  });
  test('the show\'s voice for the summary is part of the question', async () => {
    const plain = await chaptersPlan({ show, config: { ...config, chapters: {} } }, args);
    const voiced = await chaptersPlan({ show, config: { ...config, chapters: { summaryStyle: 'Direct and upfront.' } } }, args);
    assert.ok(!plain.messages[1].content.includes('Voice for the summary'));
    assert.ok(voiced.messages[1].content.includes('Voice for the summary') && voiced.messages[1].content.includes('Direct and upfront.'));
    assert.notEqual(plain.key, voiced.key, 'a new voice asks again');
    assert.match(config.chapters.summaryStyle, /Direct and upfront/);
  });
  test('the host\'s written intro informs the summary, and its names count as known', async () => {
    const intro = 'Tom Preston-Werner is building a full-stack framework. https://example.com/x See Jamstack.';
    const plan = await chaptersPlan({ show, config }, { ...args, intro });
    assert.ok(plan.messages[1].content.includes("The host's own written intro") && plan.messages[1].content.includes('Tom Preston-Werner is building'));
    assert.ok(!plan.messages[1].content.includes('https://'), 'links are left out');
    assert.notEqual(plan.key, (await chaptersPlan({ show, config }, args)).key);
    const h = harness();
    const said = 'The guest answers twenty questions about Redwood, and explains where Jamstack fits with GraphQL and Prisma today.';
    h.io.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ...answer, summary: said }) } }], usage: {} }));
    assert.equal((await runStageD(h.io, h.ctx, { ...args, intro })).doc.summary, said, 'Jamstack is only in the intro');
    const h2 = harness();
    h2.io.fetch = h.io.fetch;
    assert.match((await runStageD(h2.io, h2.ctx, args)).doc.summaryRefused, /Jamstack/);
  });
  test('a corrected word is a new question', async () => {
    const a = await chaptersPlan({ show, config }, args);
    const b = await chaptersPlan({ show, config }, { ...args, cues: cues.map((c, i) => (i === 5 ? { ...c, text: 'Changed.' } : c)) });
    assert.notEqual(a.key, b.key);
  });
  test('the cap stops it before anything is sent', async () => {
    const h = harness();
    await assert.rejects(runStageD(h.io, h.ctx, { ...args, budget: { check: () => { throw new Error('over the month cap'); }, spend: () => {} } }), /month cap/);
    assert.equal(h.sent.length, 0);
  });
});
