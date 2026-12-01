import { esc, cdata } from './xml.js';
import { mediaUrl, episodeUrl, feedUrl, imageUrl, canonicalizeLinks, personImageUrl } from './urls.js';
import { composeNotes, notesFromEntities, h2Sections, isFeaturing } from './notes.js';
import { transcriptMediaKey, hasTranscript } from './transcripts.js';
import { chaptersFeedHtml, usableChapters, chaptersMediaKey, CHAPTERS_TYPE } from './chapters.js';

// RFC 2822 UTC, matching existing <lastBuildDate> style. HTTP Last-Modified uses GMT (toUTCString).
export function rfc2822Utc(date) {
  return new Date(date).toUTCString().replace(/GMT$/, '+0000');
}

function parseTime(v) {
  if (v == null || v === '') return NaN;
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(String(v));
  return t;
}

// Latest moment any feed INPUT changed, from content only: show.feedUpdatedAt (show config / feed format floor; bump
// it whenever a code or config change alters the feed bytes, which test/feed-dates.test.js enforces with
// feeds/<show>.format.json), max(episode.updatedAt) (D1; entity changes bump it through the 0005 triggers) and
// max(transcript.updatedAt) (a transcript row adds the podcast:transcript tags). Never the deploy or build time and
// never the clock, so a redeploy with no content change serves identical bytes, ETag and Last-Modified.
// ETag stays a content hash; this timestamp drives lastBuildDate / Last-Modified.
export function feedBuiltAt(show, episodes) {
  let max = 0;
  for (const v of [show.feedUpdatedAt, ...(episodes || []).flatMap((e) => [e.updatedAt, e.transcriptUpdatedAt])]) {
    const t = parseTime(v);
    if (!Number.isNaN(t) && t > max) max = t;
  }
  return { ms: max, rfc2822: rfc2822Utc(max), httpDate: new Date(max).toUTCString() };
}

// Validator-driven output normalisation. These never touch GUIDs, titles, pubDates or durations.
// itunes:explicit must be "true"/"false" (Apple accepts yes/no, the RSS validators do not).
export const explicitValue = (v) => (/^(yes|true|explicit)$/i.test(String(v)) ? 'true' : 'false');
// itunes:subtitle is capped at 255 characters of the emitted (XML-escaped) value.
export const SUBTITLE_MAX = 255;

export function subtitle255(s) {
  if (s == null || s === '') return s;
  if (esc(s).length <= SUBTITLE_MAX) return s;
  const ellipsis = '…';
  const budget = SUBTITLE_MAX - ellipsis.length;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (esc(s.slice(0, mid)).length <= budget) lo = mid;
    else hi = mid - 1;
  }
  let prefix = s.slice(0, lo);
  if (prefix.length > 200) {
    const sp = prefix.lastIndexOf(' ');
    if (sp >= 200) prefix = prefix.slice(0, sp);
  }
  prefix = prefix.replace(/[\s,.;:]+$/, '');
  while (prefix && esc(prefix).length + ellipsis.length > SUBTITLE_MAX) {
    const sp = prefix.lastIndexOf(' ');
    prefix = (sp > 0 ? prefix.slice(0, sp) : prefix.slice(0, -1)).replace(/[\s,.;:]+$/, '');
  }
  return prefix + ellipsis;
}

// RSS <author> must be "email (Name)"; commas inside the name break strict parsers.
export const rssAuthor = (a) => (a ? a.replace(/\(([^)]*)\)/, (_, n) => `(${n.replace(/,\s*and\s+/g, ' and ').replace(/,\s*/g, ' and ')})`) : a);
// Escape bare ampersands and drop empty href attributes in show-notes HTML.
export const cleanHtml = (h) => (h ? h.replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;').replace(/<a href="">([\s\S]*?)<\/a>/g, '$1') : h);

// Apple Podcasts caps item <description> / <content:encoded> at 4,000 characters (markup included).
// Trim only the feed copy; episode records and pages stay complete. Cut at a block or list-item
// boundary (never mid-tag or mid-word), keep the opening (host/guest names), and append a
// "Full show notes" link. Total length, including that link, stays under the cap.
export const FEED_NOTES_MAX = 4000;
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const CUT_AFTER = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote', 'pre', 'div', 'table', 'thead', 'tbody', 'tr', 'dl', 'dt', 'dd', 'section', 'article', 'figure', 'figcaption']);

export function feedNotesFooter(pageUrl) {
  return `<p>Full show notes: <a href="${esc(pageUrl)}">${esc(pageUrl)}</a></p>`;
}

function rtrim(s) {
  return s.replace(/\s+$/, '');
}

function closeOpen(stack) {
  return [...stack].reverse().map((t) => `</${t}>`).join('');
}

// Drop a heading that would be left with no following content after a cut.
function dropTrailingHeadings(s) {
  let out = rtrim(s);
  const re = /<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>$/i;
  while (re.test(out)) {
    const next = rtrim(out.replace(re, ''));
    if (!next) break;
    out = next;
  }
  return out;
}

function openTagsAt(html, end) {
  const stack = [];
  const tagRe = /<!--[\s\S]*?-->|<[^>]+>/g;
  let m;
  while ((m = tagRe.exec(html)) && m.index < end) {
    const raw = m[0];
    if (raw.startsWith('<!--')) continue;
    const name = (raw.match(/^<\/?([a-zA-Z][a-zA-Z0-9]*)/) || [])[1];
    if (!name) continue;
    const lower = name.toLowerCase();
    if (m.index + raw.length > end) break;
    if (/^<\//.test(raw)) {
      if (stack.at(-1) === lower) stack.pop();
      else {
        const i = stack.lastIndexOf(lower);
        if (i >= 0) stack.splice(i, 1);
      }
    } else if (!VOID_TAGS.has(lower) && !/\/\s*>$/.test(raw)) {
      stack.push(lower);
    }
  }
  return stack;
}

// Last word-boundary cut that is not inside a tag, then close any open tags.
function cutAtWord(html, budget) {
  let pos = Math.min(html.length, budget);
  // Back out of a partial tag.
  const lt = html.lastIndexOf('<', pos - 1);
  const gt = html.lastIndexOf('>', pos - 1);
  if (lt > gt) pos = lt;
  // Word boundary.
  const slice = html.slice(0, pos);
  const sp = slice.search(/\s\S*$/);
  if (sp >= 0 && sp >= Math.floor(budget * 0.5)) pos = sp;
  let prefix = rtrim(html.slice(0, pos));
  prefix += closeOpen(openTagsAt(html, prefix.length));
  return dropTrailingHeadings(prefix);
}

export function trimFeedHtml(html, pageUrl, max = FEED_NOTES_MAX, { footer = true } = {}) {
  if (!html || html.length < max) return html;
  const suffix = footer ? `\n${feedNotesFooter(pageUrl)}` : '';
  const budget = max - suffix.length - 1; // total must stay strictly under max
  if (budget < 1) return suffix ? suffix.trim() : '';

  const stack = [];
  let best = '';
  const tagRe = /<!--[\s\S]*?-->|<[^>]+>/g;
  let m;
  while ((m = tagRe.exec(html))) {
    const raw = m[0];
    if (raw.startsWith('<!--')) continue;
    const name = (raw.match(/^<\/?([a-zA-Z][a-zA-Z0-9]*)/) || [])[1];
    if (!name) continue;
    const lower = name.toLowerCase();
    if (/^<\//.test(raw)) {
      if (stack.at(-1) === lower) stack.pop();
      else {
        const i = stack.lastIndexOf(lower);
        if (i >= 0) stack.splice(i, 1);
      }
      if (CUT_AFTER.has(lower)) {
        const prefix = html.slice(0, m.index + raw.length);
        const candidate = dropTrailingHeadings(rtrim(prefix + closeOpen(stack)));
        if (candidate.length <= budget && candidate.length >= best.length) best = candidate;
      }
    } else if (!VOID_TAGS.has(lower) && !/\/\s*>$/.test(raw)) {
      stack.push(lower);
    }
  }

  if (!best) best = cutAtWord(html, budget);
  return best + suffix;
}

const personTags = (people = []) => [...people.filter((p) => p.role === 'host'), ...people.filter((p) => p.role === 'guest')];

// Feed item description / content:encoded. Order is summary (no header), Featuring, Chapters,
// remaining notes (Links and anything else), Sponsors, then a transcript link when the episode
// has a promoted/live transcript. Same HTML is used for <description> and <content:encoded>.
// Notes are trimmed to leave room for chapters and the transcript link, so a long description
// never cuts those off; the podcast:chapters tag still carries chapters if the block is omitted.
const joinBlocks = (blocks) => blocks.map((b) => (b || '').replace(/^\s+|\s+$/g, '')).filter(Boolean).join('\n');

function splitNotes(html) {
  if (!html) return { before: '', featuring: '', after: '' };
  const feat = h2Sections(html).find((s) => isFeaturing(s.title));
  if (!feat) return { before: html, featuring: '', after: '' };
  return {
    before: html.slice(0, feat.start),
    featuring: html.slice(feat.start, feat.end),
    after: html.slice(feat.end),
  };
}

export function summaryFeedHtml(summary) {
  const text = String(summary || '').trim();
  return text ? `<p>${esc(text)}</p>` : '';
}

export function feedTranscriptFooter(pageUrl) {
  const href = `${pageUrl}#transcript`;
  return `<p>Transcript: <a href="${esc(href)}">${esc(href)}</a></p>`;
}

export function feedItemNotes(show, env, episode, html, entities) {
  const pageUrl = episodeUrl(env, episode);
  const composed = html ? cleanHtml(canonicalizeLinks(show, composeNotes(show, html, entities?.get(episode.guid)))) : '';
  const { before, featuring, after } = splitNotes(composed);
  const summary = summaryFeedHtml(episode?.transcriptSummary);
  const block = chaptersFeedHtml(episode?.chapters);
  // A chapters block too long to leave the notes 1,000 characters is left out here; the podcast:chapters tag still carries it.
  const chapters = block.length && block.length <= FEED_NOTES_MAX - 1001 ? block : '';
  const transcript = hasTranscript(episode) ? feedTranscriptFooter(pageUrl) : '';
  const footer = feedNotesFooter(pageUrl);
  const assemble = (pre, post, withFooter = false) => joinBlocks([summary, pre, featuring, chapters, post, withFooter ? footer : '', transcript]);
  const full = assemble(before, after, false);
  if (full.length < FEED_NOTES_MAX) return full || composed || html || '';

  const cut = (s, max) => (s ? trimFeedHtml(s, pageUrl, Math.max(max, 2), { footer: false }) : '');
  const pack = (pre, post) => assemble(pre, post, true);

  // Prefer trimming trailing notes (Links, Sponsors) so the opening credits and chapters stay intact.
  if (after) {
    let maxV = after.length;
    for (let i = 0; i < 8; i++) {
      const t = cut(after, maxV);
      const out = pack(before, t);
      if (out.length < FEED_NOTES_MAX) return out;
      const overflow = out.length - (FEED_NOTES_MAX - 1);
      if (t.length <= overflow) break;
      maxV = t.length - overflow;
    }
  }

  // Still over: trim the preamble too (Featuring / Chapters / transcript stay).
  const shrinkPre = (keptPost) => {
    if (!before) return pack('', keptPost).length < FEED_NOTES_MAX ? pack('', keptPost) : null;
    let maxV = before.length;
    for (let i = 0; i < 8; i++) {
      const t = cut(before, maxV);
      const out = pack(t, keptPost);
      if (out.length < FEED_NOTES_MAX) return out;
      const overflow = out.length - (FEED_NOTES_MAX - 1);
      if (!t || t.length <= overflow) break;
      maxV = t.length - overflow;
    }
    return null;
  };
  for (const keptPost of after ? [cut(after, Math.max(2, Math.floor(after.length / 4))), ''] : ['']) {
    const out = shrinkPre(keptPost);
    if (out) return out;
  }
  const fallback = assemble('', '', true);
  return fallback.length < FEED_NOTES_MAX ? fallback : assemble('', '', false);
}

// Builds the RSS 2.0 feed. Item GUIDs, pubDates, titles and durations are emitted verbatim
// from the stored episode records; never regenerate them.
// `entities` (Map guid -> { people, sponsors }) is only needed when the show renders notes from entities.
export function buildFeed(show, env, episodes, { lastBuildDate, entities } = {}) {
  // Stored notes no longer carry credits or sponsor reads; building without entities would drop them.
  if (notesFromEntities(show) && !entities) throw new Error('buildFeed: show renders notes from entities; pass { entities }');
  const self = feedUrl(show, env);
  const eps = [...episodes].sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1));
  const showImg = imageUrl(show, env);
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0">');
  L.push('  <channel>');
  L.push(`    <atom:link href="${esc(self)}" rel="self" type="application/rss+xml"/>`);
  L.push(`    <title>${esc(show.title)}</title>`);
  L.push(`    <description>${esc(show.description)}</description>`);
  L.push(`    <link>${esc(env.siteOrigin)}/</link>`);
  L.push(`    <copyright>${esc(show.copyright)}</copyright>`);
  L.push(`    <language>${esc(show.language)}</language>`);
  L.push(`    <pubDate>${esc(show.channelPubDate || (eps[0] && eps[0].pubDate))}</pubDate>`);
  if (lastBuildDate) L.push(`    <lastBuildDate>${esc(lastBuildDate)}</lastBuildDate>`);
  L.push('    <generator>podcast-host</generator>');
  L.push('    <image>');
  L.push(`      <url>${esc(showImg)}</url>`);
  L.push(`      <title>${esc(show.title)}</title>`);
  L.push(`      <link>${esc(env.siteOrigin)}/</link>`);
  L.push('    </image>');
  // Channel podcast:guid is permanent (uuidv5 of the original feed URL). For this show it is
  // uuidv5(ns ead4c236-bf58-58c6-a2c6-a6b28d128cb6, 'feeds.simplecast.com/JoR28o79') and must never change.
  L.push(`    <podcast:guid>${esc(show.podcastGuid)}</podcast:guid>`);
  // podcast:locked is a permanent Podcasting 2.0 flag (owner-controlled import lock).
  // It is independent of itunes:block / env.block and must not be cleared with the launch lock.
  if (show.locked) L.push(`    <podcast:locked owner="${esc(show.owner.email)}">${esc(show.locked)}</podcast:locked>`);
  L.push(`    <itunes:new-feed-url>${esc(self)}</itunes:new-feed-url>`);
  L.push(`    <itunes:type>${esc(show.type)}</itunes:type>`);
  L.push(`    <itunes:summary>${esc(show.summary || show.description)}</itunes:summary>`);
  if (show.subtitle) L.push(`    <itunes:subtitle>${esc(subtitle255(show.subtitle))}</itunes:subtitle>`);
  L.push(`    <itunes:author>${esc(show.author)}</itunes:author>`);
  L.push(`    <itunes:explicit>${explicitValue(show.explicit)}</itunes:explicit>`);
  L.push(`    <itunes:image href="${esc(showImg)}"/>`);
  if (show.keywords) L.push(`    <itunes:keywords>${esc(show.keywords)}</itunes:keywords>`);
  L.push('    <itunes:owner>');
  L.push(`      <itunes:name>${esc(show.owner.name)}</itunes:name>`);
  L.push(`      <itunes:email>${esc(show.owner.email)}</itunes:email>`);
  L.push('    </itunes:owner>');
  for (const c of show.categories) {
    if (c.sub) L.push(`    <itunes:category text="${esc(c.text)}"><itunes:category text="${esc(c.sub)}"/></itunes:category>`);
    else L.push(`    <itunes:category text="${esc(c.text)}"/>`);
  }
  if (env.block) L.push('    <itunes:block>yes</itunes:block>');
  for (const e of eps) {
    L.push('    <item>');
    L.push(`      <guid isPermaLink="${e.guidIsPermaLink ? 'true' : 'false'}">${esc(e.guid)}</guid>`);
    L.push(`      <title>${esc(e.title)}</title>`);
    L.push(`      <description>${cdata(feedItemNotes(show, env, e, e.descriptionHtml, entities))}</description>`);
    L.push(`      <pubDate>${esc(e.pubDate)}</pubDate>`);
    if (e.rssAuthor) L.push(`      <author>${esc(rssAuthor(e.rssAuthor))}</author>`);
    L.push(`      <link>${esc(episodeUrl(env, e))}</link>`);
    if (e.contentHtml) L.push(`      <content:encoded>${cdata(feedItemNotes(show, env, e, e.contentHtml, entities))}</content:encoded>`);
    L.push(`      <enclosure url="${esc(mediaUrl(env, e.audioKey))}" length="${e.audioBytes}" type="${esc(e.audioType)}"/>`);
    L.push(`      <itunes:title>${esc(e.itunesTitle || e.title)}</itunes:title>`);
    if (e.author) L.push(`      <itunes:author>${esc(e.author)}</itunes:author>`);
    if (e.imageKey) L.push(`      <itunes:image href="${esc(imageUrl(show, env, e))}"/>`);
    L.push(`      <itunes:duration>${esc(e.duration)}</itunes:duration>`);
    if (e.summary) L.push(`      <itunes:summary>${esc(e.summary)}</itunes:summary>`);
    if (e.subtitle) L.push(`      <itunes:subtitle>${esc(subtitle255(e.subtitle))}</itunes:subtitle>`);
    if (e.keywords) L.push(`      <itunes:keywords>${esc(e.keywords)}</itunes:keywords>`);
    L.push(`      <itunes:explicit>${explicitValue(e.explicit)}</itunes:explicit>`);
    L.push(`      <itunes:episodeType>${esc(e.episodeType)}</itunes:episodeType>`);
    L.push(`      <itunes:episode>${e.number}</itunes:episode>`);
    // VTT/SRT only, and only for episodes with timed transcripts. No text/html tag and no page/anchor URL.
    if (e.transcriptVttKey) {
      const vtt = mediaUrl(env, transcriptMediaKey(show, e.slug, 'vtt'));
      const srt = mediaUrl(env, transcriptMediaKey(show, e.slug, 'srt'));
      L.push(`      <podcast:transcript url="${esc(vtt)}" type="text/vtt"/>`);
      L.push(`      <podcast:transcript url="${esc(srt)}" type="application/x-subrip"/>`);
    }
    if (usableChapters(e.chapters).length) L.push(`      <podcast:chapters url="${esc(mediaUrl(env, chaptersMediaKey(show, e.slug)))}" type="${CHAPTERS_TYPE}"/>`);
    // Podcasting 2.0 credits from entities: hosts, then guests (episode order); href = their page on this site.
    for (const p of personTags(entities?.get(e.guid)?.people)) {
      const img = personImageUrl(env, p);
      L.push(`      <podcast:person role="${p.role}" href="${esc(`${env.siteOrigin}/people/${p.slug}`)}"${img ? ` img="${esc(img)}"` : ''}>${esc(p.name)}</podcast:person>`);
    }
    L.push('    </item>');
  }
  L.push('  </channel>');
  L.push('</rss>');
  return L.join('\n') + '\n';
}
