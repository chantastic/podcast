import { esc, cdata } from './xml.js';
import { mediaUrl, episodeUrl, feedUrl, imageUrl, canonicalizeLinks, personImageUrl } from './urls.js';
import { composeNotes, notesFromEntities, h2Sections, isFeaturing, isSponsors } from './notes.js';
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
// feeds/<show>.format.json), max(episode.updatedAt) (D1; entity changes bump it through the updated_at triggers) and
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

// Item itunes:summary / itunes:subtitle: the generated summary (what the description leads with) when the episode
// has one, else the stored summary / subtitle. The subtitle is one line (before the 255-character cap).
export const itemSummary = (e) => String(e?.transcriptSummary || e?.summary || '').trim();
export const itemSubtitle = (e) => String(e?.transcriptSummary || e?.subtitle || e?.summary || '').replace(/\s+/g, ' ').trim();

const personTags = (people = []) => [...people.filter((p) => p.role === 'host'), ...people.filter((p) => p.role === 'guest')];

// Feed item description / content:encoded: the in-player notes. The same HTML is used for both.
// A podcast app shows plain text in a narrow pane and is unreliable with links (Apple Podcasts in particular; a
// written-out https address is what gets linked everywhere), so the feed is not a copy of the episode page:
//   1. the summary and the hand-written intro, then who is in it (names only)
//   2. one written-out address for the episode page, where the links, people and transcript are
//   3. chapters as timestamp lines
//   4. any other section the notes have (News!, Announcements...)
//   5. sponsors, each link written out in full
// The Featuring list and the Links section are on the page only; people reach apps through <podcast:person>.
// Over the 4,000-character cap, the other sections go first, then the intro is trimmed. The page address, chapters
// names and sponsors are never cut.
const joinBlocks = (blocks) => blocks.map((b) => (b || '').replace(/^\s+|\s+$/g, '')).filter(Boolean).join('\n');
const isLinks = (t) => /^(links?|related episodes)\b/i.test(t);
const plain = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim();

export function summaryFeedHtml(summary) {
  const text = String(summary || '').trim();
  return text ? `<p>${esc(text)}</p>` : '';
}

// A stored plain-text summary as paragraphs (blank line = new paragraph).
const paragraphs = (text) => String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, '<br>\n')}</p>`).join('\n');

// Who is in the episode, as plain text: "Guests: A and B" / "Host: C". Names only; their links are on the page.
const listNames = (names) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
export function feedPeopleLine(people = []) {
  const of = (role) => people.filter((p) => p.role === role).map((p) => esc(p.name));
  const guests = of('guest'), hosts = of('host');
  const lines = [guests.length ? `${guests.length > 1 ? 'Guests' : 'Guest'}: ${listNames(guests)}` : '', hosts.length ? `${hosts.length > 1 ? 'Hosts' : 'Host'}: ${listNames(hosts)}` : ''].filter(Boolean);
  return lines.length ? `<p>${lines.join('<br>\n')}</p>` : '';
}

export function feedPageLine(pageUrl, withTranscript) {
  return `<p>${withTranscript ? 'Links, people and transcript' : 'Links and people'}: <a href="${esc(pageUrl)}">${esc(pageUrl)}</a></p>`;
}

// <a href="U">text</a> -> text (U), with U as the visible, linked text. A link whose text is already its address
// just shows the full address.
export function writtenOutLinks(html) {
  const bare = (u) => u.replace(/&amp;/g, '&').replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '').toLowerCase();
  return String(html || '').replace(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (m, url, inner) => {
    if (!/^https?:/i.test(url)) return m;
    const text = plain(inner);
    const link = `<a href="${url}">${url}</a>`;
    return !text || bare(text) === bare(url) ? link : `${inner} (${link})`;
  });
}

// Lists of links in the intro (some notes open with one, with no Links heading) belong on the page too.
function dropLinkLists(html) {
  const src = String(html || '');
  const tag = /<(\/?)(ul|ol)\b[^>]*>/gi;
  let out = '', depth = 0, start = 0, last = 0, m;
  while ((m = tag.exec(src))) {
    if (!m[1]) { if (depth++ === 0) start = m.index; continue; }
    if (depth === 0 || --depth > 0) continue;
    const list = src.slice(start, tag.lastIndex);
    const items = (list.match(/<li\b/gi) || []).length, linked = (list.match(/<li\b[^>]*>\s*(?:<p>\s*)?<a\b/gi) || []).length;
    out += src.slice(last, start) + (items && linked * 2 >= items ? '' : list);
    last = tag.lastIndex;
  }
  return out + src.slice(last);
}

export function feedItemNotes(show, env, episode, html, entities) {
  const pageUrl = episodeUrl(env, episode);
  const composed = html ? cleanHtml(canonicalizeLinks(show, composeNotes(show, html, entities?.get(episode.guid)))) : '';
  const sections = h2Sections(composed);
  const cut = (x) => composed.slice(x.start, x.end);
  const pre = dropLinkLists(composed.slice(0, sections[0] ? sections[0].start : composed.length));
  const sponsors = sections.filter((x) => isSponsors(x.title)).map((x) => writtenOutLinks(cut(x))).join('\n');
  const other = sections.filter((x) => !isFeaturing(x.title) && !isSponsors(x.title) && !isLinks(x.title)).map(cut).join('\n');
  const generated = summaryFeedHtml(episode?.transcriptSummary);
  // The intro written into the notes; without one (and without a generated summary), the episode's stored summary.
  const intro = plain(pre) ? pre : (generated ? '' : paragraphs(episode?.summary));
  const page = feedPageLine(pageUrl, hasTranscript(episode));
  const block = chaptersFeedHtml(episode?.chapters);
  const who = feedPeopleLine(entities?.get(episode.guid)?.people);
  const assemble = (i, o, ch = block) => joinBlocks([generated, i, who, page, ch, o, sponsors]);
  let out = assemble(intro, other);
  if (out.length < FEED_NOTES_MAX) return out;
  out = assemble(intro, '');
  if (out.length < FEED_NOTES_MAX) return out;
  const room = FEED_NOTES_MAX - assemble('', '').length - 8;
  if (room > 200) return assemble(trimFeedHtml(intro, pageUrl, room, { footer: false }), '');
  // Chapters too long for the cap: the podcast:chapters tag still carries them.
  return assemble(trimFeedHtml(intro, pageUrl, Math.max(FEED_NOTES_MAX - assemble('', '', '').length - 2, 2), { footer: false }), '', '');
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
  // What the feed is (Podcasting 2.0 podcast:medium); "podcast" unless the show says otherwise.
  L.push(`    <podcast:medium>${esc(show.medium || 'podcast')}</podcast:medium>`);
  // The show artwork with its real size, so apps can pick it without fetching it first (podcast:image, which
  // replaces podcast:images). Only sizes that exist in R2 are listed; for this show that is the 3000px original.
  if (show.image?.width) L.push(`    <podcast:image href="${esc(showImg)}" width="${show.image.width}" height="${show.image.height}"/>`);
  L.push(`    <itunes:new-feed-url>${esc(self)}</itunes:new-feed-url>`);
  // Ownership proofs, added only while a directory is verifying a claim (show.verify in the show's settings).
  // applePodcasts: the claim token from Apple Podcasts Connect ("Claim existing show"). Hosts write it either as
  // itunes:applepodcastsverify or as podcast:txt; both are emitted. txt: any other directory's code.
  if (show.verify?.applePodcasts) {
    L.push(`    <itunes:applepodcastsverify>${esc(show.verify.applePodcasts)}</itunes:applepodcastsverify>`);
    L.push(`    <podcast:txt purpose="applepodcastsverify">${esc(show.verify.applePodcasts)}</podcast:txt>`);
  }
  for (const code of show.verify?.txt || []) L.push(`    <podcast:txt purpose="verify">${esc(code)}</podcast:txt>`);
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
    // The summary the description leads with (the generated one once the episode has it), so an app that shows
    // itunes:summary or itunes:subtitle does not show older prose. The subtitle is a single line.
    const summary = itemSummary(e), sub = itemSubtitle(e);
    if (summary) L.push(`      <itunes:summary>${esc(summary)}</itunes:summary>`);
    if (sub) L.push(`      <itunes:subtitle>${esc(subtitle255(sub))}</itunes:subtitle>`);
    if (e.keywords) L.push(`      <itunes:keywords>${esc(e.keywords)}</itunes:keywords>`);
    L.push(`      <itunes:explicit>${explicitValue(e.explicit)}</itunes:explicit>`);
    L.push(`      <itunes:episodeType>${esc(e.episodeType)}</itunes:episodeType>`);
    L.push(`      <itunes:episode>${e.number}</itunes:episode>`);
    // Podcasting 2.0 episode number, alongside itunes:episode.
    if (Number.isInteger(e.number)) L.push(`      <podcast:episode>${e.number}</podcast:episode>`);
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
