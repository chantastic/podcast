// Review checks for a corrected transcript (trial gold items, data/<show>/trial-checks.json). Each item is
//   right    the expected text is there
//   flagged  not right, but the workflow surfaced it: a "needs a listen" note, an over-correction flag or a rejected
//            edit within the window (someone will look)
//   wrong    neither
// Item fields: { episode, label, at ("m:ss" or ["m:ss", ...]), window (s, default 8), expect (string), min (count of
// `expect` across the windows, default = number of `at` spots), absentRe (regex source that must not match,
// optional with `scope` 'all'), ear (true: correct text unknown without listening; right/wrong not decidable) }.
const sec = (t) => String(t).split(':').map(Number).reduce((a, x) => a * 60 + x, 0) * 1000;
const count = (hay, needle) => hay.split(needle).length - 1;

export function runChecks(items, { segments, listens = [], applied = [], rejected = [], overCorrections = [] }) {
  return items.map((it) => {
    const spots = (Array.isArray(it.at) ? it.at : it.at != null ? [it.at] : []).map(sec);
    const w = (it.window ?? 8) * 1000;
    const near = (ms) => ms != null && spots.some((s) => Math.abs(ms - s) <= Math.max(w, 15000));
    const segsAt = spots.map((s) => segments.filter((x) => x.end_ms >= s - w && x.start_ms <= s + w));
    const textAt = segsAt.map((ss) => ss.map((x) => x.text).join(' '));
    const flags = [
      ...listens.filter((l) => near(l.ms)).map((l) => `listen ${l.time}: "${l.words}" (${l.note})`),
      ...applied.filter((e) => e.overCorrection && near(e.ms)).map((e) => `over-correction flag: "${e.old}" -> "${e.new}"`),
      ...overCorrections.filter((o) => near(o.draftMs)).map((o) => `over-correction (diff): ${o.overCorrection.oldWords.join(' ')} -> ${o.overCorrection.terms.join(', ')}`),
      ...rejected.filter((e) => near(e.ms)).map((e) => `rejected edit "${e.old}" -> "${e.new}" (${e.why})`),
    ];
    let ok, evidence;
    if (it.absentRe) {
      const re = new RegExp(it.absentRe, 'g');
      const hay = it.scope === 'all' ? segments.map((x) => x.text).join(' ') : textAt.join(' ');
      const hits = hay.match(re) || [];
      ok = hits.length === 0; evidence = ok ? 'none found' : `${hits.length}× ${[...new Set(hits)].slice(0, 3).join(', ')}`;
    } else {
      // Count over the union of segments (spots close together share segments; never count one segment twice).
      const union = [...new Map(segsAt.flat().map((x) => [x.start_ms, x])).values()];
      const n = count(union.map((x) => x.text).join(' '), it.expect);
      const min = it.min ?? Math.max(1, spots.length);
      ok = n >= min;
      const snippet = textAt.map((t, i) => { const j = t.indexOf(it.expect); const k = j >= 0 ? j : Math.max(0, t.length / 2 - 60); return `${Array.isArray(it.at) ? it.at[i] : it.at}: …${t.slice(Math.max(0, k - 50), k + 70)}…`; });
      evidence = `${n}/${min} "${it.expect}"; ${snippet.join(' | ')}`;
    }
    if (it.ear) return { label: it.label, status: flags.length ? 'flagged' : 'not flagged (needs an ear)', evidence: `${evidence}${flags.length ? `; ${flags.join('; ')}` : ''}` };
    return { label: it.label, status: ok ? 'right' : flags.length ? 'flagged' : 'wrong', evidence: `${evidence}${!ok && flags.length ? `; ${flags.join('; ')}` : ''}` };
  });
}
