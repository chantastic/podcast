// Live vs draft transcript comparison (Chan t886u): word-level alignment, every name/term change side by side with
// timestamps, changed-word counts, whether each expected fix landed, and regressions.
//   live:  the served `transcripts` row (segments with start/end; text includes the archive's manual name pass)
//   draft: the provider's raw result (word timestamps) for the new version
// Pure functions; scripts/transcribe.mjs diff fetches the inputs and writes the report.
import { clockTime } from '../transcripts.js';

const norm = (w) => String(w).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/[’']/g, "'");

// Live segments -> tokens; word times are interpolated inside each segment (marked approximate in the report).
export function liveTokens(segments) {
  const out = [];
  for (const s of segments || []) {
    const words = String(s.text || '').split(/\s+/).filter(Boolean);
    const span = Math.max(0, (s.end_ms ?? s.start_ms) - s.start_ms);
    words.forEach((w, i) => { const n = norm(w); if (n) out.push({ w, n, ms: Math.round(s.start_ms + (span * i) / Math.max(1, words.length)), seg: s.start_ms, speaker: s.speaker_name }); });
  }
  return out;
}
export function draftTokens(raw) {
  return (raw.words || []).map((x) => ({ w: x.text, n: norm(x.text), ms: x.start, speaker: x.speaker })).filter((t) => t.n);
}

// Patience diff on normalised tokens: anchor on tokens unique in both ranges (longest increasing run), recurse
// between anchors, and fall back to an LCS table for small gaps. Returns [{ op: 'eq'|'chg', a: [i0, i1), b: [j0, j1) }].
export function align(A, B) {
  const ops = [];
  const push = (op, a0, a1, b0, b1) => {
    if (a0 === a1 && b0 === b1) return;
    const last = ops[ops.length - 1];
    if (last && last.op === op && last.a[1] === a0 && last.b[1] === b0) { last.a[1] = a1; last.b[1] = b1; } else ops.push({ op, a: [a0, a1], b: [b0, b1] });
  };
  const lcs = (a0, a1, b0, b1) => {
    const n = a1 - a0, m = b1 - b0;
    if (!n || !m || n * m > 4e6) { push('chg', a0, a1, b0, b1); return; }
    const T = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = A[a0 + i].n === B[b0 + j].n ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
    let i = 0, j = 0, ci = 0, cj = 0;
    while (i < n && j < m) {
      if (A[a0 + i].n === B[b0 + j].n) { push('chg', a0 + ci, a0 + i, b0 + cj, b0 + j); push('eq', a0 + i, a0 + i + 1, b0 + j, b0 + j + 1); i++; j++; ci = i; cj = j; }
      else if (T[i + 1][j] >= T[i][j + 1]) i++; else j++;
    }
    push('chg', a0 + ci, a1, b0 + cj, b1);
  };
  const rec = (a0, a1, b0, b1) => {
    while (a0 < a1 && b0 < b1 && A[a0].n === B[b0].n) { push('eq', a0, a0 + 1, b0, b0 + 1); a0++; b0++; }
    let s = 0; while (a1 - s > a0 && b1 - s > b0 && A[a1 - 1 - s].n === B[b1 - 1 - s].n) s++;
    const tail = [a1 - s, a1, b1 - s, b1]; a1 -= s; b1 -= s;
    if (a0 < a1 && b0 < b1) {
      const count = (X, x0, x1) => { const c = new Map(); for (let i = x0; i < x1; i++) { const e = c.get(X[i].n); c.set(X[i].n, e ? { k: e.k + 1, i: e.i } : { k: 1, i }); } return c; };
      const ca = count(A, a0, a1), cb = count(B, b0, b1);
      const pairs = [];
      for (const [t, e] of ca) if (e.k === 1 && cb.get(t)?.k === 1) pairs.push([e.i, cb.get(t).i]);
      pairs.sort((x, y) => x[0] - y[0]);
      // longest increasing subsequence on b positions
      const tails = [], prev = new Array(pairs.length);
      for (let p = 0; p < pairs.length; p++) {
        let lo = 0, hi = tails.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[tails[mid]][1] < pairs[p][1]) lo = mid + 1; else hi = mid; }
        prev[p] = lo ? tails[lo - 1] : -1; tails[lo] = p;
      }
      const anchors = []; for (let p = tails.length ? tails[tails.length - 1] : -1; p >= 0; p = prev[p]) anchors.unshift(pairs[p]);
      if (!anchors.length) lcs(a0, a1, b0, b1);
      else {
        let ia = a0, ib = b0;
        for (const [x, y] of anchors) { rec(ia, x, ib, y); push('eq', x, x + 1, y, y + 1); ia = x + 1; ib = y + 1; }
        rec(ia, a1, ib, b1);
      }
    } else push('chg', a0, a1, b0, b1);
    if (s) push('eq', ...tail);
  };
  rec(0, A.length, 0, B.length);
  return ops;
}

function lev(a, b) {
  if (a === b) return 0;
  const v = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let p = v[0]; v[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = v[j]; v[j] = Math.min(v[j] + 1, v[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; }
  }
  return v[b.length];
}
// Rough sound-alike key: ASR mishearings are rarely spelling-close ("Funny" for "Phani"), so compare these instead.
// "gh" and the w of "wr" are silent (right, write): without this, copyright and copy-on-write did not sound alike.
export const phon = (w) => String(w).toLowerCase().replace(/[^a-z]/g, '').replace(/gh/g, '').replace(/wr/g, 'r').replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k')
  .replace(/z/g, 's').replace(/x/g, 'ks').replace(/w/g, 'v').replace(/q/g, 'k').replace(/[aeiouy]+/g, 'a').replace(/(.)\1+/g, '$1');
export const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);
// Does `oldWords` (array of words) sound like `term`? Same rule the over-correction check uses.
export function soundsAlike(oldWords, term) {
  const o = oldWords.map(norm).filter(Boolean), t = termTokens(term);
  return sim(phon(squash(o)), phon(squash(t))) >= 0.6 || o.some((w) => t.some((x) => sim(phon(w), phon(x)) >= 0.6));
}
const tt0 = (t) => termTokens(t);
const termTokens = (t) => String(t).split(/\s+/).map(norm).filter(Boolean);
const squash = (xs) => xs.join('').replace(/[^\p{L}\p{N}]/gu, '');

// Occurrences of a term: exact (normalised token match) and near (fuzzy >= 0.7 on the squashed window, n-1..n+1 tokens).
export function findTerm(tokens, term, { dict } = {}) {
  const tt = termTokens(term), target = squash(tt), n = tt.length;
  const isDomain = /\.[a-z]{2,}$/i.test(term);
  const minSim = n === 1 ? 0.75 : 0.7;
  const exact = [], near = [], taken = new Uint8Array(tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    let len = 0;
    if (tt.every((x, k) => tokens[i + k]?.n === x)) len = n;
    // one token that glues the words or is the domain ("swizec.com", "phanatic.github.io") also counts as exact
    else if (target.length > 3 && squash([tokens[i].n]) === target) len = 1;
    if (len) { exact.push({ i, len }); taken.fill(1, i, i + len); i += len - 1; }
  }
  for (let i = 0; i < tokens.length; i++) {
    let best = null;
    for (const len of [n, n + 1, n - 1].filter((l) => l >= 1)) {
      const w = tokens.slice(i, i + len);
      if (w.length < len || taken.subarray(i, i + len).some(Boolean)) continue;
      // windows start on a word that itself resembles the term's first word (not "in Immer", "on a")
      if (sim(w[0].n.replace(/[^\p{L}\p{N}]/gu, ''), tt[0].replace(/[^\p{L}\p{N}]/gu, '')) < 0.5 && sim(squash([w[0].n]), target) < 0.6) continue;
      // ordinary words ("than I") are not a near miss; a domain's near miss must look like a domain
      if (dict && w.every((x) => inDict(dict, x.n))) continue;
      if (isDomain && !w.some((x) => /\w\.\w/.test(x.w))) continue;
      const s = sim(squash(w.map((x) => x.n)), target);
      if (s >= minSim && (!best || s > best.s)) best = { i, len, s };
    }
    if (best) { near.push(best); i += best.len - 1; }
  }
  return { exact, near };
}

// Index maps between the two token lists from the alignment (inside a change, proportional).
export function indexMaps(ops, nA, nB) {
  const aToB = new Int32Array(nA), bToA = new Int32Array(nB);
  for (const { a: [a0, a1], b: [b0, b1] } of ops) {
    for (let i = a0; i < a1; i++) aToB[i] = Math.min(nB - 1, b0 + Math.floor(((i - a0) * Math.max(1, b1 - b0)) / Math.max(1, a1 - a0)));
    for (let j = b0; j < b1; j++) bToA[j] = Math.min(nA - 1, a0 + Math.floor(((j - b0) * Math.max(1, a1 - a0)) / Math.max(1, b1 - b0)));
  }
  return { aToB, bToA };
}

// Exact live word times: align the served segments' words to the live provider result (same words apart from the
// archive's name pass) and copy each matched word's start. Unmatched words keep their interpolated time.
export function timeLiveTokens(A, liveRaw) {
  if (!liveRaw?.words?.length) return { tokens: A, exactTimes: false };
  const R = draftTokens(liveRaw);
  for (const op of align(A, R)) if (op.op === 'eq') for (let k = 0; k < op.a[1] - op.a[0]; k++) { A[op.a[0] + k].ms = R[op.b[0] + k].ms; A[op.a[0] + k].exact = true; }
  return { tokens: A, exactTimes: true };
}

// Dictionary check that tolerates contractions and hyphenation ("they're", "low-dash").
const FILLERS = new Set(['hmm', 'mm', 'mm-hmm', 'mhm', 'uh', 'um', 'uh-huh', 'yeah', 'yep', 'wow', 'oh', 'ah', 'okay', 'ok']);
export function inDict(dict, n) {
  if (FILLERS.has(n)) return true;
  const base = n.replace(/'(s|re|ve|ll|d|m|t)$/, '').replace(/n't$/, '');
  return dict.has(n) || dict.has(base) || (base.includes('-') && base.split('-').filter(Boolean).every((x) => dict.has(x)));
}

const text = (T, i0, i1) => T.slice(i0, i1).map((t) => t.w).join(' ');
const isProper = (t, prev, dict) => /^\p{Lu}/u.test(t.w) && t.n !== 'i' && !/^i'/.test(t.n) && !!prev && !/[.!?]$/.test(prev.w.replace(/["'”’)\]]+$/, '')) && !inDict(dict, t.n);
const domainish = (t) => /\w\.[a-z]{2,}(\/\S*)?$/i.test(t.w.replace(/[^\w/]+$/, ''));

// expected: [{ term, why }]. keyterms: the version's hint list. dict: Set of ordinary English words (lowercase).
export function compare({ live, liveRaw, draft, baseLabel = 'live', keyterms = [], expected = [], dict = new Set(), context = 6 }) {
  const { tokens: A, exactTimes } = timeLiveTokens(liveTokens(live.segments), liveRaw);
  const B = draftTokens(draft);
  const ops = align(A, B);
  const { aToB, bToA } = indexMaps(ops, A.length, B.length);
  const kt = keyterms.map((t) => ({ term: t, toks: termTokens(t) })).filter((k) => k.toks.length);
  const ktAll = new Set(kt.flatMap((k) => k.toks));
  const ktWords = new Set([...ktAll].filter((w) => !inDict(dict, w)));
  // key terms that overlap the changed span [i0, i1) (a term may extend past it: "Funny Raju" -> "Phani Raju")
  const hasTerm = (T, i0, i1) => (i0 === i1 ? [] : kt.filter((k) => {
    for (let i = Math.max(0, i0 - k.toks.length + 1); i < i1; i++) if (k.toks.every((x, j) => T[i + j]?.n === x)) return true;
    return false;
  }).map((k) => k.term));
  const changes = [];
  let removed = 0, added = 0, casing = 0;
  for (const op of ops) {
    if (op.op === 'eq') { for (let k = 0; k < op.a[1] - op.a[0]; k++) if (A[op.a[0] + k].w.replace(/[^\p{L}\p{N}]/gu, '') !== B[op.b[0] + k].w.replace(/[^\p{L}\p{N}]/gu, '')) casing++; continue; }
    const [a0, a1] = op.a, [b0, b1] = op.b;
    removed += a1 - a0; added += b1 - b0;
    const oldTerms = hasTerm(A, a0, a1), newTerms = hasTerm(B, b0, b1);
    const gained = newTerms.filter((t) => !oldTerms.includes(t)), lost = oldTerms.filter((t) => !newTerms.includes(t));
    const oldWords = A.slice(a0, a1), newWords = B.slice(b0, b1);
    const oldProper = oldWords.filter((t, k) => isProper(t, A[a0 + k - 1], dict) || domainish(t));
    const newProper = newWords.filter((t, k) => isProper(t, B[b0 + k - 1], dict) || domainish(t));
    const proper = oldProper.length || newProper.length || [...oldWords, ...newWords].some((t) => ktWords.has(t.n));
    const good = (t) => inDict(dict, t.n) || ktWords.has(t.n) || /^\d/.test(t.n);
    const unknownNew = newWords.filter((t) => !good(t));
    const oldAllGood = oldWords.length > 0 && oldWords.every(good);
    const oldNames = oldProper.filter((t) => !ktWords.has(t.n) && !domainish(t));
    // a gained term that sounds like what live had is a fix ("Fanny Razu" -> "Phani Raju"); one that does not
    // ("Mendix" -> "MobX") may be the hint overreaching and needs an ear
    const sounds = (g) => sim(phon(squash(oldWords.map((t) => t.n))), phon(squash(termTokens(g)))) >= 0.6 || oldWords.some((t) => tt0(g).some((x) => sim(phon(t.n), phon(x)) >= 0.6));
    const alike = gained.some((g) => sim(squash(oldWords.map((t) => t.n)), squash(termTokens(g))) >= 0.5 || oldWords.some((t) => tt0(g).some((x) => sim(t.n, x) >= 0.4)));
    let kind = 'other';
    if (lost.length && !gained.length) kind = 'regression:term-lost';
    else if (gained.length && oldWords.some(domainish) && !gained.some((g) => oldWords.some((t) => t.n === norm(g)))) kind = 'review:hint-replaced-domain';
    else if (gained.length && oldNames.length && !alike) kind = 'review:hint-replaced-name';
    else if (gained.length) kind = 'term-gained';
    else if (oldNames.length && newWords.length && newWords.every((t) => inDict(dict, t.n) && !ktAll.has(t.n))) kind = 'regression?:name-lost';
    else if (oldNames.length && newWords.some((t) => ktWords.has(t.n))) kind = oldNames.some((o) => newWords.some((t) => sim(o.n, t.n) >= 0.4)) ? 'name/term' : 'review:hint-replaced-name';
    else if (oldWords.some(domainish) && newWords.some(domainish)) kind = 'review:domain-changed';
    else if (proper) kind = 'name/term';
    if ((kind === 'other' || kind === 'name/term') && oldAllGood && unknownNew.length) kind = kind === 'name/term' ? 'regression?:name/term' : 'regression?:garbled';
    // Over-correction check (Chan, item 6): the new text has a seeded term here and the old text had a different
    // capitalised word. Listed whether it looks like a fix or not; `alike` says whether the old word sounds like it.
    const termsHere = hasTerm(B, b0, b1);
    const capsOld = oldWords.filter((t) => /^\p{Lu}/u.test(t.w) && !termsHere.some((g) => termTokens(g).includes(t.n)));
    const overCorrection = termsHere.length && capsOld.length ? { terms: termsHere, oldWords: capsOld.map((t) => t.w), soundsAlike: termsHere.some(sounds) } : null;
    changes.push({
      kind, gained, lost, overCorrection,
      draftMs: b0 < B.length ? B[Math.min(b0, B.length - 1)].ms : null,
      liveMs: a0 < A.length ? A[Math.min(a0, A.length - 1)].ms : null,
      live: text(A, a0, a1), draft: text(B, b0, b1),
      liveContext: `${text(A, Math.max(0, a0 - context), a0)} [${text(A, a0, a1)}] ${text(A, a1, a1 + context)}`.trim(),
      draftContext: `${text(B, Math.max(0, b0 - context), b0)} [${text(B, b0, b1)}] ${text(B, b1, b1 + context)}`.trim(),
      words: { removed: a1 - a0, added: b1 - b0 },
    });
  }
  // Expected fixes: counts in each version, every occurrence side by side, verdict.
  const fixes = expected.map(({ term, why }) => {
    const o = findTerm(A, term, { dict }), n = findTerm(B, term, { dict });
    const at = (T, x) => ({ ms: T[x.i].ms, text: text(T, x.i, x.i + x.len) });
    // what the other version says at the same spot (through the alignment)
    const other = (T, j, len) => text(T, Math.max(0, j - 1), Math.min(T.length, j + len + 1));
    const occurrences = [
      ...n.exact.map((x) => ({ where: 'draft', match: 'exact', ...at(B, x), otherMs: A[bToA[x.i]]?.ms, other: other(A, bToA[x.i], x.len) })),
      ...n.near.map((x) => ({ where: 'draft', match: `near ${Math.round(x.s * 100)}%`, ...at(B, x), otherMs: A[bToA[x.i]]?.ms, other: other(A, bToA[x.i], x.len) })),
      ...o.exact.map((x) => ({ where: 'live', match: 'exact', ...at(A, x), otherMs: B[aToB[x.i]]?.ms, other: other(B, aToB[x.i], x.len) })),
      ...o.near.map((x) => ({ where: 'live', match: `near ${Math.round(x.s * 100)}%`, ...at(A, x), otherMs: B[aToB[x.i]]?.ms, other: other(B, aToB[x.i], x.len) })),
    ].filter((x, _, all) => x.where === 'draft' || !all.some((d) => d.where === 'draft' && d.otherMs != null && Math.abs(d.otherMs - x.ms) < 2000))
      .sort((x, y) => x.ms - y.ms);
    const verdict = !n.exact.length ? (o.exact.length ? 'REGRESSED' : 'not landed')
      : n.near.length ? 'partly landed' : n.exact.length >= o.exact.length ? 'landed' : 'partly landed';
    return { term, why, live: { exact: o.exact.length, near: o.near.length }, draft: { exact: n.exact.length, near: n.near.length }, verdict, occurrences };
  });
  const by = (k) => changes.filter((c) => c.kind.startsWith(k));
  return {
    baseLabel, exactLiveTimes: exactTimes,
    words: { live: A.length, draft: B.length, removed, added, changedHunks: changes.length, casingOrPunctuationOnly: casing, diffRate: Math.round(((removed + added) / 2 / Math.max(1, A.length)) * 1000) / 10 },
    fixes, changes,
    nameTermChanges: changes.filter((c) => c.kind !== 'other' && c.kind !== 'regression?:garbled'),
    review: changes.filter((c) => c.kind.startsWith('review:')),
    overCorrections: changes.filter((c) => c.overCorrection),
    regressions: [...by('regression:'), ...by('regression?')].sort((x, y) => (x.draftMs ?? 0) - (y.draftMs ?? 0)),
  };
}

export const ts = (ms) => (ms == null ? '—' : clockTime(ms));
