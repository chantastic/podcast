// Turn a completed provider result into the same shapes the live `transcripts` row uses, naming speakers by
// matching them to the live transcript: each new label takes the live speaker it overlaps most in time.
import { renderWebVtt, clockTime } from '../transcripts.js';

export function toSegments(raw) {
  return (raw.utterances || []).map((u) => ({ start_ms: u.start, end_ms: u.end, speaker: u.speaker, text: String(u.text || '').trim() }));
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

export const renderVtt = (segments) => renderWebVtt(segments);
