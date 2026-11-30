import { esc, cdata } from './xml.js';
import { mediaUrl, episodeUrl, feedUrl, imageUrl, canonicalizeLinks } from './urls.js';
import { transcriptMediaKey } from './transcripts.js';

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

// Latest moment any feed input changed: show.feedUpdatedAt (config floor), a Worker
// deploy timestamp, and max(episode.updatedAt) from D1. ETag stays a content hash;
// this timestamp only drives lastBuildDate / Last-Modified so If-Modified-Since
// cannot 304 a body the client does not actually have.
export function feedBuiltAt(show, episodes, bundleBuiltAt) {
  let max = 0;
  for (const v of [show.feedUpdatedAt, bundleBuiltAt, ...(episodes || []).map((e) => e.updatedAt)]) {
    const t = parseTime(v);
    if (!Number.isNaN(t) && t > max) max = t;
  }
  if (!max) max = Date.now();
  return { ms: max, rfc2822: rfc2822Utc(max), httpDate: new Date(max).toUTCString() };
}

// Validator-driven output normalisation. These never touch GUIDs, titles, pubDates or durations.
// itunes:explicit must be "true"/"false" (Apple accepts yes/no, the RSS validators do not).
export const explicitValue = (v) => (/^(yes|true|explicit)$/i.test(String(v)) ? 'true' : 'false');
// itunes:subtitle is capped at 255 characters.
export function subtitle255(s) {
  if (!s || s.length <= 255) return s;
  const cut = s.slice(0, 254);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 200)).replace(/[\s,.;:]+$/, '') + '…';
}
// RSS <author> must be "email (Name)"; commas inside the name break strict parsers.
export const rssAuthor = (a) => (a ? a.replace(/\(([^)]*)\)/, (_, n) => `(${n.replace(/,\s*and\s+/g, ' and ').replace(/,\s*/g, ' and ')})`) : a);
// Escape bare ampersands and drop empty href attributes in show-notes HTML.
export const cleanHtml = (h) => (h ? h.replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;').replace(/<a href="">([\s\S]*?)<\/a>/g, '$1') : h);

// Builds the RSS 2.0 feed. Item GUIDs, pubDates, titles and durations are emitted verbatim
// from the stored episode records; never regenerate them.
export function buildFeed(show, env, episodes, { lastBuildDate } = {}) {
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
  if (show.locked) L.push(`    <podcast:locked owner="${esc(show.owner.email)}">${esc(show.locked)}</podcast:locked>`);
  L.push(`    <itunes:new-feed-url>${esc(self)}</itunes:new-feed-url>`);
  L.push(`    <itunes:type>${esc(show.type)}</itunes:type>`);
  L.push(`    <itunes:summary>${esc(show.summary || show.description)}</itunes:summary>`);
  if (show.subtitle) L.push(`    <itunes:subtitle>${esc(show.subtitle)}</itunes:subtitle>`);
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
    L.push(`      <description>${cdata(cleanHtml(canonicalizeLinks(show, e.descriptionHtml)))}</description>`);
    L.push(`      <pubDate>${esc(e.pubDate)}</pubDate>`);
    if (e.rssAuthor) L.push(`      <author>${esc(rssAuthor(e.rssAuthor))}</author>`);
    L.push(`      <link>${esc(episodeUrl(env, e))}</link>`);
    if (e.contentHtml) L.push(`      <content:encoded>${cdata(cleanHtml(canonicalizeLinks(show, e.contentHtml)))}</content:encoded>`);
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
    L.push('    </item>');
  }
  L.push('  </channel>');
  L.push('</rss>');
  return L.join('\n') + '\n';
}
