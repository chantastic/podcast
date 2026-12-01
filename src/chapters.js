// Chapters and topics on the site and in the feed. They come from the live transcript row (stage D, carried live by
// promotion); every function here returns nothing for an episode that has none.
import { clockTime, timestampHash } from './transcripts.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const PODCAST_CHAPTERS_VERSION = '1.2.0';
export const CHAPTERS_TYPE = 'application/json+chapters';
// Players ignore fewer than three, and the first has to be at zero.
export const usableChapters = (chapters) => (Array.isArray(chapters) && chapters.length >= 3 && chapters[0].start_ms === 0 ? chapters : []);

// Podcasting 2.0 chapters file, for <podcast:chapters>.
export const renderChaptersJson = (chapters) => `${JSON.stringify({ version: PODCAST_CHAPTERS_VERSION, chapters: (chapters || []).map((c) => ({ startTime: Math.floor(c.start_ms / 1000), title: c.title })) })}\n`;
// "00:00:00 Title" lines. Apple Podcasts, Spotify and YouTube read chapters from these in a description.
export const renderChapterLines = (chapters) => (chapters || []).map((c) => `${clockTime(c.start_ms)} ${c.title}`).join('\n');

export const chaptersMediaKey = (show, slug) => `${show.r2Prefix}chapters/${slug}.json`;

// Episode page: a list whose times seek the player (same #t= links as the transcript).
export function chaptersHtml(chapters) {
  const list = usableChapters(chapters);
  if (!list.length) return '';
  return `<ol class="chapters">\n${list.map((c) => `<li><a class="t" href="${timestampHash(c.start_ms)}">${clockTime(c.start_ms)}</a> ${esc(c.title)}</li>`).join('\n')}\n</ol>`;
}

// Feed description: one timestamp per line, after the notes.
export function chaptersFeedHtml(chapters) {
  const list = usableChapters(chapters);
  if (!list.length) return '';
  return `<h2>Chapters</h2>\n<p>${list.map((c) => `${clockTime(c.start_ms)} ${esc(c.title)}`).join('<br>\n')}</p>`;
}

const LD_TYPE = { person: 'Person', organization: 'Organization' };
// Structured data for the episode: what it is about, as keywords and named things, and its chapters as clips.
export function topicsLd(topics) {
  const list = (topics || []).filter((t) => t?.name);
  if (!list.length) return {};
  return { keywords: list.map((t) => t.name).join(', '), about: list.map((t) => ({ '@type': LD_TYPE[t.kind] || 'Thing', name: t.name })) };
}
export function chaptersLd(chapters, pageUrl, durationSeconds) {
  const list = usableChapters(chapters);
  if (!list.length) return {};
  return { hasPart: list.map((c, i) => {
    const start = Math.floor(c.start_ms / 1000), end = list[i + 1] ? Math.floor(list[i + 1].start_ms / 1000) : (durationSeconds ? Math.floor(durationSeconds) : null);
    return { '@type': 'Clip', name: c.title, startOffset: start, ...(end != null && end > start ? { endOffset: end } : {}), url: `${pageUrl}${timestampHash(c.start_ms)}` };
  }) };
}
