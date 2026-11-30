// Stage B (LLM correction) and stage C (pinned corrections + render) of the transcript workflow (Chan's brief
// "LLM correction pass", 2026-11-29). Show-agnostic; io is the same object run.js uses.
//
// Stage B input is ONLY the new seeded transcript (stage A raw AssemblyAI JSON) plus evidence: the episode's seed
// list, its notes and description with URLs stripped (the only place the description is used), any note fixes, and
// word-level confidence (words under config.lowConfidence are marked). Never a previous transcript.
// The model returns a list of edits {segment, old, new, source, reason, confidence} and "needs a listen" notes;
// code validates and applies them (validateEdit). Timestamps and speaker labels are never touched.
// Stage C applies pinned corrections (fixes of kind 'pin'); a pin whose expected old text no longer matches is
// skipped and reported stale, never forced. Then VTT, Markdown, JSON and HTML are rendered to R2.
//
// Caching: stage B is keyed by stage A result + seeds + notes evidence + model + prompt version + chunk size +
// threshold (+ validation settings); a completed run with the same key is reused at no cost. Stage C always re-runs
// (no API cost); its output file names carry a hash of everything that went into them, so edge caches never serve a
// stale render.
import { fingerprint, decode } from './seeds.js';
import { composeNotes } from '../notes.js';
import { renderMarkdown, renderVtt, nameSpeakersFromPeople } from './result.js';
import { soundsAlike } from './diff.js';
import { clockTime } from '../transcripts.js';
import * as store from './store.js';

export const PROMPT_VERSION = 'c1';
const round4 = (n) => Math.round(n * 10000) / 10000;

// ---------- evidence ----------
const stripTags = (s) => decode(String(s ?? '').replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' '));
export const stripUrls = (s) => String(s ?? '').replace(/\bhttps?:\/\/\S+/gi, ' ').replace(/\bwww\.\S+/gi, ' ');
// Notes as plain text (link TEXT kept, hrefs dropped), then the description, then note fixes. URLs stripped.
export function evidenceText({ episode, people = [], sponsors = [], notesFromEntities = false, noteFixes = [] }) {
  const html = notesFromEntities ? composeNotes({ notesFromEntities: true }, episode.notesHtml || '', { people, sponsors }) : episode.notesHtml || '';
  const tidy = (t) => stripUrls(t).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  const parts = [`Title: ${episode.title}`, `Episode notes:\n${tidy(stripTags(html))}`];
  if (episode.summary) parts.push(`Description:\n${tidy(stripTags(episode.summary))}`);
  if (noteFixes.length) parts.push(`Added notes (fixes):\n${noteFixes.map((f) => `- ${f.text}`).join('\n')}`);
  return parts.join('\n\n');
}

// ---------- segments ----------
// Stage A raw -> segments with ids and words (aligned 1:1 with the segment text tokens).
export function wordSegments(raw) {
  return (raw.utterances || []).map((u, id) => {
    const text = String(u.text || '').trim();
    const toks = text.split(/\s+/);
    const words = (u.words || []).map((w) => ({ text: w.text, start: w.start, end: w.end, confidence: w.confidence, speaker: w.speaker }));
    const aligned = words.length === toks.length && words.every((w, i) => w.text === toks[i]);
    return { id, start_ms: u.start, end_ms: u.end, speaker: u.speaker, text, words: aligned ? words : null };
  });
}

// ~chunkMinutes per chunk, split on segment boundaries; each chunk carries the previous chunk's last N segments as
// read-only context.
export function chunkSegments(segs, { chunkMinutes = 15, contextSegments = 3 } = {}) {
  const limit = chunkMinutes * 60000, chunks = [];
  let cur = [];
  for (const s of segs) {
    if (cur.length && s.end_ms - segs[cur[0]].start_ms > limit) { chunks.push(cur); cur = []; }
    cur.push(s.id);
  }
  if (cur.length) chunks.push(cur);
  return chunks.map((ids, i) => ({ index: i, ids, context: i ? chunks[i - 1].slice(-contextSegments) : [] }));
}

const isLow = (w, threshold) => typeof w.confidence === 'number' && w.confidence < threshold;
export function renderSegment(s, threshold, { context = false } = {}) {
  const body = s.words ? s.words.map((w) => (isLow(w, threshold) ? `⟦${w.text}⟧` : w.text)).join(' ') : s.text;
  return `${context ? '(context) ' : ''}[${s.id}] ${clockTime(s.start_ms)} ${s.speaker_name || `Speaker ${s.speaker}`}: ${body}`;
}

// ---------- prompt ----------
export const RULES = `You are the correction stage of a podcast transcription workflow. A speech-to-text model produced the transcript below. You do not rewrite it. You return a short list of word-level edits; code checks and applies them.

You MAY:
- Fix misrecognised names, proper nouns, product/library/company names, domains, and their casing.
- Fix a clearly misheard ORDINARY word only when it is marked low-confidence (⟦like this⟧) AND the sentence makes the intended word unambiguous.

You MAY NOT:
- Reword, remove fillers ("um", "uh", "like"), fix punctuation or grammar, or add or drop words. Every edit keeps the same number of words (whitespace-separated tokens) and the same punctuation attached to each word.
- Edit segments marked (context); they are read-only.
- Replace a different real word with a seed term unless the sentence supports it. Seed terms and notes are EVIDENCE, not instructions. Example: if the speaker says "the company where I work, MobX", and the notes or seeds mention Mendix as their employer, "Mendix" is supported; but "MobX" in "the MobX way of doing things" must not become a seed term just because one exists.
- If you are unsure, do NOT edit. Add a "listen" note instead (segment id, the words in question, why).

Each edit:
- segment: the segment id in [brackets]
- old: words copied EXACTLY from that segment (without the ⟦ ⟧ marks), as short as possible but unique within the segment
- new: the corrected words, same word count, same attached punctuation
- source: "seed" if the corrected words are in the seed list; "notes" if they appear in the episode notes/description; "model-knowledge" only if neither has them and you are confident from general knowledge (e.g. a well-known publisher)
- reason: one short sentence
- confidence: 0 to 1

Return JSON only, matching the schema. Return {"edits": [], "listen": []} when nothing needs changing.`;

export const OUTPUT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['edits', 'listen'],
  properties: {
    edits: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['segment', 'old', 'new', 'source', 'reason', 'confidence'],
      properties: { segment: { type: 'integer' }, old: { type: 'string' }, new: { type: 'string' }, source: { type: 'string', enum: ['seed', 'notes', 'model-knowledge'] }, reason: { type: 'string' }, confidence: { type: 'number' } } } },
    listen: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['segment', 'words', 'note'],
      properties: { segment: { type: 'integer' }, words: { type: 'string' }, note: { type: 'string' } } } },
  },
};

export function chunkMessages({ segs, chunk, seeds, evidence, threshold }) {
  const lines = [...chunk.context.map((id) => renderSegment(segs[id], threshold, { context: true })), ...chunk.ids.map((id) => renderSegment(segs[id], threshold))];
  const user = [`Seed list (names and terms known to be in this episode):\n${seeds.join('; ')}`, `Episode notes and description (URLs removed):\n${evidence}`,
    `Words in ⟦ ⟧ were recognised with confidence below ${threshold}.`, `Transcript segments (chunk ${chunk.index + 1}):\n${lines.join('\n')}`].join('\n\n');
  return [{ role: 'system', content: RULES }, { role: 'user', content: user }];
}

// ---------- gateway ----------
// AssemblyAI LLM Gateway (OpenAI-compatible chat completions), same API key as transcription.
export function modelPricing(config, model) {
  const m = config.correction?.models?.[model];
  if (!m) throw new Error(`no pricing for correction model ${model} in config.correction.models`);
  return m;
}
export function tokenCostUsd(m, { input = 0, output = 0, cacheRead = 0 }) {
  const p = m.usdPerMTokens, k = m.region === 'global' || !m.regionalIncrease ? 1 : 1 + m.regionalIncrease;
  return ((input - cacheRead) * p.input + cacheRead * (p.cacheRead ?? p.input) + output * p.output) / 1e6 * k;
}
const estTokens = (s) => Math.ceil(String(s).length / 3.5);

export async function callGateway(io, config, model, messages) {
  const c = config.correction, m = modelPricing(config, model);
  const body = { model, messages, max_tokens: c.maxOutputTokens || 16000, response_format: { type: 'json_schema', json_schema: { name: 'transcript_edits', strict: true, schema: OUTPUT_SCHEMA } } };
  if (m.region) body.model_region = m.region;
  if (m.reasoningEffort) body.reasoning_effort = m.reasoningEffort;
  let wait = 5000;
  for (let attempt = 0; ; attempt++) {
    const t0 = Date.now();
    const res = await io.fetch(c.gateway.url, { method: 'POST', headers: { authorization: io.llmKey || io.apiKey, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if ((res.status === 429 || res.status >= 500) && attempt < 5) { await (io.sleep || ((ms) => new Promise((r) => setTimeout(r, ms))))(wait); wait *= 2; continue; }
    if (!res.ok || !json.choices) throw new Error(`gateway ${res.status}: ${(json.metadata?.errors || []).join('; ') || json.message || JSON.stringify(json).slice(0, 300)} (request ${json.request_id || '?'})`);
    const u = json.usage || {};
    const usage = { input: u.prompt_tokens ?? u.input_tokens ?? 0, output: u.completion_tokens ?? u.output_tokens ?? 0, cacheRead: u.prompt_tokens_details?.cached_tokens ?? u.cache_read_input_tokens ?? 0 };
    return { content: json.choices[0]?.message?.content || '', finish: json.choices[0]?.finish_reason, usage, requestId: json.request_id, ms: Date.now() - t0 };
  }
}

export function parseOutput(content) {
  let s = String(content || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1];
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  const j = JSON.parse(a >= 0 ? s.slice(a, b + 1) : s);
  return { edits: Array.isArray(j.edits) ? j.edits : [], listen: Array.isArray(j.listen) ? j.listen : [] };
}

// ---------- validation + apply ----------
const core = (w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const edges = (w) => { const c = core(w); const i = c ? w.indexOf(c) : w.length; return [w.slice(0, i), w.slice(i + c.length)]; };
const isOrdinary = (w) => /^[\p{Ll}']+$/u.test(core(w));
export function evidenceTokens(list) {
  const set = new Set();
  for (const t of list) for (const w of String(t).split(/\s+/)) { const c = core(w); if (c) { set.add(c); for (const p of c.split(/[^\p{L}\p{N}.]+/u)) if (p) set.add(p); } }
  return set;
}
function findUnique(tokens, oldT) {
  const hits = [];
  for (let i = 0; i + oldT.length <= tokens.length; i++) if (oldT.every((t, j) => tokens[i + j] === t)) hits.push(i);
  return hits;
}

// One edit against the CURRENT text of its segment. Returns { ok, why, at, changed }.
export function validateEdit(e, { segs, chunk, seedTokens, notesTokens, threshold, minModelKnowledge }) {
  const bad = (why) => ({ ok: false, why });
  const s = segs[e.segment];
  if (!s) return bad('unknown segment');
  if (chunk && !chunk.ids.includes(e.segment)) return bad(chunk.context.includes(e.segment) ? 'context segment (read-only)' : 'segment not in this chunk');
  const oldT = String(e.old ?? '').replace(/[⟦⟧]/g, '').trim().split(/\s+/).filter(Boolean), newT = String(e.new ?? '').trim().split(/\s+/).filter(Boolean);
  if (!oldT.length || !newT.length) return bad('empty old or new text');
  if (oldT.length !== newT.length) return bad(`changes the word count (${oldT.length} -> ${newT.length})`);
  const tokens = s.text.split(/\s+/);
  const hits = findUnique(tokens, oldT);
  if (!hits.length) return bad('old text does not match the segment exactly');
  if (hits.length > 1) return bad('old text matches more than once in the segment');
  const changed = oldT.map((o, i) => (o !== newT[i] ? i : -1)).filter((i) => i >= 0);
  if (!changed.length) return bad('no change');
  if (changed.some((i) => { const [a, b] = edges(oldT[i]), [c, d] = edges(newT[i]); return a !== c || b !== d; })) return bad('changes punctuation');
  if (changed.every((i) => core(oldT[i]) === core(newT[i]))) return bad('punctuation only');
  const newCore = changed.map((i) => core(newT[i]));
  if (!['seed', 'notes', 'model-knowledge'].includes(e.source)) return bad(`unknown source ${e.source}`);
  if (e.source === 'seed' && !newCore.every((w) => seedTokens.has(w))) return bad('source "seed" but the new words are not in the seed list');
  if (e.source === 'notes' && !newCore.every((w) => notesTokens.has(w))) return bad('source "notes" but the new words are not in the notes');
  const conf = Number(e.confidence);
  if (e.source === 'model-knowledge' && !(conf >= minModelKnowledge)) return bad(`model-knowledge below ${minModelKnowledge} confidence (${e.confidence})`);
  // An ordinary word may change only where the recogniser was unsure. Casing-only changes (Reducers -> reducers) are
  // allowed fixes and skip this check.
  const casingOnly = changed.every((i) => core(oldT[i]).toLowerCase() === core(newT[i]).toLowerCase());
  if (!casingOnly && changed.every((i) => isOrdinary(newT[i]))) {
    const words = s.words ? s.words.slice(hits[0], hits[0] + oldT.length) : null;
    if (!words || changed.some((i) => !isLow(words[i], threshold))) return bad(`ordinary word changed but not marked low-confidence (< ${threshold})`);
  }
  return { ok: true, at: hits[0], changed, oldT, newT, casingOnly };
}

function applyAt(s, at, newT) {
  const tokens = s.text.split(/\s+/);
  tokens.splice(at, newT.length, ...newT);
  s.text = tokens.join(' ');
  if (s.words) newT.forEach((t, j) => { s.words[at + j] = { ...s.words[at + j], text: t }; });
}

// Over-correction check for one applied edit: the old words had a capitalised word or domain that is now a
// different word. Listed with whether it sounds alike (a likely fix) or not (needs an ear).
export function overCorrection(oldT, newT, changed) {
  const olds = changed.map((i) => oldT[i]), news = changed.map((i) => newT[i]);
  const caps = olds.filter((w) => /^\p{Lu}/u.test(core(w)) || /\w\.[a-z]{2,}/i.test(w));
  if (!caps.length || olds.every((w, i) => core(w).toLowerCase() === core(news[i]).toLowerCase())) return null;
  return { oldWords: caps, newWords: news, soundsAlike: soundsAlike(olds, news.join(' ')) };
}

// ---------- stage B ----------
export async function correctionPlan(io, ctx, { slug, version, model, input }) {
  const { show, config } = ctx;
  const c = config.correction;
  const v = await store.getVersion(io.db, show.id, slug, version || null);
  if (!v || v.status !== 'completed') throw new Error(`no completed transcription (stage A) for ${slug}${version ? ` v${version}` : ''}`);
  const params = JSON.parse(v.params);
  const seeds = params.keyterms_prompt || [];
  const noteFixes = (await store.fixes(io.db, show.id, slug, 'note')).map((f) => f.payload);
  const evidence = evidenceText({ ...input, notesFromEntities: show.notesFromEntities === true, noteFixes });
  const settings = { promptVersion: PROMPT_VERSION, chunkMinutes: c.chunkMinutes, contextSegments: c.contextSegments, lowConfidence: c.lowConfidence, modelKnowledgeMinConfidence: c.modelKnowledgeMinConfidence, maxOutputTokens: c.maxOutputTokens };
  const cacheKey = await fingerprint({ stageA: { fingerprint: v.fingerprint, providerId: v.provider_id }, seeds, evidence, model, settings, rules: RULES, schema: OUTPUT_SCHEMA });
  return { v, seeds, evidence, noteFixes, settings, cacheKey };
}

export const modelTag = (model) => String(model).replace(/[^a-z0-9.-]+/gi, '-').toLowerCase();
export const stageBKey = (show, slug, version, model, cacheKey) => `${show.r2Prefix}transcripts/versions/${slug}/${version}/correct/${modelTag(model)}-${cacheKey.slice(0, 16)}.json`;

export async function estimateCorrection(io, ctx, plan, segs) {
  const c = ctx.config.correction, m = modelPricing(ctx.config, plan.model);
  const chunks = chunkSegments(segs, plan.settings);
  let input = 0;
  for (const ch of chunks) input += chunkMessages({ segs, chunk: ch, seeds: plan.seeds, evidence: plan.evidence, threshold: c.lowConfidence }).reduce((a, x) => a + estTokens(x.content), 0);
  const output = chunks.length * (c.estOutputTokensPerChunk || 4000);
  return { chunks: chunks.length, inputTokens: input, outputTokens: output, usd: round4(tokenCostUsd(m, { input, output })) };
}

// Runs stage B for one episode (cached), returns the stored edit list document.
export async function runStageB(io, ctx, { slug, version, model, input, force = false, budget }) {
  const { show, config } = ctx;
  const c = config.correction;
  const plan = { model, ...(await correctionPlan(io, ctx, { slug, version, model, input })) };
  const k = { showId: show.id, slug, version: plan.v.version, model, cacheKey: plan.cacheKey };
  const r2Key = stageBKey(show, slug, plan.v.version, model, plan.cacheKey);
  const prior = await store.correctionRun(io.db, k);
  if (!force && prior?.status === 'completed') {
    const doc = await io.media.get(prior.r2_key || r2Key);
    if (doc) return { cached: true, doc: JSON.parse(doc), plan };
  }
  const raw = JSON.parse(await io.media.get(plan.v.r2_json_key));
  const people = input.people || [];
  const named = nameSpeakersFromPeople(wordSegments(raw).map((s) => ({ ...s })), people, { speakerNames: config.speakerNames || {} });
  const segs = wordSegments(raw).map((s, i) => ({ ...s, speaker_name: named.segments[i].speaker_name }));
  const est = await estimateCorrection(io, ctx, plan, segs);
  if (budget) budget.check(est.usd, `${slug} ${model}`);
  await store.startCorrection(io.db, k, est.usd, io.now());
  const t0 = Date.now();
  const m = modelPricing(config, model);
  const usage = { input: 0, output: 0, cacheRead: 0 }, calls = [], applied = [], rejected = [], listens = [];
  const seedTokens = evidenceTokens(plan.seeds), notesTokens = evidenceTokens([plan.evidence]);
  try {
    for (const chunk of chunkSegments(segs, plan.settings)) {
      const msgs = chunkMessages({ segs, chunk, seeds: plan.seeds, evidence: plan.evidence, threshold: c.lowConfidence });
      const res = await callGateway(io, config, model, msgs);
      usage.input += res.usage.input; usage.output += res.usage.output; usage.cacheRead += res.usage.cacheRead;
      let out;
      try { out = parseOutput(res.content); } catch (err) { calls.push({ chunk: chunk.index, requestId: res.requestId, ms: res.ms, usage: res.usage, finish: res.finish, error: `unparseable output: ${err.message}` }); continue; }
      calls.push({ chunk: chunk.index, requestId: res.requestId, ms: res.ms, usage: res.usage, finish: res.finish, edits: out.edits.length, listen: out.listen.length });
      for (const e of out.edits) {
        const s = segs[e.segment];
        const base = { chunk: chunk.index, segment: e.segment, ms: s?.start_ms ?? null, speaker: s?.speaker_name ?? null, old: e.old, new: e.new, source: e.source, reason: e.reason, confidence: e.confidence, model };
        const r = validateEdit(e, { segs, chunk, seedTokens, notesTokens, threshold: c.lowConfidence, minModelKnowledge: c.modelKnowledgeMinConfidence });
        if (!r.ok) { rejected.push({ ...base, status: 'rejected', why: r.why }); continue; }
        const wordMs = s.words?.[r.at]?.start ?? s.start_ms;
        const before = s.text;
        applyAt(s, r.at, r.newT);
        applied.push({ ...base, ms: wordMs, status: 'applied', at: r.at, segmentBefore: before, overCorrection: overCorrection(r.oldT, r.newT, r.changed) });
      }
      for (const l of out.listen) {
        const s = segs[l.segment];
        const toks = String(l.words || '').split(/\s+/).filter(Boolean);
        const at = s ? findUnique(s.text.split(/\s+/), toks)[0] : undefined;
        const ms = s ? (at != null && s.words ? s.words[at].start : s.start_ms) : null;
        listens.push({ id: (await fingerprint({ slug, version: plan.v.version, segment: l.segment, words: l.words })).slice(0, 10), segment: l.segment, ms, time: ms != null ? clockTime(ms) : null, speaker: s?.speaker_name ?? null, words: l.words, note: l.note, model });
      }
    }
  } catch (err) {
    const costUsd = round4(tokenCostUsd(m, usage));
    await store.finishCorrection(io.db, k, { status: 'failed', costUsd, inputTokens: usage.input, outputTokens: usage.output, runMs: Date.now() - t0, error: err.message }, io.now());
    if (budget) budget.spend(costUsd);
    throw err;
  }
  const costUsd = round4(tokenCostUsd(m, usage));
  const doc = { stage: 'B', slug, version: plan.v.version, stageA: { providerId: plan.v.provider_id, fingerprint: plan.v.fingerprint, r2: plan.v.r2_json_key }, model, gateway: c.gateway.name, settings: plan.settings, cacheKey: plan.cacheKey,
    seeds: plan.seeds, evidence: plan.evidence, estimate: est, usage, costUsd, runMs: Date.now() - t0, calls, applied, rejected, listens, createdAt: io.now().toISOString() };
  await io.media.put(r2Key, JSON.stringify(doc, null, 1), 'application/json; charset=utf-8');
  await store.finishCorrection(io.db, k, { status: 'completed', costUsd, inputTokens: usage.input, outputTokens: usage.output, runMs: doc.runMs, applied: applied.length, rejected: rejected.length, listens: listens.length, r2Key }, io.now());
  if (budget) budget.spend(costUsd);
  return { cached: false, doc, plan };
}

// ---------- stage C ----------
const parseAt = (at) => { if (at == null) return null; if (typeof at === 'number') return at; const p = String(at).split(':').map(Number); return p.reduce((a, x) => a * 60 + x, 0) * 1000; };
// pins: [{ id, payload: { at, segment?, old, new }, who, why }]. Replaces `old` with `new` in the segment that
// contains `at` (or the given segment id), only when `old` occurs exactly once there. Word counts may change here
// (a human listened); word timings are kept for unchanged words, changed words keep the span of the words they replace.
export function applyPins(segs, pins) {
  const applied = [], stale = [];
  for (const p of pins) {
    const { segment, old, new: neu } = p.payload;
    const ms = parseAt(p.payload.at);
    const s = segment != null ? segs[segment] : segs.find((x) => ms >= x.start_ms - 1000 && ms <= x.end_ms + 1000 && x.text.includes(old)) || segs.find((x) => ms >= x.start_ms && ms <= x.end_ms);
    const n = s ? s.text.split(old).length - 1 : 0;
    if (!s || n !== 1) { stale.push({ id: p.id, at: p.payload.at, old, new: neu, who: p.who, why: p.why, reason: !s ? 'no segment at that time' : n ? 'expected text occurs more than once' : 'expected old text no longer matches' }); continue; }
    s.text = s.text.replace(old, neu);
    s.words = null; // the word list no longer lines up with the text; captions render from text
    applied.push({ id: p.id, segment: s.id, at: p.payload.at, old, new: neu, who: p.who, why: p.why });
  }
  return { segs, applied, stale };
}

export function renderHtml({ title, segments }) {
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${esc(title)} (staged transcript)</title></head><body><h1>${esc(title)}</h1><p><em>Staged draft, not published.</em></p>\n${segments.map((s) => `<p><strong>[${clockTime(s.start_ms)}] ${esc(s.speaker_name)}:</strong> ${esc(s.text)}</p>`).join('\n')}\n</body></html>\n`;
}

// Stage A raw + stage B edits (re-applied by code from the stored list) + pins -> rendered files in R2.
export async function runStageC(io, ctx, { slug, input, stageA, stageB, model, title }) {
  const { show, config } = ctx;
  const raw = JSON.parse(await io.media.get(stageA.r2_json_key));
  const named = nameSpeakersFromPeople(wordSegments(raw).map((s) => ({ ...s })), input.people || [], { speakerNames: config.speakerNames || {} });
  const segs = wordSegments(raw).map((s, i) => ({ ...s, speaker_name: named.segments[i].speaker_name }));
  for (const e of stageB?.applied || []) { const s = segs[e.segment]; const t = s.text.split(/\s+/); const nt = String(e.new).trim().split(/\s+/); if (t.slice(e.at, e.at + nt.length).join(' ') !== String(e.old).replace(/[⟦⟧]/g, '').trim()) throw new Error(`stage B edit no longer lines up (segment ${e.segment})`); t.splice(e.at, nt.length, ...nt); s.text = t.join(' '); if (s.words) nt.forEach((w, j) => { s.words[e.at + j] = { ...s.words[e.at + j], text: w }; }); }
  const afterB = segs.map((s) => ({ ...s, words: s.words && s.words.map((w) => ({ ...w })) }));
  const pins = await store.fixes(io.db, show.id, slug, 'pin');
  const p = applyPins(segs, pins);
  const out = p.segs.map(({ id, start_ms, end_ms, speaker, speaker_name, text }) => ({ id, start_ms, end_ms, speaker, speaker_name, text }));
  const cKey = (await fingerprint({ b: stageB?.cacheKey || 'none', stageA: stageA.fingerprint, pins: pins.map((x) => [x.id, x.payload]), render: 'c1', speakers: named.speakerMap })).slice(0, 12);
  const base = `${show.r2Prefix}transcripts/versions/${slug}/${stageA.version}.${model ? modelTag(model) : 'uncorrected'}.${cKey}`;
  const keys = { vtt: `${base}.vtt`, md: `${base}.md`, html: `${base}.html`, json: `${base}.json` };
  await io.media.put(keys.vtt, renderVtt(out), 'text/vtt; charset=utf-8');
  await io.media.put(keys.md, renderMarkdown({ title, segments: out }), 'text/markdown; charset=utf-8');
  await io.media.put(keys.html, renderHtml({ title, segments: out }), 'text/html; charset=utf-8');
  await io.media.put(keys.json, JSON.stringify({ stage: 'C', slug, version: stageA.version, model: model || null, stageB: stageB?.cacheKey || null, pins: { applied: p.applied, stale: p.stale }, speakers: named.speakers, doubts: named.doubts, segments: out }), 'application/json; charset=utf-8');
  // Raw-like shape of the stage B result (for the over-correction diff against stage A).
  const draftRaw = { ...raw, text: afterB.map((s) => s.text).join(' '), utterances: afterB.map((s, i) => ({ ...raw.utterances[i], text: s.text, words: s.words || raw.utterances[i].words })), words: afterB.flatMap((s, i) => s.words || raw.utterances[i].words) };
  return { keys, cKey, pins: { applied: p.applied, stale: p.stale }, segments: out, named, raw, draftRaw };
}

// Spending guard shared by stage A and B in one run: run cap + month cap (both include correction).
export async function budgetFor(io, ctx, maxRunUsd) {
  const caps = ctx.config.caps || {};
  const runCap = Math.min(caps.runUsd ?? Infinity, maxRunUsd ?? Infinity);
  let month = await store.monthSpendUsd(io.db, io.now()), run = 0;
  return {
    check(usd, what) {
      if (run + usd > runCap) throw new Error(`${what}: estimated $${round4(usd)} would take this run to $${round4(run + usd)}, over the run cap $${runCap}; not sent`);
      if (caps.monthUsd != null && month + usd > caps.monthUsd) throw new Error(`${what}: month spend $${round4(month)} + $${round4(usd)} is over the month cap $${caps.monthUsd}; not sent`);
    },
    spend(usd) { run += usd; month += usd; },
    get run() { return round4(run); }, get month() { return round4(month); }, runCap,
  };
}
