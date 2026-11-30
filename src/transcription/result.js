// Turn a completed provider result into the same shapes the live `transcripts` row uses. Speakers are named from the
// episode's people only (a new episode has no prior transcript): nameSpeakersFromPeople. nameSpeakers (matching to the
// live transcript by time overlap) is kept for review reports only; the workflow never uses a previous transcript.
import { renderWebVtt, clockTime } from '../transcripts.js';

export function toSegments(raw) {
  return (raw.utterances || []).map((u) => ({ start_ms: u.start, end_ms: u.end, speaker: u.speaker, text: String(u.text || '').trim() }));
}

// people: [{ name, slug, role: 'host'|'guest'|... }]. The host is the label that introduces itself with a host name
// ("I'm Chantastic") in the first few minutes, else the label of the first segment. With exactly one guest, the
// remaining label with the most talk time is the guest. Anything else stays "Speaker X" and is listed as a doubt.
const esc = (n) => String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TITLE = "(?:(?:mr|mrs|ms|dr)\\.?\\s+)?";

// Who is speaking, from what is said. The recogniser gives labels (A, B, C); the episode gives its credited people.
// Nothing here uses a voice: every name comes from words in the transcript, and what cannot be told is left as
// "Speaker X" with a doubt. In order:
//  1. Host: the label that says "I'm <host>", "I am your host, <host>", "this is <host>" in the first minutes. Failing
//     that, the first speaker (with a doubt).
//  2. Everyone else, by evidence: a self-introduction ("I'm Dan"), or being handed the floor (a turn that ends with a
//     person's name, followed by a new voice: "...my guest today, Mr. James Long." / "Hello everyone").
//  3. One guest and nothing found: the label that talks most. One person and one real label left: each other.
//  4. A short read before the host's introduction that the recogniser split off ("brought to you by..."): the host,
//     or "Sponsor" when the show says its sponsor reads are not the host's (openingRead: 'sponsor').
export function nameSpeakersFromPeople(segments, people = [], { introMs = 180000, aliases = {}, speakerNames = {}, openingRead = 'host' } = {}) {
  const labels = [...new Set(segments.map((s) => s.speaker))];
  const talk = new Map(labels.map((l) => [l, 0])), turns = new Map(labels.map((l) => [l, 0]));
  for (const s of segments) { talk.set(s.speaker, talk.get(s.speaker) + (s.end_ms - s.start_ms)); turns.set(s.speaker, turns.get(s.speaker) + 1); }
  const hosts = people.filter((p) => p.role === 'host'), guests = people.filter((p) => p.role !== 'host');
  const map = {}, doubts = [];
  const spoken = (p) => [p.name, ...(aliases[p.slug] || []), ...(p.aliases || []).filter((x) => !x.kind || x.kind === 'spoken').map((x) => x.alias)].filter(Boolean);
  const take = (label, p, by) => { map[label] = { name: p.name, slug: p.slug, by }; };
  const host = hosts[0];
  let introAt = null;
  if (host) {
    const names = spoken(host).map((n) => esc(n.toLowerCase())).join('|');
    const said = new RegExp(`\\b(?:(?:i'm|i am|this is|my name is)(?:,?\\s+your host,?)?|your host,?)\\s+${TITLE}(?:${names})\\b`, 'i');
    const intro = segments.find((s) => s.start_ms <= introMs && said.test(s.text));
    // No introduction: with two voices the first speaker is the host often enough to say so (with a doubt). With three
    // or more it is a guess, and a wrong name is worse than none: episode 27 opens with a clip of a guest.
    const voices = labels.filter((l) => talk.get(l) >= 30000).length;
    const label = intro?.speaker ?? (voices <= 2 ? segments[0]?.speaker : null);
    if (label != null) take(label, host, intro ? 'host introduction' : 'first segment');
    if (intro) introAt = intro.start_ms;
    else doubts.push(label != null ? `host ${host.name}: no "I'm ${host.name}" in the first ${introMs / 60000} min; took the first speaker` : `host ${host.name}: no introduction in the first ${introMs / 60000} min and ${voices} voices; not named`);
  }
  // A short read before the host's introduction, given its own label by the recogniser.
  const opening = labels.find((l) => !map[l] && introAt != null && turns.get(l) <= 2 && talk.get(l) < 60000 && segments.filter((s) => s.speaker === l).every((s) => s.start_ms < introAt) && segments.some((s) => s.speaker === l && /brought to you by|sponsor/i.test(s.text)));
  // Everyone still to place: co-hosts and guests. A first name counts only when one credited person has it.
  const pool = [...hosts.slice(1), ...guests];
  const firstOf = (n) => n.split(/\s+/)[0];
  const firstCount = new Map();
  for (const p of people) for (const f of new Set(spoken(p).filter((n) => /\s/.test(n)).map((n) => firstOf(n).toLowerCase()))) firstCount.set(f, (firstCount.get(f) || 0) + 1);
  const keys = (p) => {
    const full = spoken(p), first = [...new Set(full.filter((n) => /\s/.test(n)).map(firstOf))].filter((f) => f.length >= 3 && firstCount.get(f.toLowerCase()) === 1);
    return { full: full.map(esc).join('|'), first: first.map(esc).join('|') };
  };
  const score = new Map(); // "label|slug" -> points
  const add = (label, p, n) => score.set(`${label}|${p.slug}`, (score.get(`${label}|${p.slug}`) || 0) + n);
  const free = (l) => !map[l] && l !== opening;
  for (const p of pool) {
    const k = keys(p), any = [k.full, k.first].filter(Boolean).join('|');
    if (!any) continue;
    const self = new RegExp(`\\b(?:i'm|i am|my name is)\\s+(?:${any})\\b(?!['’]s)`, 'i');
    const handFull = new RegExp(`(?:^|[\\s,])${TITLE}(?:${k.full})[.?!]*$`, 'i'), handFirst = k.first ? new RegExp(`(?:^|[\\s,])(?:${k.first})[.?!]*$`, 'i') : null;
    segments.forEach((s, i) => {
      if (free(s.speaker) && s.start_ms <= 600000 && self.test(s.text)) add(s.speaker, p, 3);
      const next = segments[i + 1];
      if (!next || next.speaker === s.speaker || !free(next.speaker)) return;
      const t = s.text.trim();
      if (handFull.test(t)) add(next.speaker, p, 3);
      else if (handFirst && handFirst.test(t)) add(next.speaker, p, 1);
    });
  }
  const placed = new Set();
  const ranked = [...score.entries()].map(([k, n]) => { const [label, slug] = k.split('|'); return { label, slug, n }; }).sort((x, y) => y.n - x.n);
  for (const r of ranked) {
    if (!free(r.label) || placed.has(r.slug)) continue;
    const rivals = ranked.filter((x) => x.label === r.label && x.slug !== r.slug && !placed.has(x.slug));
    const clear = r.n >= 3 ? rivals.every((x) => x.n < r.n) : (r.n >= 2 && rivals.length === 0);
    if (!clear) continue;
    take(r.label, pool.find((p) => p.slug === r.slug), r.n >= 3 ? 'introduced by name' : 'addressed by name');
    placed.add(r.slug);
  }
  const real = (l) => talk.get(l) >= 30000;
  const rest = () => labels.filter(free).sort((a, b) => talk.get(b) - talk.get(a));
  const left = () => pool.filter((p) => !placed.has(p.slug));
  if (pool.length === 1 && left().length === 1 && rest().length) { take(rest()[0], left()[0], 'only guest, most talk time'); placed.add(left()[0].slug); }
  else if (left().length === 1 && rest().filter(real).length === 1) { take(rest().filter(real)[0], left()[0], 'the one person and the one voice left'); placed.add(left()[0].slug); }
  if (opening != null && !map[opening]) {
    if (openingRead === 'host' && host) { take(opening, host, 'opening read before the host introduction'); doubts.push(`speaker ${opening}: ${Math.round(talk.get(opening) / 1000)}s opening read given to the host (the recogniser split it off)`); }
    else map[opening] = { name: 'Sponsor', slug: null, by: 'opening read before the host introduction' };
  }
  for (const l of rest()) doubts.push(pool.length === 1 ? `speaker ${l}: ${Math.round(talk.get(l) / 1000)}s not attributed (one guest, extra label)` : `speaker ${l}: ${Math.round(talk.get(l) / 1000)}s not attributed (${left().length} of ${pool.length} people unplaced)`);
  for (const l of labels) if (!map[l]) map[l] = { name: `Speaker ${l}`, slug: null, by: null };
  for (const m of Object.values(map)) if (m.slug && speakerNames[m.slug]) m.name = speakerNames[m.slug]; // optional per-show caption name (unused for the host: captions say chantastic)
  const named = segments.map((s) => ({ ...s, speaker_name: map[s.speaker].name }));
  const speakers = labels.map((l) => ({ label: l, name: map[l].name, slug: map[l].slug, talk_time_ms: talk.get(l), turns: turns.get(l) }));
  return { segments: named, speakers, speakerMap: Object.fromEntries(labels.map((l) => [l, map[l].name])), matches: map, doubts };
}

const overlap = (a, b) => Math.max(0, Math.min(a.end_ms, b.end_ms) - Math.max(a.start_ms, b.start_ms));

// live: { segments, speakers } from the live row (may be null). Returns { segments (with speaker_name), speakers,
// speakerMap, doubts }. A label is matched only when >= 50% of its talk time overlaps that live speaker.
export function nameSpeakers(segments, live) {
  const labels = [...new Set(segments.map((s) => s.speaker))];
  const liveSegs = (live?.segments || []).filter((s) => s.start_ms != null && s.end_ms != null);
  const liveSpeakers = new Map((live?.speakers || []).map((s) => [s.label, s]));
  const talk = new Map(labels.map((l) => [l, 0]));
  const turns = new Map(labels.map((l) => [l, 0]));
  for (const s of segments) { talk.set(s.speaker, talk.get(s.speaker) + (s.end_ms - s.start_ms)); turns.set(s.speaker, turns.get(s.speaker) + 1); }
  const map = {}, doubts = [];
  for (const label of labels) {
    const score = new Map();
    for (const s of segments.filter((x) => x.speaker === label)) {
      for (const l of liveSegs) { const o = overlap(s, l); if (o) score.set(l.speaker, (score.get(l.speaker) || 0) + o); }
    }
    const [best, ms] = [...score.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0];
    const share = talk.get(label) ? ms / talk.get(label) : 0;
    if (best && share >= 0.5) {
      const ls = liveSpeakers.get(best);
      const name = ls?.name || liveSegs.find((x) => x.speaker === best)?.speaker_name || `Speaker ${label}`;
      map[label] = { name, slug: ls?.slug ?? null, liveLabel: best, share: Math.round(share * 100) / 100 };
    } else {
      map[label] = { name: `Speaker ${label}`, slug: null, liveLabel: null, share: Math.round(share * 100) / 100 };
      doubts.push(`speaker ${label}: no live speaker overlaps >= 50% (best ${best || 'none'} ${Math.round(share * 100)}%)`);
    }
  }
  const named = segments.map((s) => ({ ...s, speaker_name: map[s.speaker].name }));
  const speakers = labels.map((l) => ({ label: l, name: map[l].name, slug: map[l].slug, talk_time_ms: talk.get(l), turns: turns.get(l) }));
  const speakerMap = Object.fromEntries(labels.map((l) => [l, map[l].name]));
  return { segments: named, speakers, speakerMap, matches: map, doubts };
}

export function renderMarkdown({ title, segments }) {
  return `# ${title}\n\n${segments.map((s) => `**[${clockTime(s.start_ms)}] ${s.speaker_name}:** ${s.text}`).join('\n\n')}\n`;
}

// Takes cues (toCues in ./cues.js), one WebVTT cue each. Speaker turns go to the page, not to caption files.
export const renderVtt = (cues) => renderWebVtt(cues);
