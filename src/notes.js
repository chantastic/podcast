// Show notes for an episode page and the feed's <description> / <content:encoded>, from ONE place.
//
// Credits ("Featuring") and sponsor reads live in entities (docs/entities.md): people + person_links for
// credits, sponsors.cta for sponsor blocks, so a name or link is changed once. The stored notes
// (episodes.content_html / description_html) no longer carry them; scripts/strip-entity-notes.mjs removed
// them and left two slots where they were:
//   <!--featuring-->  where the Featuring list goes (else: before the first <h2>),
//   <!--sponsors-->   where the sponsor blocks go (else: appended as a Sponsors section).
//
// Until a show sets `notesFromEntities: true` (shows/<id>.json), composeNotes returns the stored HTML
// unchanged. With the flag on it fills the slots with a generated Featuring list (guests by position, then
// hosts; Twitter / GitHub / Website only, profile links stay on person pages) and one normalized CTA per
// sponsor. Notes without slots get the list before their first <h2> and the sponsors at the end (nothing
// stored is ever removed at render time; scripts/strip-entity-notes.mjs --check guards that notes are stripped).
// The feed then applies its usual cleanHtml / canonicalizeLinks / 4,000-character trim to the result.
import { safeUrl } from './sanitize.js';

export const FEATURING_SLOT = '<!--featuring-->';
export const SPONSORS_SLOT = '<!--sponsors-->';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const H2 = /<h2[^>]*>([\s\S]*?)<\/h2>/gi;
const text = (h) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();

// Link text per kind. One map, so relabelling (e.g. "Twitter" → "X") is one edit.
export const LINK_LABELS = { x: 'Twitter', github: 'GitHub', website: 'Website' };
export const LINK_ORDER = ['x', 'github', 'website'];
// A personal site hosted on a profile service keeps that service's name as its link text (as the notes had it).
const WEBSITE_HOST_LABELS = { 'medium.com': 'Medium', 'codepen.io': 'CodePen' };
export function linkLabel(kind, url) {
  if (kind === 'website') { const h = hostOf(url); if (h && WEBSITE_HOST_LABELS[h]) return WEBSITE_HOST_LABELS[h]; }
  return LINK_LABELS[kind];
}

export const notesFromEntities = (show) => show?.notesFromEntities === true;

// [{ start, end, title }] for every <h2> section: from the heading to the next <h2> (or the end).
export function h2Sections(html) {
  const marks = [...html.matchAll(H2)].map((m) => ({ start: m.index, headEnd: m.index + m[0].length, title: text(m[1]) }));
  return marks.map((m, i) => ({ ...m, end: i + 1 < marks.length ? marks[i + 1].start : html.length }));
}
export const isFeaturing = (t) => /^featuring\b/i.test(t);
export const isSponsors = (t) => /^spons[eo]r/i.test(t);

// <h3>Name</h3>… blocks inside a Sponsors section: [{ start, end, name }] (offsets into html).
export function sponsorBlocks(html, section) {
  const body = html.slice(section.headEnd, section.end);
  const heads = [...body.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)];
  // Older episodes put a single read straight under the heading (no <h3>): the whole section body is one block,
  // named by its first link or bold text.
  if (!heads.length) {
    if (!body.trim()) return [];
    const m = body.match(/<a[^>]*>([\s\S]*?)<\/a>|<strong>([\s\S]*?)<\/strong>/i);
    return [{ start: section.headEnd, end: section.end, name: m ? text(m[1] || m[2] || '') : '', untitled: true }];
  }
  return heads.map((m, i) => ({
    start: section.headEnd + m.index,
    end: section.headEnd + (i + 1 < heads.length ? heads[i + 1].index : body.length),
    name: text(m[1]),
  }));
}

// Matches a stored sponsor block to a sponsor entity by name (case-insensitive) or by a link to its url host.
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return null; } };
export function matchSponsor(block, blockHtml, sponsors) {
  const n = block.name.toLowerCase();
  return sponsors.find((s) => s.name.toLowerCase() === n)
    || sponsors.find((s) => { const h = hostOf(s.url); return h && blockHtml.includes(h); })
    || (block.untitled ? sponsors.find((s) => namedIn(blockHtml, s)) : null) || null;
}
const namedIn = (blockHtml, s) => new RegExp(`\\b${s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text(blockHtml));

export const namedInText = namedIn;
export const sponsorMentions = (blockHtml, sponsors) => sponsors.filter((s) => { const h = hostOf(s.url); return (h && blockHtml.includes(h)) || namedIn(blockHtml, s); }).length;

export function creditsHtml(people) {
  if (!people?.length) return '';
  const ordered = [...people.filter((p) => p.role !== 'host'), ...people.filter((p) => p.role === 'host')];
  const li = ordered.map((p) => {
    // Profile links (egghead, YouTube, …) are shown on the person page only, not in every episode's credits.
    const links = LINK_ORDER.filter((k) => p.links?.[k] && safeUrl(p.links[k])).map((k) => `<a href="${esc(p.links[k])}">${linkLabel(k, p.links[k])}</a>`);
    return `<li>${esc(p.name)}${links.length ? ` — ${links.join(', ')}` : ''}</li>`;
  });
  return `<h2>Featuring</h2>\n<ul>\n${li.join('\n')}\n</ul>\n`;
}

// The same credits for the episode page: a face, the name linked to the person's page, their role, their links.
// The feed keeps the plain list above (apps strip or mangle images in descriptions; people's photos reach apps
// through <podcast:person img>). imageUrl: (person) => absolute photo URL or null. personHref: (person) => path.
export function faceHtml(p, imageUrl, size = 56) {
  const src = imageUrl?.(p);
  return src ? `<img src="${esc(src)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async">` : `<span aria-hidden="true">${esc((p.name || '?').trim()[0].toUpperCase())}</span>`;
}
export function creditsCardsHtml(people, { imageUrl, personHref } = {}) {
  if (!people?.length) return '';
  const ordered = [...people.filter((p) => p.role !== 'host'), ...people.filter((p) => p.role === 'host')];
  const li = ordered.map((p) => {
    const links = LINK_ORDER.filter((k) => p.links?.[k] && safeUrl(p.links[k])).map((k) => `<a href="${esc(p.links[k])}">${linkLabel(k, p.links[k])}</a>`);
    const href = personHref?.(p);
    const name = href ? `<a class="name" href="${esc(href)}">${esc(p.name)}</a>` : `<span class="name">${esc(p.name)}</span>`;
    const face = href ? `<a class="face" href="${esc(href)}" tabindex="-1" aria-hidden="true">${faceHtml(p, imageUrl)}</a>` : `<span class="face">${faceHtml(p, imageUrl)}</span>`;
    return `<li>${face}<div>${name}<span class="meta">${p.role === 'host' ? 'Host' : 'Guest'}${links.length ? ` · ${links.join(' · ')}` : ''}</span></div></li>`;
  });
  return `<h2>Featuring</h2>\n<ul class="people">\n${li.join('\n')}\n</ul>\n`;
}

const linkText = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
export function sponsorCtaHtml(s) {
  const raw = s.cta_url || s.ctaUrl || s.url;
  const url = raw && safeUrl(raw) ? raw : null; // stored links are data: never render a javascript: or data: URL
  return `<h3>${esc(s.name)}</h3>\n<p>${esc(s.cta)}${url ? ` <a href="${esc(url)}">${esc(linkText(url))}</a>` : ''}</p>\n`;
}

// people: [{ name, role, links: {x, github, website} }] in position order.
// sponsors: [{ name, url, cta, cta_url }]; only sponsors with a cta are rendered from the entity.
// The page lists a guest's other episodes itself (episodeRelated in ./entities.js). A hand-written list item in the
// notes that links to one of those same episodes would say it twice, so it is left out of the page. Only list items
// whose first link is this show's own /episodes/<number> (a relative link, or one of `origins`; run after
// canonicalizeLinks so old hostnames already point here). The stored notes, and the feed, are not changed.
export function dropRelatedLinks(html, related = [], origins = []) {
  const numbers = new Set(related.flatMap((g) => g.episodes.map((e) => String(e.number))));
  if (!html || !numbers.size) return html;
  const own = origins.filter(Boolean).map((o) => o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const item = new RegExp(`[ \\t]*<li>\\s*<a href="(?:${own || '(?!)'})?/episodes/(\\d+)/?(?:[?#][^"]*)?"[^>]*>[\\s\\S]*?</li>\\s*?\\n?`, 'g');
  return html.replace(item, (li, n) => (numbers.has(n) ? '' : li));
}

// The imported Simplecast notes for episodes 116–123 include a show-wide Discord promo
// (<h3>Discord</h3> … discord.gg/dx7ZWCy / "Listeners of React Podcast are chatting…").
// Strip it at render time (page and feed) so the stored records stay untouched and a
// genuine Discord link in a Links section is left alone.
const DISCORD_PROMO_HEAD = /<h3\b[^>]*>\s*Discord\s*<\/h3>/i;
const DISCORD_PROMO_MARK = /discord\.gg\/dx7ZWCy|Listeners of React Podcast are chatting on Discord/i;
const DISCORD_PROMO_END = /<h[23]\b|<!--(?:featuring|sponsors)-->/i;

export function stripDiscordPromo(html) {
  if (!html) return html;
  let out = '';
  let i = 0;
  let changed = false;
  while (i < html.length) {
    const m = html.slice(i).match(DISCORD_PROMO_HEAD);
    if (!m) {
      out += html.slice(i);
      break;
    }
    const start = i + m.index;
    const afterHead = start + m[0].length;
    const endRel = html.slice(afterHead).search(DISCORD_PROMO_END);
    const end = endRel < 0 ? html.length : afterHead + endRel;
    const block = html.slice(start, end);
    if (!DISCORD_PROMO_MARK.test(block)) {
      out += html.slice(i, end);
    } else {
      out += html.slice(i, start).replace(/[ \t]+$/, '');
      changed = true;
    }
    i = end;
  }
  return changed ? out : html;
}

// credits: how the Featuring list is drawn (default: the plain list; the episode page passes cards).
export function composeNotes(show, html, { people = [], sponsors = [] } = {}, { credits = creditsHtml } = {}) {
  if (!html) return html;
  const stripped = stripDiscordPromo(html);
  if (!notesFromEntities(show)) return stripped;
  return fillSlots(stripped, people, sponsors.filter((s) => s.cta), credits);
}
const rtrimNl = (s) => s.replace(/\s+$/, '');

function fillSlots(html, people, withCta, drawCredits = creditsHtml) {
  const blocks = withCta.map(sponsorCtaHtml).join('');
  let out = html;
  const si = out.indexOf(SPONSORS_SLOT);
  if (si >= 0) {
    const inSection = h2Sections(out).some((s) => isSponsors(s.title) && s.start < si && si < s.end);
    out = out.slice(0, si) + (blocks ? (inSection ? blocks : `<h2>Sponsors</h2>\n${blocks}`) : '') + out.slice(si + SPONSORS_SLOT.length);
  } else if (blocks) {
    const kept = h2Sections(out).find((s) => isSponsors(s.title));
    out = kept ? out.slice(0, kept.end).replace(/\s+$/, '') + '\n' + blocks + out.slice(kept.end)
      : rtrimNl(out) + `\n<h2>Sponsors</h2>\n${blocks}`;
  }
  const credits = drawCredits(people);
  const fi = out.indexOf(FEATURING_SLOT);
  if (fi >= 0) out = out.slice(0, fi) + credits + out.slice(fi + FEATURING_SLOT.length);
  else if (credits) {
    const first = h2Sections(out)[0];
    const at = first ? first.start : out.length;
    const head = out.slice(0, at);
    out = head + (head && !/\n$/.test(head) ? '\n' : '') + credits + out.slice(at);
  }
  return rtrimNl(out);
}
