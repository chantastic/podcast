// Caption cues. The episode page shows speaker turns (one paragraph per turn); caption files (VTT/SRT) need short
// cues that follow speech. Both come from the same corrected word list: a turn is the words between speaker changes,
// a cue is a sentence (or part of a long one) inside a turn. A cue never crosses a speaker change.
//
// Rules, in order:
//  1. Break at the end of a sentence.
//  2. A sentence longer than maxChars or maxMs is split near its middle, at a clause mark (, ; : dash) when one is
//     close enough, and again until every part fits.
//  3. A cue shorter than minMs joins its neighbour in the same turn when the joined cue still fits.
export const CUE_DEFAULTS = { maxChars: 84, maxMs: 7000, minMs: 1000 };

// Stage A raw -> speaker turns with ids and words (aligned 1:1 with the turn's text tokens).
export function wordSegments(raw) {
  return (raw.utterances || []).map((u, id) => {
    const text = String(u.text || '').trim();
    const toks = text.split(/\s+/);
    const words = (u.words || []).map((w) => ({ text: w.text, start: w.start, end: w.end, confidence: w.confidence, speaker: w.speaker }));
    const aligned = words.length === toks.length && words.every((w, i) => w.text === toks[i]);
    return { id, start_ms: u.start, end_ms: u.end, speaker: u.speaker, text, words: aligned ? words : null };
  });
}

const tokensOf = (text) => String(text || '').trim().split(/\s+/).filter(Boolean);

// Spread [t0, t1] over tokens by length (a longer word takes longer to say). Used only where real word times are
// missing: a turn the provider returned without aligned words, or the words a pin replaced.
export function spreadTimes(tokens, t0, t1) {
  const total = tokens.reduce((n, t) => n + t.length + 1, 0) || 1;
  let at = 0;
  return tokens.map((text) => {
    const start = Math.round(t0 + ((t1 - t0) * at) / total);
    at += text.length + 1;
    return { text, start, end: Math.round(t0 + ((t1 - t0) * at) / total) };
  });
}

// Words of one turn with a start and an end each. Real times when the word list lines up with the text.
export function timedWords(seg) {
  const toks = tokensOf(seg.text);
  const w = seg.words;
  if (!w || w.length !== toks.length || w.some((x, i) => x.text !== toks[i] || typeof x.start !== 'number')) return { words: spreadTimes(toks, seg.start_ms, seg.end_ms), exact: false };
  return { words: w.map((x, i) => ({ text: x.text, start: x.start, end: typeof x.end === 'number' ? x.end : (w[i + 1]?.start ?? seg.end_ms) })), exact: true };
}

// "Kent C. Dodds", "Dr. Smith", "React vs. Vue": a full stop that does not end a sentence.
const ABBREVIATION = /^(?:[A-Za-z]\.|(?:mr|mrs|ms|dr|prof|st|vs|jr|sr|inc|ltd|e\.g|i\.e)\.)$/i;
const SENTENCE_END = /[.?!…]["'”’)\]]*$/;
const CLAUSE_END = /[,;:]["'”’)\]]*$|[—–]$/;
const endsSentence = (word, next) => SENTENCE_END.test(word.text) && !ABBREVIATION.test(word.text) && !(next && /^[a-z]/.test(next.text));

const textOf = (ws) => ws.map((w) => w.text).join(' ');
const fits = (ws, o) => textOf(ws).length <= o.maxChars && ws[ws.length - 1].end - ws[0].start <= o.maxMs;

function splitLong(ws, o) {
  if (ws.length < 2 || fits(ws, o)) return [ws];
  const total = textOf(ws).length;
  let best = null, bestClause = null, left = 0;
  for (let i = 1; i < ws.length; i++) { // split before word i
    left += ws[i - 1].text.length + (i > 1 ? 1 : 0);
    const off = Math.abs(left - total / 2);
    if (!best || off < best.off) best = { i, off };
    if (CLAUSE_END.test(ws[i - 1].text) && left >= total * 0.25 && left <= total * 0.75 && (!bestClause || off < bestClause.off)) bestClause = { i, off };
  }
  const at = (bestClause || best).i;
  return [...splitLong(ws.slice(0, at), o), ...splitLong(ws.slice(at), o)];
}

// segments: speaker turns ({ id?, start_ms, end_ms, speaker, speaker_name?, text, words? }). Returns cues in the
// shape renderWebVtt and renderSrt take: { start_ms, end_ms, speaker, speaker_name, text, segment, exact }.
export function toCues(segments, options = {}) {
  const o = { ...CUE_DEFAULTS, ...options };
  const cues = [];
  (segments || []).forEach((seg, index) => {
    const { words, exact } = timedWords(seg);
    if (!words.length) return;
    const sentences = [];
    let cur = [];
    words.forEach((w, i) => { cur.push(w); if (endsSentence(w, words[i + 1])) { sentences.push(cur); cur = []; } });
    if (cur.length) sentences.push(cur);
    const parts = sentences.flatMap((s) => splitLong(s, o));
    const merged = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], prev = merged[merged.length - 1];
      const short = p[p.length - 1].end - p[0].start < o.minMs;
      if (short && prev && fits([...prev, ...p], o)) { merged[merged.length - 1] = [...prev, ...p]; continue; }
      if (short && parts[i + 1] && fits([...p, ...parts[i + 1]], o)) { parts[i + 1] = [...p, ...parts[i + 1]]; continue; }
      merged.push(p);
    }
    for (const p of merged) {
      const start = p[0].start;
      // A cue that cannot be split further (one word the recogniser stretched over laughter or music) still ends at maxMs.
      cues.push({ start_ms: start, end_ms: Math.min(Math.max(p[p.length - 1].end, start + 1), start + o.maxMs), speaker: seg.speaker, speaker_name: seg.speaker_name, text: textOf(p), segment: seg.id ?? index, exact });
    }
  });
  return cues;
}

// Replace `count` tokens of the turn starting at token `at` with `tokens`, keeping the word list lined up with the
// text. Words outside the span keep their times. Replaced words keep their own times when the count is the same;
// otherwise the new words share the time span of the words they replace.
export function replaceTokens(seg, at, count, tokens, mark = {}) {
  const cur = tokensOf(seg.text);
  const had = seg.words && seg.words.length === cur.length ? seg.words : null;
  seg.text = [...cur.slice(0, at), ...tokens, ...cur.slice(at + count)].join(' ');
  if (!had) { seg.words = null; return; }
  const b = at + count - 1, replaced = had.slice(at, at + count);
  const endOf = (i) => (typeof had[i].end === 'number' ? had[i].end : (had[i + 1]?.start ?? seg.end_ms));
  let fresh = [];
  if (tokens.length === count) fresh = tokens.map((t, j) => ({ ...replaced[j], text: t, ...mark }));
  else if (tokens.length && count) fresh = spreadTimes(tokens, replaced[0].start, endOf(b)).map((w) => ({ ...w, speaker: replaced[0].speaker, ...mark }));
  else if (tokens.length) { const t = had[at]?.start ?? endOf(had.length - 1); fresh = tokens.map((text) => ({ text, start: t, end: t, ...mark })); }
  seg.words = [...had.slice(0, at), ...fresh, ...had.slice(at + count)];
}

// Replace `old` (which occurs once in the turn's text) with `neu`, whatever its word boundaries (a pin).
export function replaceInSegment(seg, old, neu) {
  const text = seg.text, idx = text.indexOf(old);
  if (idx < 0) return false;
  const spans = [...text.matchAll(/\S+/g)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  const a = spans.findIndex((s) => s.end > idx);
  let b = a;
  while (b + 1 < spans.length && spans[b + 1].start < idx + old.length) b++;
  const next = tokensOf(text.slice(spans[a].start, idx) + neu + text.slice(idx + old.length, spans[b].end));
  if (seg.words && seg.words.length !== spans.length) seg.words = null;
  replaceTokens(seg, a, b - a + 1, next, { pinned: true });
  return true;
}
