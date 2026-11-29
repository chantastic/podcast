const ROW = (r) => ({
  number: r.number, guid: r.guid, guidIsPermaLink: !!r.guid_is_permalink, title: r.title, itunesTitle: r.itunes_title,
  pubDate: r.pub_date, publishedAt: r.published_at, duration: r.duration, durationSeconds: r.duration_seconds,
  episodeType: r.episode_type, explicit: r.explicit, author: r.author, rssAuthor: r.rss_author, summary: r.summary,
  subtitle: r.subtitle, keywords: r.keywords, descriptionHtml: r.description_html, contentHtml: r.content_html,
  transcriptHtml: r.transcript_html, audioKey: r.audio_key, audioBytes: r.audio_bytes, audioType: r.audio_type,
  imageKey: r.image_key, slug: r.slug, legacyToken: r.legacy_token,
});
const LIST_COLS = 'number, guid, title, pub_date, published_at, duration, duration_seconds, slug, audio_key, audio_type, transcript_html IS NOT NULL AS has_transcript';

export async function listEpisodes(db, showId, { full = false } = {}) {
  const sql = `SELECT ${full ? '*' : LIST_COLS} FROM episodes WHERE show_id = ? ORDER BY published_at DESC`;
  const { results } = await db.prepare(sql).bind(showId).all();
  return results.map((r) => (full ? ROW(r) : { ...ROW(r), transcriptHtml: r.has_transcript ? true : null }));
}

export async function getEpisode(db, showId, slug) {
  const r = await db.prepare('SELECT * FROM episodes WHERE show_id = ? AND slug = ?').bind(showId, slug).first();
  return r ? ROW(r) : null;
}
