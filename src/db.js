const ROW = (r) => ({
  number: r.number, guid: r.guid, guidIsPermaLink: !!r.guid_is_permalink, title: r.title, itunesTitle: r.itunes_title,
  pubDate: r.pub_date, publishedAt: r.published_at, duration: r.duration, durationSeconds: r.duration_seconds,
  episodeType: r.episode_type, explicit: r.explicit, author: r.author, rssAuthor: r.rss_author, summary: r.summary,
  subtitle: r.subtitle, keywords: r.keywords, descriptionHtml: r.description_html, contentHtml: r.content_html,
  transcriptHtml: r.transcript_html, audioKey: r.audio_key, audioBytes: r.audio_bytes, audioType: r.audio_type,
  imageKey: r.image_key, slug: r.slug, legacyToken: r.legacy_token,
  hasTranscript: !!(r.has_transcript ?? r.transcript_html ?? r.transcript_vtt_key),
  transcriptVttKey: r.transcript_vtt_key ?? null,
  updatedAt: r.updated_at ?? null,
  transcriptUpdatedAt: r.transcript_updated_at ?? null,
  chapters: parseJson(r.transcript_chapters) || null,
  transcriptSummary: r.transcript_summary ?? null,
});
const LIST_COLS = `e.number, e.guid, e.title, e.pub_date, e.published_at, e.duration, e.duration_seconds, e.slug, e.audio_key, e.audio_type,
  (e.transcript_html IS NOT NULL OR t.slug IS NOT NULL) AS has_transcript,
  t.r2_vtt_key AS transcript_vtt_key`;

export async function listEpisodes(db, showId, { full = false } = {}) {
  const sql = full
    ? `SELECT e.*, (e.transcript_html IS NOT NULL OR t.slug IS NOT NULL) AS has_transcript, t.r2_vtt_key AS transcript_vtt_key,
         t.updated_at AS transcript_updated_at
       FROM episodes e
       LEFT JOIN transcripts t ON t.show_id = e.show_id AND t.slug = e.slug
       WHERE e.show_id = ? ORDER BY e.published_at DESC`
    : `SELECT ${LIST_COLS} FROM episodes e
       LEFT JOIN transcripts t ON t.show_id = e.show_id AND t.slug = e.slug
       WHERE e.show_id = ? ORDER BY e.published_at DESC`;
  const { results } = await db.prepare(sql).bind(showId).all();
  // Chapters (migration 0011) are read apart from the main query, so a database that does not have the column yet
  // still serves the feed, just without chapters.
  let extra = new Map();
  if (full) {
    try {
      extra = new Map((await db.prepare('SELECT slug, chapters, summary FROM transcripts WHERE show_id = ?').bind(showId).all()).results.map((r) => [r.slug, r]));
    } catch {
      // summary (migration 0012) or chapters (0011) may not be there yet; still serve the feed.
      try { extra = new Map((await db.prepare('SELECT slug, chapters FROM transcripts WHERE show_id = ? AND chapters IS NOT NULL').bind(showId).all()).results.map((r) => [r.slug, { chapters: r.chapters }])); } catch { /* columns not there yet */ }
    }
  }
  return results.map((r) => (full ? ROW({ ...r, transcript_chapters: extra.get(r.slug)?.chapters, transcript_summary: extra.get(r.slug)?.summary ?? null }) : { ...ROW(r), transcriptHtml: r.has_transcript ? true : null }));
}

export async function getEpisode(db, showId, slug) {
  const r = await db.prepare(
    `SELECT e.*, (e.transcript_html IS NOT NULL OR t.slug IS NOT NULL) AS has_transcript, t.r2_vtt_key AS transcript_vtt_key
     FROM episodes e
     LEFT JOIN transcripts t ON t.show_id = e.show_id AND t.slug = e.slug
     WHERE e.show_id = ? AND e.slug = ?`,
  ).bind(showId, slug).first();
  return r ? ROW(r) : null;
}

const parseJson = (s) => {
  if (s == null || s === '') return null;
  try { return JSON.parse(s); } catch { return null; }
};

export async function getTranscript(db, showId, slug) {
  const r = await db.prepare('SELECT * FROM transcripts WHERE show_id = ? AND slug = ?').bind(showId, slug).first();
  if (!r) return null;
  return {
    showId: r.show_id,
    slug: r.slug,
    guid: r.guid,
    text: r.text,
    segments: parseJson(r.segments) || [],
    speakers: parseJson(r.speakers) || [],
    speakerMap: parseJson(r.speaker_map),
    r2JsonKey: r.r2_json_key,
    r2MdKey: r.r2_md_key,
    r2VttKey: r.r2_vtt_key,
    audioDurationSeconds: r.audio_duration_seconds,
    chapters: parseJson(r.chapters) || [],
    topics: parseJson(r.topics) || [],
    summary: r.summary || null,
  };
}

export async function listTranscriptSlugs(db, showId) {
  const { results } = await db.prepare('SELECT slug FROM transcripts WHERE show_id = ?').bind(showId).all();
  return results.map((r) => r.slug);
}
