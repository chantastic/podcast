// Stage D: chapters and topics, from the corrected transcript (stage C). One model call per episode; code checks the
// answer. The model never writes a time: it points at a numbered line of the transcript and code reads the time off
// that line, so a chapter can only start where something was actually said.
//
//   cues (stage C) -> chapterLines: the same speaker's sentences joined into lines of about half a minute
//   -> one schema-constrained call: { chapters: [{ line, title }], topics: [{ name, kind }], summary }
//   -> judgeAnswer: lines must exist and run in order, titles short, chapters spaced out; topics must be said in the
//      episode. Anything else is refused and listed, never repaired.
//
// Like stage B, the model's answer is stored once per question (the lines, the model, the rules). Changing how code
// judges it (spacing, limits) re-judges the stored answer for nothing.
import { fingerprint } from './seeds.js';
import { clockTime } from '../transcripts.js';
import { renderChaptersJson, renderChapterLines, PODCAST_CHAPTERS_VERSION } from '../chapters.js';
import * as store from './store.js';
import { callGateway, modelPricing, tokenCostUsd, modelTag } from './correct.js';

export const CHAPTERS_PROMPT_VERSION = 'd6';
export const CHAPTERS_JUDGE_VERSION = 'j2';
export const TOPIC_KINDS = ['person', 'technology', 'organization', 'work', 'concept'];
export const CHAPTER_DEFAULTS = { lineMs: 30000, minGapMs: 120000, minChapters: 3, maxChapters: 20, maxTitleChars: 60, maxTopics: 15, firstWithinMs: 60000, firstTitle: 'Introduction', maxOutputTokens: 2000, estOutputTokens: 1000, summaryMinChars: 80, summaryMaxChars: 400 };
const round4 = (n) => Math.round(n * 10000) / 10000;
const estTokens = (s) => Math.ceil(String(s).length / 3.5);

// Sentences -> numbered lines. A line is one speaker and at most `lineMs` long, so a long answer still offers a
// chapter start every half minute.
export function chapterLines(cues, { lineMs = CHAPTER_DEFAULTS.lineMs } = {}) {
  const lines = [];
  let cur = null;
  for (const c of cues || []) {
    const text = String(c.text ?? '').trim();
    if (!text) continue;
    const who = c.speaker_name || (c.speaker ? `Speaker ${c.speaker}` : '');
    if (cur && cur.speaker === who && c.end_ms - cur.start_ms <= lineMs) { cur.text += ` ${text}`; cur.end_ms = c.end_ms; continue; }
    cur = { id: lines.length, start_ms: c.start_ms, end_ms: c.end_ms, speaker: who, text };
    lines.push(cur);
  }
  return lines;
}

export const CHAPTER_RULES = `You mark chapters and topics in a podcast episode and summarise it. You get the transcript as numbered lines: [line] time speaker: text.

Chapters
- A chapter starts where the conversation moves to a new subject. Point at the line where it starts; never write a time.
- The first chapter is line 0.
- Aim for one chapter every 5 to 10 minutes. Fewer, clearer chapters are better than many. Sponsor reads and the sign-off may be their own chapters.
- Title: 2 to 6 words, plain, in the words the speakers use. No numbering, no speaker names unless the chapter is about that person, no ending punctuation.

Topics
- The named things this episode is substantially about: people, technologies, organizations, works (books, talks, courses) and concepts.
- Use the spelling in the transcript. Only things said in the episode. Leave out passing mentions.
- At most 15, most important first.

Summary
- Two or three plain sentences saying what is actually discussed, for someone deciding whether to listen. Specific over general: name the things talked about.
- Only what is said in the episode: every claim, number and name has to come from the transcript. No praise, no "in this episode", no questions, no first person.
- If the show gives a voice below, write in it. The episode's opening lines are usually the host's spoken intro: take the framing from there and from the written intro, if one is given.
- Use the spellings in the transcript.
- Hard limit: 400 characters including spaces and punctuation, never more. Count before you finish, and prefer about 350 so you stay safely under. Prefer two sentences if three would go over.
- Plain text only: no markdown, HTML, asterisks, underscores, backticks, hash signs, brackets, or URLs. If a hashtag was said, write the words without the # character.
- Mid-sentence capitalized words are treated as names and must appear as whole words in the transcript or the episode title. Do not invent hyphenated or stylized names, nicknames, or clipped forms that were not said (for example "Angular-style", "JVM-based", or a short name like "Sev" unless that exact form appears).

Return JSON only.`;

export const CHAPTER_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['chapters', 'topics', 'summary'],
  properties: {
    summary: { type: 'string' },
    chapters: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['line', 'title'], properties: { line: { type: 'integer' }, title: { type: 'string' } } } },
    topics: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'kind'], properties: { name: { type: 'string' }, kind: { type: 'string', enum: TOPIC_KINDS } } } },
  },
};

// style: the show's own voice for the summary (chapters.summaryStyle in its transcription settings), in plain words.
// intro: what the host already wrote about this episode (its stored summary). It shows what they chose to lead with.
export function chapterMessages({ title, lines, style, intro }) {
  const body = lines.map((l) => `[${l.id}] ${clockTime(l.start_ms)} ${l.speaker}: ${l.text}`).join('\n');
  return [{ role: 'system', content: CHAPTER_RULES }, { role: 'user', content: `Episode: ${title}\n\n${style ? `Voice for the summary (the show's house style; the rules above still hold, and the example is only for voice, not content):\n${style}\n\n` : ''}${intro ? `The host's own written intro for this episode. It shows what they chose to lead with and how they say it. Build on it; do not copy it, and say what the conversation covers that it leaves out:\n${intro}\n\n` : ''}Transcript:\n${body}` }];
}

export function parseChapters(content) {
  let s = String(content || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1];
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  const j = JSON.parse(a >= 0 ? s.slice(a, b + 1) : s);
  return { chapters: Array.isArray(j.chapters) ? j.chapters : [], topics: Array.isArray(j.topics) ? j.topics : [], summary: typeof j.summary === 'string' ? j.summary : '' };
}

const fold = (s) => String(s ?? '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// How many times a name is said: whole words, any casing.
export function mentions(text, name) {
  const n = fold(name);
  if (!n) return 0;
  return (fold(text).match(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(n)}(?![\\p{L}\\p{N}])`, 'gu')) || []).length;
}

// A summary is kept only if it is the right size, one plain paragraph, and every name in it (a capitalised word that
// does not start a sentence) is said in the episode or is in its title. Otherwise there is none, with the reason.
export function judgeSummary(summary, text, title = '', options = {}) {
  const o = { ...CHAPTER_DEFAULTS, ...options };
  const s = String(summary ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return { summary: null, summaryRefused: 'empty' };
  if (s.length < o.summaryMinChars) return { summary: null, summaryRefused: `under ${o.summaryMinChars} characters` };
  if (s.length > o.summaryMaxChars) return { summary: null, summaryRefused: `over ${o.summaryMaxChars} characters` };
  if (/[*_#`<>\[\]]|https?:/.test(s)) return { summary: null, summaryRefused: 'markup or a link' };
  const source = `${title} ${text}`;
  const words = s.split(' ');
  const unknown = [];
  words.forEach((w, i) => {
    const core = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}#+]+$/gu, '').replace(/['\u2019]s$/u, '');
    const startsSentence = i === 0 || /[.!?]["')\u201d]?$/.test(words[i - 1]);
    if (core && /^\p{Lu}/u.test(core) && !startsSentence && !mentions(source, core)) unknown.push(core);
  });
  if (unknown.length) return { summary: null, summaryRefused: `names not said in the episode: ${[...new Set(unknown)].join(', ')}` };
  return { summary: s };
}

// Code's verdict on the model's answer. Returns what is kept and, with a reason, what is not.
export function judgeAnswer(answer, lines, options = {}) {
  const o = { ...CHAPTER_DEFAULTS, ...options };
  const chapters = [], chaptersRefused = [], topics = [], topicsRefused = [];
  const refuse = (c, why) => chaptersRefused.push({ line: c?.line ?? null, title: c?.title ?? null, why });
  for (const c of answer.chapters || []) {
    const line = Number.isInteger(c?.line) ? lines[c.line] : null;
    const title = String(c?.title ?? '').replace(/\s+/g, ' ').trim().replace(/[.:;,]+$/, '');
    const last = chapters[chapters.length - 1];
    if (!line) refuse(c, 'no such line');
    else if (!title) refuse(c, 'empty title');
    else if (title.length > o.maxTitleChars) refuse(c, `title over ${o.maxTitleChars} characters`);
    else if (last && line.start_ms <= last.start_ms) refuse(c, 'out of order');
    else if (last && line.start_ms - last.start_ms < o.minGapMs) refuse(c, `starts under ${Math.round(o.minGapMs / 1000)}s after the chapter before it`);
    else if (chapters.some((k) => fold(k.title) === fold(title))) refuse(c, 'same title as an earlier chapter');
    else if (chapters.length >= o.maxChapters) refuse(c, `over ${o.maxChapters} chapters`);
    else chapters.push({ start_ms: line.start_ms, line: line.id, title });
  }
  // Players want the first chapter at zero. One that starts in the opening minute is moved there; otherwise the
  // opening gets a plain chapter of its own.
  // The added chapter keeps the same rules as the rest: spacing (a first chapter closer than the minimum gap is moved
  // instead), no repeated title, and the count limit.
  if (chapters.length) {
    if (chapters[0].start_ms <= Math.max(o.firstWithinMs, o.minGapMs - 1)) chapters[0].start_ms = 0;
    else {
      const twin = chapters.findIndex((k) => fold(k.title) === fold(o.firstTitle));
      if (twin >= 0) chaptersRefused.push({ line: chapters[twin].line, title: chapters[twin].title, why: 'same title as the added opening chapter' }), chapters.splice(twin, 1);
      chapters.unshift({ start_ms: 0, line: 0, title: o.firstTitle, added: true });
      if (chapters.length > o.maxChapters) { const x = chapters.pop(); chaptersRefused.push({ line: x.line, title: x.title, why: `over ${o.maxChapters} chapters` }); }
    }
  }
  let kept = chapters, note = null;
  if (chapters.length < o.minChapters) { kept = []; note = `only ${chapters.length} usable chapters (players need ${o.minChapters}); none written`; }

  const text = lines.map((l) => l.text).join(' ');
  for (const t of answer.topics || []) {
    const name = String(t?.name ?? '').replace(/\s+/g, ' ').trim();
    const said = mentions(text, name);
    if (!name) topicsRefused.push({ name: t?.name ?? null, kind: t?.kind ?? null, why: 'empty name' });
    else if (!TOPIC_KINDS.includes(t.kind)) topicsRefused.push({ name, kind: t?.kind ?? null, why: 'unknown kind' });
    else if (!said) topicsRefused.push({ name, kind: t.kind, why: 'not said in the episode' });
    else if (topics.some((k) => fold(k.name) === fold(name))) topicsRefused.push({ name, kind: t.kind, why: 'listed twice' });
    else if (topics.length >= o.maxTopics) topicsRefused.push({ name, kind: t.kind, why: `over ${o.maxTopics} topics` });
    else topics.push({ name, kind: t.kind, mentions: said });
  }
  return { chapters: kept, chaptersRefused, topics, topicsRefused, ...judgeSummary(answer.summary, text, o.title, o), ...(note ? { note } : {}) };
}

// ---------- exporters ----------
// The files other apps read are written by the same code the site serves them with (src/chapters.js).
export { renderChaptersJson, renderChapterLines, PODCAST_CHAPTERS_VERSION };

// ---------- the stage ----------
const settingsOf = (config) => ({ ...CHAPTER_DEFAULTS, ...(config.chapters || {}) });
export const chaptersAnswerKey = (show, slug, version, model, key) => `${show.r2Prefix}transcripts/versions/${slug}/${version}/chapters/${modelTag(model)}-${key.slice(0, 16)}.answer.json`;
// Spend is recorded beside stage B (one month cap for everything). The model column carries a prefix so stage B's
// cost estimates, which learn from past runs of a model, never read these rows.
export const chaptersModel = (model) => `chapters:${model}`;

export async function chaptersPlan(ctx, { slug, version, model, title, cues, intro = '' }) {
  const o = settingsOf(ctx.config);
  const lines = chapterLines(cues, o);
  const style = String(ctx.config.chapters?.summaryStyle || '').trim();
  intro = String(intro || '').replace(/\bhttps?:\/\/\S+/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500);
  const messages = chapterMessages({ title, lines, style, intro });
  const key = await fingerprint({ stage: 'D', prompt: CHAPTERS_PROMPT_VERSION, rules: CHAPTER_RULES, schema: CHAPTER_SCHEMA, model, slug, version, title, style, intro, lineMs: o.lineMs, lines: lines.map((l) => [l.start_ms, l.speaker, l.text]) });
  const input = messages.reduce((a, m) => a + estTokens(m.content), 0);
  const usd = round4(tokenCostUsd(modelPricing(ctx.config, model), { input, output: o.estOutputTokens }));
  return { settings: o, lines, messages, key, intro, estimate: { inputTokens: input, outputTokens: o.estOutputTokens, usd } };
}

// base: the stage C file stem (keys.json without ".json"), so the chapters sit beside the captions they belong to.
export async function runStageD(io, ctx, { slug, version, model, title, cues, intro = '', base, force = false, budget }) {
  const { show, config } = ctx;
  const plan = await chaptersPlan(ctx, { slug, version, model, title, cues, intro });
  const k = { showId: show.id, slug, version, model: chaptersModel(model), cacheKey: plan.key };
  const answerKey = chaptersAnswerKey(show, slug, version, model, plan.key);
  const t0 = Date.now();
  let stored = force ? null : await io.media.get(answerKey);
  let answer = stored ? JSON.parse(stored) : null;
  const replay = answer ? { originalCostUsd: answer.costUsd ?? null, originalCreatedAt: answer.createdAt ?? null } : null;
  if (!answer) {
    if (budget) budget.check(plan.estimate.usd, `${slug} chapters ${model}`);
    await store.startCorrection(io.db, k, plan.estimate.usd, io.now());
    let res, costUsd = 0;
    try {
      res = await callGateway(io, config, model, plan.messages, { name: 'episode_chapters', schema: CHAPTER_SCHEMA, maxTokens: plan.settings.maxOutputTokens });
      costUsd = round4(tokenCostUsd(modelPricing(config, model), res.usage));
      answer = { ...parseChapters(res.content), usage: res.usage, costUsd, requestId: res.requestId, finish: res.finish, createdAt: io.now().toISOString() };
    } catch (err) {
      await store.finishCorrection(io.db, k, { status: 'failed', costUsd, inputTokens: res?.usage.input, outputTokens: res?.usage.output, runMs: Date.now() - t0, error: err.message }, io.now());
      if (budget) budget.spend(costUsd);
      throw err;
    }
    await io.media.put(answerKey, JSON.stringify({ key: plan.key, slug, version, model, ...answer }, null, 1), 'application/json; charset=utf-8');
    await store.finishCorrection(io.db, k, { status: 'completed', costUsd, inputTokens: res.usage.input, outputTokens: res.usage.output, runMs: Date.now() - t0, r2Key: answerKey }, io.now());
    if (budget) budget.spend(costUsd);
  }
  // A name the host wrote in their own intro is as good as one said aloud.
  const judged = judgeAnswer(answer, plan.lines, { ...plan.settings, title: `${title} ${plan.intro}` });
  const keys = { record: `${base}.d.json`, chapters: `${base}.chapters.json`, lines: `${base}.chapters.txt` };
  const doc = { stage: 'D', slug, version, model, key: plan.key, prompt: CHAPTERS_PROMPT_VERSION, judge: CHAPTERS_JUDGE_VERSION, lines: plan.lines.length, estimate: plan.estimate,
    usage: answer.usage || null, costUsd: replay ? 0 : answer.costUsd, ...(replay ? { replay } : {}), ...judged, createdAt: io.now().toISOString() };
  await io.media.put(keys.record, JSON.stringify(doc, null, 1), 'application/json; charset=utf-8');
  // Always written, even empty: a stricter re-judge must not leave an earlier run's chapters at the same address.
  await io.media.put(keys.chapters, renderChaptersJson(judged.chapters), 'application/json+chapters; charset=utf-8');
  await io.media.put(keys.lines, judged.chapters.length ? `${renderChapterLines(judged.chapters)}\n` : '', 'text/plain; charset=utf-8');
  return { replayed: !!replay, doc, keys, plan };
}
