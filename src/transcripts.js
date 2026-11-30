// D1 transcripts: timestamp links (#t=MM:SS, like Birdcall), visible episode-page HTML, and app VTT/SRT.
export function clockTime(ms) {
  const sec = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// Media-fragment hash: #t=MM:SS under an hour, #t=H:MM:SS at or after 60 minutes.
export function timestampHash(ms) {
  const sec = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h) return `#t=${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `#t=${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseTimestampHash(hash) {
  const m = /^#t=(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(hash || '');
  if (!m) return null;
  const h = m[1] != null ? Number(m[1]) : 0;
  return h * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

// "0:07", "50:42", or "1:10:00" -> milliseconds. Two-part clocks are M:SS (minutes may exceed 59).
export function clockToMs(clock) {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(String(clock || '').trim());
  if (!m) return null;
  const h = m[1] != null ? Number(m[1]) : 0;
  return ((h * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000;
}

export const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

// Named speakers with a people.slug link to /people/<slug>. Generic labels, Sponsor and Promo stay plain text.
// The page reads by speaker: consecutive segments from the same speaker are one turn, whatever size the stored
// segments are. When they are caption-sized (a sentence each), a turn is their text run together; a long turn is
// broken into paragraphs of about PAGE_PARAGRAPH characters, at a segment boundary. Each paragraph keeps a timestamp
// to seek to; the speaker's name is on the first paragraph of the turn only. Captions (VTT, SRT) are not affected.
export const PAGE_PARAGRAPH = 700;
export function renderTranscriptHtml(segments, { speakers = [] } = {}) {
  const slugs = new Map((speakers || []).map((s) => [s.label, s.slug]));
  const key = (seg) => seg.speaker ?? seg.speaker_name ?? '';
  const parts = [];
  let prev = null, para = null;
  const flush = () => { if (para) parts.push(`<p${para.cont ? ' class="cont"' : ''}><a class="t" href="${timestampHash(para.start)}">[${clockTime(para.start)}]</a> ${para.who}${esc(para.text.join(' '))}</p>`); para = null; };
  for (const seg of segments || []) {
    const text = String(seg.text ?? '').trim();
    const same = prev != null && key(seg) === prev;
    const full = para && para.text.join(' ').length + text.length + 1 > PAGE_PARAGRAPH;
    if (!same || full || !para) {
      flush();
      const name = seg.speaker_name || `Speaker ${seg.speaker || ''}`.trim();
      const slug = slugs.get(seg.speaker);
      para = { start: seg.start_ms, cont: same, who: same ? '' : `${slug ? `<a href="/people/${esc(slug)}">${esc(name)}</a>` : esc(name)}: `, text: [] };
    }
    para.text.push(text);
    prev = key(seg);
  }
  flush();
  return `<div class="transcript">\n${parts.join('\n')}\n</div>`;
}

// Simplecast HTML transcripts (episodes 112-121 and 123) already include speaker names; wrap [M:SS] times as seek links when present.
export function withSeekableTimestamps(html) {
  return String(html || '').replace(/\[(\d+:\d{2}(?::\d{2})?)\]/g, (all, clock) => {
    const ms = clockToMs(clock);
    if (ms == null) return all;
    return `<a class="t" href="${timestampHash(ms)}">[${clock}]</a>`;
  });
}

export const hasTranscript = (e, transcript) => !!(transcript || e?.hasTranscript || e?.transcriptHtml || e?.transcriptVttKey);

export const hasTimedSegments = (transcript) =>
  Array.isArray(transcript?.segments) && transcript.segments.some((s) => s && s.start_ms != null);

// Stable app-facing files: /media/<r2Prefix>transcripts/<slug>.vtt (and .srt).
export const transcriptMediaKey = (show, slug, ext) => `${show.r2Prefix}transcripts/${slug}.${ext}`;
export const transcriptMediaPath = (show, slug, ext) => `/media/${transcriptMediaKey(show, slug, ext)}`;

export function cueTimes(seg) {
  const start = Math.max(0, Math.round(Number(seg?.start_ms) || 0));
  let end = Math.max(0, Math.round(Number(seg?.end_ms) || 0));
  if (end <= start) end = start + 1000;
  return { start, end };
}

export function formatVttTime(ms) {
  const t = Math.max(0, Math.round(Number(ms) || 0));
  const h = Math.floor(t / 3_600_000);
  const m = Math.floor((t % 3_600_000) / 60_000);
  const s = Math.floor((t % 60_000) / 1000);
  const milli = t % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(milli).padStart(3, '0')}`;
}

export const formatSrtTime = (ms) => formatVttTime(ms).replace('.', ',');

export const escapeVttText = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function speakerLabel(seg) {
  return (seg?.speaker_name || `Speaker ${seg?.speaker || ''}`).trim();
}

export function renderWebVtt(segments) {
  const lines = ['WEBVTT', ''];
  (segments || []).forEach((seg, i) => {
    const { start, end } = cueTimes(seg);
    const name = speakerLabel(seg);
    const text = String(seg.text ?? '').trim();
    lines.push(String(i + 1));
    lines.push(`${formatVttTime(start)} --> ${formatVttTime(end)}`);
    lines.push(`<v ${escapeVttText(name)}>${escapeVttText(text)}`);
    lines.push('');
  });
  return lines.join('\n');
}

export function renderSrt(segments) {
  const blocks = [];
  (segments || []).forEach((seg, i) => {
    const { start, end } = cueTimes(seg);
    const name = speakerLabel(seg);
    const text = String(seg.text ?? '').trim();
    blocks.push(`${i + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${name}: ${text}`);
  });
  return blocks.join('\n\n') + (blocks.length ? '\n' : '');
}
