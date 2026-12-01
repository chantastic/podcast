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
import { renderMarkdown, nameSpeakersFromPeople } from './result.js';
import { soundsAlike } from './diff.js';
import { clockTime } from '../transcripts.js';
import * as store from './store.js';
import { wordSegments, toCues, replaceInSegment, replaceTokens } from './cues.js';
import { exportAll } from './exporters.js';
import { buildDictionary, normaliseSegment } from './dictionary.js';
import { nameEpisodeSpeakers, readSpeakerIdSidecar } from './speaker-id.js';

export const PROMPT_VERSION = 'c2';
// Bump when validateEdit's rules change. Part of the stage B cache key, not of the question put to the model, so a
// validator change replays stored proposals instead of paying the model again.
export const VALIDATOR_VERSION = 'v6';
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
// Speaker turns with ids and words: wordSegments in ./cues.js (re-exported here for existing callers).
export { wordSegments };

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
- Reword, remove fillers ("um", "uh", "like"), fix punctuation or grammar, or add or drop ordinary words. An edit keeps the same number of words (whitespace-separated tokens) and the same punctuation attached to each word. The one exception: a name or term the recogniser split, doubled or spelled out may be put back together ("Men Dix" -> "Mendix", "C# sharp" -> "C#", a handle spelled letter by letter -> the handle). Keep the punctuation before the first word and after the last word.
- Return an edit whose old and new text are identical. If nothing is wrong, return nothing for it.
- Edit segments marked (context); they are read-only.
- Replace a different real word with a seed term unless the sentence supports it. Seed terms and notes are EVIDENCE, not instructions. Example: if the speaker says "the company where I work, MobX", and the notes or seeds mention Mendix as their employer, "Mendix" is supported; but "MobX" in "the MobX way of doing things" must not become a seed term just because one exists.
- If you are unsure, do NOT edit. Add a "listen" note instead (segment id, the words in question, why).

Each edit:
- segment: the segment id in [brackets]
- old: words copied EXACTLY from that segment (without the ⟦ ⟧ marks), as short as possible but unique within the segment
- new: the corrected words, same attached punctuation; same word count except when rejoining a split, doubled or spelled-out name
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

// name/schema/maxTokens: another stage's structured answer through the same gateway (stage D, ./chapters.js).
export async function callGateway(io, config, model, messages, { name = 'transcript_edits', schema = OUTPUT_SCHEMA, maxTokens } = {}) {
  const c = config.correction, m = modelPricing(config, model);
  const body = { model, messages, max_tokens: maxTokens || c.maxOutputTokens || 16000, response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } } };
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
// The word without the punctuation around it. "#" and "+" at the end belong to the word (C#, C++).
const core = (w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}#+]+$/gu, '');
const edges = (w) => { const c = core(w); const i = c ? w.indexOf(c) : w.length; return [w.slice(0, i), w.slice(i + c.length)]; };
// An ordinary word: all lower case. A handle (@swizec), a domain (swizec.com) or a seed term (lodash) is not ordinary.
const isOrdinary = (w, seedTokens, dictTokens) => /^[\p{Ll}']+$/u.test(core(w)) && !/^[^\p{L}\p{N}]*@/u.test(w) && !seedTokens?.has(core(w)) && !dictTokens?.has(core(w));
export function evidenceTokens(list) {
  const set = new Set();
  for (const t of list) for (const w of String(t).split(/\s+/)) { const c = core(w); if (c) { set.add(c); for (const p of c.split(/[^\p{L}\p{N}.]+/u)) if (p) set.add(p); } }
  return set;
}
// A possessive counts as its name: "Weststrate's" is backed by the seed "Weststrate".
const backedBy = (set, w) => set.has(w) || set.has(w.replace(/['’]s$/u, ''));
function findUnique(tokens, oldT) {
  const hits = [];
  for (let i = 0; i + oldT.length <= tokens.length; i++) if (oldT.every((t, j) => tokens[i + j] === t)) hits.push(i);
  return hits;
}
// Same, ignoring the punctuation around each word: the model often copies "swizzets.com" where the transcript has
// "swizzets.com,". The transcript's own punctuation is kept when the edit is applied.
function findByCore(tokens, oldT) {
  const hits = [], same = (a, b) => (core(a) || core(b) ? core(a) === core(b) : a === b);
  for (let i = 0; i + oldT.length <= tokens.length; i++) if (oldT.every((t, j) => same(tokens[i + j], t))) hits.push(i);
  return hits;
}

export const COUNT_CHANGE = { maxOld: 12, maxNew: 6, maxGrowth: 2 };

// One edit against the CURRENT text of its segment. Returns { ok, why } or { ok, at, replaced, tokens, changed }:
// `replaced` are the transcript's tokens the edit covers, `tokens` what they become (transcript punctuation kept).
export function validateEdit(e, { segs, chunk, seedTokens, notesTokens, dictTokens = null, dictCanon = null, people = [], episodePeople = [], threshold, minModelKnowledge, soundsAlikeMin = null, dictionaryMin = null }) {
  const bad = (why, extra = {}) => ({ ok: false, why, ...extra });
  const s = segs[e.segment];
  if (!s) return bad('unknown segment');
  if (chunk && !chunk.ids.includes(e.segment)) return bad(chunk.context.includes(e.segment) ? 'context segment (read-only)' : 'segment not in this chunk');
  const oldT = String(e.old ?? '').replace(/[⟦⟧]/g, '').trim().split(/\s+/).filter(Boolean);
  // A proposed word that is a dictionary term in another casing is written the dictionary's way ("Glamor" -> "glamor").
  const newT = String(e.new ?? '').replace(/[⟦⟧]/g, '').trim().split(/\s+/).filter(Boolean).map((w) => {
    const c = core(w), poss = /['’]s$/u.exec(c)?.[0] || '', stem = poss ? c.slice(0, -poss.length) : c, to = dictCanon?.get(stem.toLowerCase());
    return to && to !== stem ? w.replace(stem, to) : w;
  });
  if (!oldT.length || !newT.length) return bad('empty old or new text');
  // Checked first, so a model that proposes "and" -> "and" is counted as a no-op, not as a failed match.
  if (oldT.join(' ') === newT.join(' ')) return bad('no change', { noop: true });
  const tokens = s.text.split(/\s+/);
  let hits = findUnique(tokens, oldT);
  if (!hits.length) hits = findByCore(tokens, oldT);
  if (!hits.length) return bad('old text does not match the segment exactly');
  if (hits.length > 1) return bad('old text matches more than once in the segment');
  const at = hits[0], replaced = tokens.slice(at, at + oldT.length);
  // A person the show has credited, on any episode: all the new words must come from ONE person's name.
  const onePerson = (ws) => ws.length > 0 && people.some((p) => ws.every((w) => backedBy(p, w)));
  const words = s.words && s.words.length === tokens.length ? s.words.slice(at, at + oldT.length) : null;
  if (!['seed', 'notes', 'model-knowledge'].includes(e.source)) return bad(`unknown source ${e.source}`);
  const out = [], changed = [];
  let newCore, casingOnly = false;
  if (oldT.length === newT.length) {
    for (let j = 0; j < oldT.length; j++) {
      const [op, os] = edges(oldT[j]), [np, ns] = edges(newT[j]), [sp, ss] = edges(replaced[j]);
      const sameCore = core(oldT[j]) === core(newT[j]);
      if (sameCore && op === np && os === ns) { out.push(replaced[j]); continue; }
      // "M. Westrata's" -> "Michel Weststrate's": an initial written out loses its full stop.
      const initial = /^\p{L}\.$/u.test(oldT[j]) && !sameCore && op === np && ns === os.slice(1);
      if ((op !== np || os !== ns) && !initial) return bad('changes punctuation');
      out.push(sp + core(newT[j]) + (initial ? ss.replace(/^\./, '') : ss)); changed.push(j);
    }
    if (!changed.length) return bad('no change', { noop: true });
    newCore = changed.map((i) => core(newT[i]));
    casingOnly = changed.every((i) => core(oldT[i]).toLowerCase() === core(newT[i]).toLowerCase());
  } else {
    const count = `changes the word count (${oldT.length} -> ${newT.length})`;
    if (oldT.length > COUNT_CHANGE.maxOld || newT.length > COUNT_CHANGE.maxNew || newT.length - oldT.length > COUNT_CHANGE.maxGrowth) return bad(count);
    const last = newT.length - 1;
    if (edges(oldT[0])[0] !== edges(newT[0])[0] || edges(oldT[oldT.length - 1])[1] !== edges(newT[last])[1]) return bad('changes punctuation');
    out.push(...newT);
    out[0] = edges(replaced[0])[0] + out[0].slice(edges(out[0])[0].length);
    out[last] = out[last].slice(0, out[last].length - edges(out[last])[1].length) + edges(replaced[replaced.length - 1])[1];
    const oldSet = new Set(oldT.map((t) => core(t).toLowerCase())), newSet = new Set(newT.map((t) => core(t).toLowerCase()));
    const fresh = newT.filter((t) => !oldSet.has(core(t).toLowerCase()));
    const gone = oldT.map((t, j) => (newSet.has(core(t).toLowerCase()) ? -1 : j)).filter((j) => j >= 0);
    newCore = fresh.map(core);
    // Allowed two ways: the new words are a name or term from the seeds or notes, or every word that goes was one
    // the recogniser was unsure of. "on to" -> "onto" is neither.
    const evidence = e.source === 'seed' ? seedTokens : e.source === 'notes' ? notesTokens : null;
    // A join puts back together what the recogniser split ("React XP" -> "ReactXP", "Think Mill" -> "Thinkmill"): the
    // letters are the same, only the spaces go. That is a spacing fix, not a rewording, and needs no evidence.
    const letters = (ws) => ws.map((w) => core(w).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).join('');
    // "on to" -> "onto" is also a join, of ordinary words; that stays refused.
    const joined = newT.length < oldT.length && letters(oldT) === letters(newT) && newT.some((t) => !isOrdinary(t, seedTokens, dictTokens) || /\d/.test(t));
    const backed = joined || (fresh.length > 0 && fresh.some((t) => !isOrdinary(t, seedTokens, dictTokens)) && ((!!evidence && newCore.every((w) => backedBy(evidence, w))) || onePerson(newCore) || newCore.every((w) => !!dictTokens && backedBy(dictTokens, w))));
    const unsure = !!words && gone.length > 0 && gone.every((j) => isLow(words[j], threshold));
    if (!backed && !unsure) return bad(`${count} without seed or notes evidence or low-confidence words`);
  }
  const inDict = (w) => !!dictTokens && backedBy(dictTokens, w);
  if (e.source === 'seed' && !newCore.every((w) => backedBy(seedTokens, w) || inDict(w)) && !onePerson(newCore)) return bad('source "seed" but the new words are not in the seed list');
  if (e.source === 'notes' && !newCore.every((w) => backedBy(notesTokens, w) || inDict(w)) && !onePerson(newCore)) return bad('source "notes" but the new words are not in the notes');
  const conf = Number(e.confidence);
  // Below the floor a model-knowledge edit gets through only by one of two lanes, both decided by code, not by the
  // model's label: the new words are dictionary terms, or (higher bar) the new words simply sound like the old ones.
  // Evidence is what the code finds, whatever source the model wrote: the new words are in the seeds or notes
  // (lane "evidence") or in the dictionary (lane "dictionary"). With evidence the bar is dictionaryMin, without it
  // soundsAlikeMin (lane "sounds-alike"). A seed or notes edit under the floor is held to the same sound test: the
  // trial applied "JAMstack" -> "JAMStack" at 0.5 on the strength of a mis-cased seed.
  let lane = null;
  const lanesOn = soundsAlikeMin != null || dictionaryMin != null;
  if (!(conf >= minModelKnowledge) && (e.source === 'model-knowledge' || lanesOn)) {
    const olds = oldT.length === newT.length ? changed.map((i) => replaced[i]) : replaced, news = oldT.length === newT.length ? changed.map((i) => out[i]) : out;
    const alike = soundsAlike(olds, news.join(' '));
    const named = newCore.length > 0 && newCore.some((w) => !isOrdinary(w, seedTokens, dictTokens));
    const evidenced = named && (newCore.every((w) => backedBy(seedTokens, w) || backedBy(notesTokens, w)) || onePerson(newCore));
    // Someone credited on THIS episode, misheard beyond recognition ("Well, Hayes, thank you" for Ives): the sound test
    // would refuse it, so their name passes without it, at the higher bar.
    const here = newCore.length > 0 && episodePeople.some((p) => newCore.every((w) => backedBy(p, w)));
    if (here && soundsAlikeMin != null && conf >= soundsAlikeMin) lane = 'evidence';
    else if (alike && dictionaryMin != null && conf >= dictionaryMin && evidenced) lane = 'evidence';
    else if (alike && dictionaryMin != null && conf >= dictionaryMin && newCore.length && newCore.every(inDict)) lane = 'dictionary';
    else if (alike && soundsAlikeMin != null && conf >= soundsAlikeMin) lane = 'sounds-alike';
    else return bad(e.source === 'model-knowledge' ? `model-knowledge below ${minModelKnowledge} confidence (${e.confidence})` : `${e.source} edit below ${minModelKnowledge} confidence (${e.confidence}) that ${alike ? 'is under the evidence bar' : 'does not sound like the original'}`);
    if (e.source !== 'model-knowledge' && lane === 'evidence') lane = null; // a seed or notes edit that passed is just that
  }
  // An ordinary word may change only where the recogniser was unsure. Casing-only changes (Reducers -> reducers) are
  // allowed fixes and skip this check.
  if (oldT.length === newT.length && !casingOnly && changed.every((i) => isOrdinary(newT[i], seedTokens, dictTokens))) {
    if (!words || changed.some((i) => !isLow(words[i], threshold))) return bad(`ordinary word changed but not marked low-confidence (< ${threshold})`);
  }
  return { ok: true, at, replaced, tokens: out, changed, oldT, newT, casingOnly, lane };
}

function applyAt(s, at, count, tokens) { replaceTokens(s, at, count, tokens); }

// Over-correction check for one applied edit: the old words had a capitalised word or domain that is now a
// different word. Listed with whether it sounds alike (a likely fix) or not (needs an ear).
export function overCorrection(oldT, newT, changed) {
  const aligned = oldT.length === newT.length;
  const olds = aligned ? changed.map((i) => oldT[i]) : oldT, news = aligned ? changed.map((i) => newT[i]) : newT;
  const caps = olds.filter((w) => /^\p{Lu}/u.test(core(w)) || /\w\.[a-z]{2,}/i.test(w));
  const same = aligned ? olds.every((w, i) => core(w).toLowerCase() === core(news[i]).toLowerCase()) : olds.map((w) => core(w).toLowerCase()).join('') === news.map((w) => core(w).toLowerCase()).join('');
  if (!caps.length || same) return null;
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
  // proposalKey: everything the model is asked. Same key, same question, so its stored answer is reused.
  // cacheKey: the question plus how code judges the answer (validator version, lanes, dictionary).
  const proposalKey = await fingerprint({ stageA: { fingerprint: v.fingerprint, providerId: v.provider_id }, seeds, evidence, model, settings, rules: RULES, schema: OUTPUT_SCHEMA });
  const dictionary = buildDictionary(config.dictionary || []);
  const people = await store.showPeople(io.db, show.id);
  const validation = { validator: VALIDATOR_VERSION, people, soundsAlikeMin: c.soundsAlikeMinConfidence ?? null, dictionaryMin: c.dictionaryMinConfidence ?? null, dictionary: dictionary.key };
  const cacheKey = await fingerprint({ proposalKey, validation });
  return { v, seeds, evidence, noteFixes, settings, proposalKey, cacheKey, dictionary, people, validation };
}

export const modelTag = (model) => String(model).replace(/[^a-z0-9.-]+/gi, '-').toLowerCase();
export const stageBKey = (show, slug, version, model, cacheKey) => `${show.r2Prefix}transcripts/versions/${slug}/${version}/correct/${modelTag(model)}-${cacheKey.slice(0, 16)}.json`;
// What the model answered, before any validation: [{ chunk, edits, listen }] plus usage and cost. Written once per question.
export const proposalsKey = (show, slug, version, model, proposalKey) => `${show.r2Prefix}transcripts/versions/${slug}/${version}/correct/${modelTag(model)}-${proposalKey.slice(0, 16)}.proposals.json`;

// Stored answer for this question, if there is one. Records written before proposals were kept apart (their cache key
// was the proposal key) are read back from their applied + rejected lists.
async function storedProposals(io, show, slug, plan, model, chunks) {
  const own = await io.media.get(proposalsKey(show, slug, plan.v.version, model, plan.proposalKey));
  if (own) return { ...JSON.parse(own), from: 'proposals' };
  const old = await io.media.get(stageBKey(show, slug, plan.v.version, model, plan.proposalKey));
  if (!old) return null;
  const d = JSON.parse(old);
  if (d.stage !== 'B' || d.replay) return null;
  const chunkOf = (segment) => chunks.find((ch) => ch.ids.includes(segment))?.index ?? 0;
  const edits = [...d.applied, ...d.rejected].map((e, i) => ({ e, i })).sort((a, b) => (a.e.chunk - b.e.chunk) || (a.e.segment - b.e.segment) || (a.i - b.i)).map(({ e }) => e);
  return { from: 'record', usage: d.usage, costUsd: d.costUsd, createdAt: d.createdAt, calls: d.calls,
    chunks: chunks.map((ch) => ({ chunk: ch.index, edits: edits.filter((e) => e.chunk === ch.index).map(({ segment, old: o, new: n, source, reason, confidence }) => ({ segment, old: o, new: n, source, reason, confidence })),
      listen: d.listens.filter((l) => chunkOf(l.segment) === ch.index).map(({ segment, words, note }) => ({ segment, words, note })) })) };
}

export async function estimateCorrection(io, ctx, plan, segs) {
  const c = ctx.config.correction, m = modelPricing(ctx.config, plan.model);
  const chunks = chunkSegments(segs, plan.settings);
  let input = 0;
  for (const ch of chunks) input += chunkMessages({ segs, chunk: ch, seeds: plan.seeds, evidence: plan.evidence, threshold: c.lowConfidence }).reduce((a, x) => a + estTokens(x.content), 0);
  // Output: what this model actually wrote per input token on completed runs (with half again as margin), once there
  // are three to go on; until then the configured guess per chunk. The guess put Opus at about three times its real cost.
  const seen = await store.correctionUsage(io.db, ctx.show.id, plan.model);
  const observed = seen.n >= 3;
  const output = observed ? Math.ceil(input * (seen.output / seen.input) * 1.5) : chunks.length * (c.estOutputTokensPerChunk || 4000);
  return { chunks: chunks.length, inputTokens: input, outputTokens: output, usd: round4(tokenCostUsd(m, { input, output })), basis: observed ? `observed (${seen.n} runs)` : 'configured' };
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
  const named = nameEpisodeSpeakers(raw, wordSegments(raw), people, { speakerNames: config.speakerNames || {}, openingRead: config.openingRead || 'host' }, await readSpeakerIdSidecar(io, show, slug, plan.v.version));
  const segs = wordSegments(raw).map((s, i) => ({ ...s, speaker: named.segments[i].speaker, speaker_name: named.segments[i].speaker_name }));
  const est = await estimateCorrection(io, ctx, plan, segs);
  const chunks = chunkSegments(segs, plan.settings);
  const m = modelPricing(config, model);
  const t0 = Date.now();
  // 1. The model's answer: stored (free) or asked now (paid, then stored).
  let answer = force ? null : await storedProposals(io, show, slug, plan, model, chunks);
  const replay = answer ? { proposalKey: plan.proposalKey, from: answer.from, originalCostUsd: answer.costUsd ?? null, originalCreatedAt: answer.createdAt ?? null } : null;
  let usage = { input: 0, output: 0, cacheRead: 0 }, calls = [], costUsd = 0;
  if (!answer) {
    if (budget) budget.check(est.usd, `${slug} ${model}`);
    await store.startCorrection(io.db, k, est.usd, io.now());
    const out = [];
    try {
      for (const chunk of chunks) {
        const msgs = chunkMessages({ segs, chunk, seeds: plan.seeds, evidence: plan.evidence, threshold: c.lowConfidence });
        const res = await callGateway(io, config, model, msgs);
        usage.input += res.usage.input; usage.output += res.usage.output; usage.cacheRead += res.usage.cacheRead;
        let parsed;
        try { parsed = parseOutput(res.content); } catch (err) { calls.push({ chunk: chunk.index, requestId: res.requestId, ms: res.ms, usage: res.usage, finish: res.finish, error: `unparseable output: ${err.message}` }); continue; }
        calls.push({ chunk: chunk.index, requestId: res.requestId, ms: res.ms, usage: res.usage, finish: res.finish, edits: parsed.edits.length, listen: parsed.listen.length });
        out.push({ chunk: chunk.index, edits: parsed.edits, listen: parsed.listen });
      }
    } catch (err) {
      costUsd = round4(tokenCostUsd(m, usage));
      await store.finishCorrection(io.db, k, { status: 'failed', costUsd, inputTokens: usage.input, outputTokens: usage.output, runMs: Date.now() - t0, error: err.message }, io.now());
      if (budget) budget.spend(costUsd);
      throw err;
    }
    costUsd = round4(tokenCostUsd(m, usage));
    answer = { chunks: out, usage, costUsd, calls, createdAt: io.now().toISOString() };
    await io.media.put(proposalsKey(show, slug, plan.v.version, model, plan.proposalKey), JSON.stringify({ proposalKey: plan.proposalKey, slug, version: plan.v.version, model, ...answer }, null, 1), 'application/json; charset=utf-8');
    if (budget) budget.spend(costUsd);
  } else {
    await store.startCorrection(io.db, k, 0, io.now());
    calls = answer.calls || [];
  }
  // 2. Code judges the answer. Runs the same whether the answer is new or stored.
  const applied = [], rejected = [], listens = [];
  const seedTokens = evidenceTokens(plan.seeds), notesTokens = evidenceTokens([plan.evidence]);
  const rules = { seedTokens, notesTokens, dictTokens: plan.dictionary.tokens, dictCanon: plan.dictionary.canon, people: plan.people.map((n) => evidenceTokens([n])), episodePeople: people.flatMap((p) => [p.name, ...(p.aliases || []).filter((a) => !a.kind || a.kind === 'spoken').map((a) => a.alias)]).filter(Boolean).map((n) => evidenceTokens([n])), threshold: c.lowConfidence, minModelKnowledge: c.modelKnowledgeMinConfidence, soundsAlikeMin: plan.validation.soundsAlikeMin, dictionaryMin: plan.validation.dictionaryMin };
  for (const part of answer.chunks) {
    const chunk = chunks.find((ch) => ch.index === part.chunk);
    if (!chunk) continue;
    for (const e of part.edits) {
      const s = segs[e.segment];
      const base = { chunk: chunk.index, segment: e.segment, ms: s?.start_ms ?? null, speaker: s?.speaker_name ?? null, old: e.old, new: e.new, source: e.source, reason: e.reason, confidence: e.confidence, model };
      const r = validateEdit(e, { segs, chunk, ...rules });
      if (!r.ok) { rejected.push({ ...base, status: 'rejected', why: r.why, ...(r.noop ? { noop: true } : {}) }); continue; }
      const wordMs = s.words?.[r.at]?.start ?? s.start_ms;
      const before = s.text;
      applyAt(s, r.at, r.replaced.length, r.tokens);
      applied.push({ ...base, ms: wordMs, status: 'applied', at: r.at, replaced: r.replaced, tokens: r.tokens, ...(r.lane ? { lane: r.lane } : {}), segmentBefore: before, overCorrection: overCorrection(r.replaced, r.tokens, r.changed) });
    }
    for (const l of part.listen) {
      const s = segs[l.segment];
      const toks = String(l.words || '').split(/\s+/).filter(Boolean);
      const at = s ? findUnique(s.text.split(/\s+/), toks)[0] : undefined;
      const ms = s ? (at != null && s.words ? s.words[at].start : s.start_ms) : null;
      listens.push({ id: (await fingerprint({ slug, version: plan.v.version, segment: l.segment, words: l.words })).slice(0, 10), segment: l.segment, ms, time: ms != null ? clockTime(ms) : null, speaker: s?.speaker_name ?? null, words: l.words, note: l.note, model });
    }
  }
  const doc = { stage: 'B', slug, version: plan.v.version, stageA: { providerId: plan.v.provider_id, fingerprint: plan.v.fingerprint, r2: plan.v.r2_json_key }, model, gateway: c.gateway.name, settings: plan.settings, cacheKey: plan.cacheKey,
    seeds: plan.seeds, evidence: plan.evidence, estimate: est, usage, costUsd, runMs: Date.now() - t0, calls, applied, rejected, listens, createdAt: io.now().toISOString(),
    validation: { validator: plan.validation.validator, soundsAlikeMin: plan.validation.soundsAlikeMin, dictionaryMin: plan.validation.dictionaryMin, dictionaryTerms: plan.dictionary.terms.length, showPeople: plan.people.length }, ...(replay ? { replay } : {}) };
  await io.media.put(r2Key, JSON.stringify(doc, null, 1), 'application/json; charset=utf-8');
  await store.finishCorrection(io.db, k, { status: 'completed', costUsd, inputTokens: usage.input, outputTokens: usage.output, runMs: doc.runMs, applied: applied.length, rejected: rejected.length, listens: listens.length, r2Key }, io.now());
  return { cached: false, replayed: !!replay, doc, plan };
}

// ---------- stage C ----------
const parseAt = (at) => { if (at == null) return null; if (typeof at === 'number') return at; const p = String(at).split(':').map(Number); return p.reduce((a, x) => a * 60 + x, 0) * 1000; };
// pins: [{ id, payload: { at, segment?, old, new }, who, why }]. Replaces `old` with `new` in the segment that
// contains `at` (or the given segment id), only when `old` occurs exactly once there. Word counts may change here
// (a human listened). The word list stays lined up with the text (replaceInSegment), so captions keep real word times:
// unchanged words keep theirs, changed words share the span of the words they replace.
export function applyPins(segs, pins) {
  const applied = [], stale = [];
  for (const p of pins) {
    const { segment, old, new: neu } = p.payload;
    const ms = parseAt(p.payload.at);
    const s = segment != null ? segs[segment] : segs.find((x) => ms >= x.start_ms - 1000 && ms <= x.end_ms + 1000 && x.text.includes(old)) || segs.find((x) => ms >= x.start_ms && ms <= x.end_ms);
    const n = s ? s.text.split(old).length - 1 : 0;
    if (!s || n !== 1) { stale.push({ id: p.id, at: p.payload.at, old, new: neu, who: p.who, why: p.why, reason: !s ? 'no segment at that time' : n ? 'expected text occurs more than once' : 'expected old text no longer matches' }); continue; }
    replaceInSegment(s, old, neu);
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
  const named = nameEpisodeSpeakers(raw, wordSegments(raw), input.people || [], { speakerNames: config.speakerNames || {}, openingRead: config.openingRead || 'host' }, await readSpeakerIdSidecar(io, show, slug, stageA.version));
  const segs = wordSegments(raw).map((s, i) => ({ ...s, speaker: named.segments[i].speaker, speaker_name: named.segments[i].speaker_name }));
  for (const e of stageB?.applied || []) {
    const s = segs[e.segment], t = s.text.split(/\s+/);
    // Records written before `replaced`/`tokens` existed swapped the same number of words, text for text.
    const replaced = e.replaced || String(e.old).replace(/[⟦⟧]/g, '').trim().split(/\s+/), tokens = e.tokens || String(e.new).trim().split(/\s+/);
    if (t.slice(e.at, e.at + replaced.length).join(' ') !== replaced.join(' ')) throw new Error(`stage B edit no longer lines up (segment ${e.segment})`);
    replaceTokens(s, e.at, replaced.length, tokens);
  }
  // Dictionary spellings, by code: after the model's edits, before pins (a pin has the last word).
  const dictionary = buildDictionary(config.dictionary || [], { names: JSON.parse(stageA.params || '{}').keyterms_prompt || [] });
  const normalised = segs.flatMap((s) => normaliseSegment(s, dictionary, replaceTokens));
  const afterB = segs.map((s) => ({ ...s, words: s.words && s.words.map((w) => ({ ...w })) }));
  const pins = await store.fixes(io.db, show.id, slug, 'pin');
  const p = applyPins(segs, pins);
  // One source, two shapes: `out` is speaker turns (page, markdown, html); `cues` is sentence-level captions (vtt).
  const out = p.segs.map(({ id, start_ms, end_ms, speaker, speaker_name, text }) => ({ id, start_ms, end_ms, speaker, speaker_name, text }));
  const cues = toCues(p.segs, config.cues);
  const cKey = (await fingerprint({ b: stageB?.cacheKey || 'none', stageA: stageA.fingerprint, pins: pins.map((x) => [x.id, x.payload]), render: 'c4', cues: config.cues || null, speakers: named.speakerMap, dictionary: dictionary.key })).slice(0, 12);
  const base = `${show.r2Prefix}transcripts/versions/${slug}/${stageA.version}.${model ? modelTag(model) : 'uncorrected'}.${cKey}`;
  const keys = { md: `${base}.md`, html: `${base}.html`, json: `${base}.json` };
  // Caption files for other apps (vtt, srt, Podcasting 2.0 json): the same cues, one exporter each.
  for (const x of exportAll(cues)) { keys[x.name] = `${base}.${x.ext}`; await io.media.put(keys[x.name], x.body, x.type); }
  await io.media.put(keys.md, renderMarkdown({ title, segments: out }), 'text/markdown; charset=utf-8');
  await io.media.put(keys.html, renderHtml({ title, segments: out }), 'text/html; charset=utf-8');
  await io.media.put(keys.json, JSON.stringify({ stage: 'C', slug, version: stageA.version, model: model || null, stageB: stageB?.cacheKey || null, pins: { applied: p.applied, stale: p.stale }, speakers: named.speakers, doubts: named.doubts, normalised, segments: out, cues }), 'application/json; charset=utf-8');
  // Raw-like shape of the stage B result (for the over-correction diff against stage A).
  const draftRaw = { ...raw, text: afterB.map((s) => s.text).join(' '), utterances: afterB.map((s, i) => ({ ...raw.utterances[i], text: s.text, words: s.words || raw.utterances[i].words })), words: afterB.flatMap((s, i) => s.words || raw.utterances[i].words) };
  return { keys, cKey, pins: { applied: p.applied, stale: p.stale }, normalised, segments: out, cues, named, raw, draftRaw };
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
