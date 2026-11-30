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
export function renderTranscriptHtml(segments, { speakers = [] } = {}) {
  const slugs = new Map((speakers || []).map((s) => [s.label, s.slug]));
  const parts = (segments || []).map((seg) => {
    const name = seg.speaker_name || `Speaker ${seg.speaker || ''}`.trim();
    const slug = slugs.get(seg.speaker);
    const who = slug ? `<a href="/people/${esc(slug)}">${esc(name)}</a>` : esc(name);
    return `<p><a class="t" href="${timestampHash(seg.start_ms)}">[${clockTime(seg.start_ms)}]</a> ${who}: ${esc(seg.text)}</p>`;
  });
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
