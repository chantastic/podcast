// D1 transcripts: timestamp links (#t=MM:SS, like Birdcall) and HTML for the transcript page.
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

export const hasTranscript = (e, transcript) => !!(transcript || e?.hasTranscript || e?.transcriptHtml || e?.transcriptVttKey);
