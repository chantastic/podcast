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
export function nameSpeakersFromPeople(segments, people = [], { introMs = 180000, aliases = {}, speakerNames = {} } = {}) {
  const labels = [...new Set(segments.map((s) => s.speaker))];
  const talk = new Map(labels.map((l) => [l, 0])), turns = new Map(labels.map((l) => [l, 0]));
  for (const s of segments) { talk.set(s.speaker, talk.get(s.speaker) + (s.end_ms - s.start_ms)); turns.set(s.speaker, turns.get(s.speaker) + 1); }
  const hosts = people.filter((p) => p.role === 'host'), guests = people.filter((p) => p.role !== 'host');
  const map = {}, doubts = [];
  const host = hosts[0];
  if (host) {
    const names = [host.name, ...(aliases[host.slug] || [])].filter(Boolean).map((n) => n.toLowerCase());
    const intro = segments.find((s) => s.start_ms <= introMs && names.some((n) => new RegExp(`\\b(i'm|i am|this is)\\s+${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(s.text)));
    const label = intro?.speaker ?? segments[0]?.speaker;
    if (label != null) map[label] = { name: host.name, slug: host.slug, by: intro ? 'host introduction' : 'first segment' };
    if (!intro) doubts.push(`host ${host.name}: no "I'm ${host.name}" in the first ${introMs / 60000} min; took the first speaker`);
  }
  const rest = labels.filter((l) => !map[l]).sort((a, b) => talk.get(b) - talk.get(a));
  if (guests.length === 1 && rest.length) {
    map[rest[0]] = { name: guests[0].name, slug: guests[0].slug, by: 'only guest, most talk time' };
    for (const l of rest.slice(1)) doubts.push(`speaker ${l}: ${Math.round(talk.get(l) / 1000)}s not attributed (one guest, extra label)`);
  } else for (const l of rest) doubts.push(`speaker ${l}: ${guests.length} guests; not attributed automatically`);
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
