// Show notes for an episode page and the feed's <description> / <content:encoded>, from ONE place.
//
// Stored notes (episodes.content_html / description_html) still carry their own copy of the "Featuring"
// credits and the sponsor reads. They are moving into entities (docs/entities.md): people + person_links +
// person_profile_links for credits, sponsors.cta for sponsor blocks, so a name or link is changed once.
//
// Until a show sets `notesFromEntities: true` (shows/<id>.json), composeNotes returns the stored HTML
// unchanged, so pages and feed are byte-identical to the stored notes. With the flag on it:
//   1. removes the stored <h2>Featuring</h2> section and every stored sponsor block whose sponsor has a CTA,
//   2. inserts a generated Featuring list (guests by position, then hosts) before the first <h2>,
//   3. appends a generated Sponsors section (one normalized CTA per sponsor).
// The feed then applies its usual cleanHtml / canonicalizeLinks / 4,000-character trim to the result.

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
const isFeaturing = (t) => /^featuring\b/i.test(t);
const isSponsors = (t) => /^spons[eo]r/i.test(t);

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

export const sponsorMentions = (blockHtml, sponsors) => sponsors.filter((s) => { const h = hostOf(s.url); return (h && blockHtml.includes(h)) || namedIn(blockHtml, s); }).length;

export function creditsHtml(people) {
  if (!people?.length) return '';
  const ordered = [...people.filter((p) => p.role !== 'host'), ...people.filter((p) => p.role === 'host')];
  const li = ordered.map((p) => {
    const links = [
      ...LINK_ORDER.filter((k) => p.links?.[k]).map((k) => `<a href="${esc(p.links[k])}">${linkLabel(k, p.links[k])}</a>`),
      ...(p.profileLinks || []).map((l) => `<a href="${esc(l.url)}">${esc(l.label)}</a>`),
    ];
    return `<li>${esc(p.name)}${links.length ? ` — ${links.join(', ')}` : ''}</li>`;
  });
  return `<h2>Featuring</h2>\n<ul>\n${li.join('\n')}\n</ul>\n`;
}

const linkText = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
export function sponsorCtaHtml(s) {
  const url = s.cta_url || s.ctaUrl || s.url;
  return `<h3>${esc(s.name)}</h3>\n<p>${esc(s.cta)}${url ? ` <a href="${esc(url)}">${esc(linkText(url))}</a>` : ''}</p>\n`;
}

// Stored notes with the Featuring section and the blocks of `ctaSponsors` removed.
export function stripEntityBlocks(html, ctaSponsors = []) {
  const cuts = [];
  for (const s of h2Sections(html)) {
    if (isFeaturing(s.title)) cuts.push([s.start, s.end]);
    else if (isSponsors(s.title)) {
      const blocks = sponsorBlocks(html, s);
      // An untitled block that mentions more than one sponsor is never dropped (it would take the others with it).
      const drop = blocks.filter((b) => matchSponsor(b, html.slice(b.start, b.end), ctaSponsors)
        && !(b.untitled && sponsorMentions(html.slice(b.start, b.end), ctaSponsors) > 1));
      if (drop.length && drop.length === blocks.length && !html.slice(s.headEnd, blocks[0].start).trim()) cuts.push([s.start, s.end]);
      else for (const b of drop) cuts.push([b.start, b.end]);
    }
  }
  let out = html;
  for (const [a, b] of cuts.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + out.slice(b);
  return out;
}

// people: [{ name, role, links: {x, github, website}, profileLinks: [{url, label}] }] in position order.
// sponsors: [{ name, url, cta, cta_url }]; only sponsors with a cta are rendered from the entity.
export function composeNotes(show, html, { people = [], sponsors = [] } = {}) {
  if (!html || !notesFromEntities(show)) return html;
  const withCta = sponsors.filter((s) => s.cta);
  let body = stripEntityBlocks(html, withCta);
  const blocks = withCta.map(sponsorCtaHtml).join('');
  // A stored Sponsors section that still has reads (sponsors without a CTA) takes the generated blocks.
  const kept = h2Sections(body).find((s) => isSponsors(s.title));
  if (kept && blocks) body = body.slice(0, kept.end).replace(/\s+$/, '') + '\n' + blocks.replace(/\n$/, '') + body.slice(kept.end);
  const credits = creditsHtml(people);
  const first = h2Sections(body)[0];
  const at = first ? first.start : body.length;
  const head = body.slice(0, at), tail = body.slice(at);
  const sep = head && !/\n$/.test(head) && credits ? '\n' : '';
  const sponsorSection = withCta.length && !kept ? `<h2>Sponsors</h2>\n${blocks}` : '';
  return rtrimNl(head + sep + credits + tail) + (sponsorSection ? `\n${sponsorSection}` : '');
}
const rtrimNl = (s) => s.replace(/\s+$/, '');
