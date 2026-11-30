// One-time (idempotent) removal of credits and sponsor reads from STORED notes, now that they render from
// entities (src/notes.js). Used by scripts/strip-entity-notes.mjs; not imported by the Worker.
//
// stripStoredNotes(html, { people, sponsors }) returns { html, log } where html has:
//   - the <h2>Featuring</h2> section replaced by FEATURING_SLOT; any link in it that is not one of the
//     person's credit links (company / org links, organisations listed as people) moved to the top of the
//     episode's Links list, worded as before ("Jared Palmer — <a>Consultancy</a>");
//   - an intro paragraph made only of "Name — Twitter, GitHub, Website" credit lines replaced by the slot;
//   - every stored read of one of the episode's sponsors (titled, untitled, or an <h3> read outside a
//     Sponsors section) removed, with SPONSORS_SLOT where the first one was. Anything else in a Sponsors
//     section (e.g. a conference discount that is not a sponsor) stays.
// people: [{ name, aliases, links: {x, github, website}, profileLinks: [{url, label}] }]
// sponsors: [{ name, url }]
import { h2Sections, sponsorBlocks, matchSponsor, sponsorMentions, isFeaturing, isSponsors, FEATURING_SLOT, SPONSORS_SLOT } from './notes.js';

const text = (h) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const norm = (u) => String(u).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/#]+$/, '').replace(/\/#\/home$/, '');
const CREDIT_LABELS = new Set(['twitter', 'x', 'github', 'website', 'medium', 'codepen']);
const A = /<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;

function findPerson(name, people) {
  const n = name.toLowerCase().replace(/[—–-]\s*$/, '').trim();
  return people.find((p) => [p.name, ...(p.aliases || [])].some((a) => a.toLowerCase() === n)) || null;
}

// One credit line ("Name — <a>Twitter</a>, …"): { person, name, moved: [{href, label}] } or null if it is not a credit line.
function creditLine(lineHtml, people) {
  const i = lineHtml.search(/<a\s/i);
  const name = text(i < 0 ? lineHtml : lineHtml.slice(0, i)).replace(/\s*[—–-]\s*$/, '').trim();
  if (!name) return null;
  const links = [...lineHtml.matchAll(A)].map((m) => ({ href: m[1], label: text(m[2]) }));
  const person = findPerson(name, people);
  if (!person) return { person: null, name, moved: links, whole: true };
  const own = new Set([...Object.values(person.links || {}), ...(person.profileLinks || []).map((l) => l.url)].map(norm));
  const ownLabels = new Set((person.profileLinks || []).map((l) => l.label.toLowerCase()));
  const moved = links.filter((l) => !CREDIT_LABELS.has(l.label.toLowerCase()) && !ownLabels.has(l.label.toLowerCase()) && !own.has(norm(l.href)));
  return { person, name, moved };
}

const movedLi = (c) => `<li>${c.name} — ${c.moved.map((l) => `<a href="${l.href}">${l.label}</a>`).join(', ')}</li>`;

export function stripStoredNotes(html, { people = [], sponsors = [] } = {}) {
  const log = [];
  if (!html || html.includes(FEATURING_SLOT) || html.includes(SPONSORS_SLOT)) return { html, log, already: true };
  const cuts = []; // [start, end, replacement]
  const moved = [];

  // 1. Featuring section: its leading credit lists / credit paragraphs. Anything after them (ep 67's project
  //    lists, ep 85's course plug, the Discord notes of eps 117-123) stays where it is, under the generated list.
  const record = (cs) => {
    for (const c of cs) {
      if (c.moved.length) { moved.push(c); log.push({ kind: c.whole ? 'org_to_links' : 'company_link_to_links', name: c.name, links: c.moved }); }
      else log.push({ kind: 'credit_removed', name: c.name });
    }
  };
  for (const s of h2Sections(html)) {
    if (!isFeaturing(s.title)) continue;
    let at = s.headEnd;
    for (;;) {
      const rest = html.slice(at, s.end);
      const lead = rest.match(/^\s*/)[0].length;
      const el = rest.slice(lead).match(/^<(ul|p)>([\s\S]*?)<\/\1>\n?/i);
      if (!el) break;
      const lines = el[1].toLowerCase() === 'ul'
        ? [...el[2].matchAll(/<li>([\s\S]*?)<\/li>/gi)].map((m) => m[1].replace(/<\/?p>/gi, ''))
        : el[2].split(/<br\s*\/?>\s*/i).filter((l) => l.trim());
      const cs = lines.map((l) => (/^[^<]*\s?[—–-]?\s*<a\s/i.test(l.trim()) ? creditLine(l, people) : null));
      if (!lines.length || !cs.every(Boolean)) break;
      record(cs);
      at += lead + el[0].length;
    }
    if (at === s.headEnd) throw new Error(`Featuring section without credit lines: ${html.slice(s.headEnd, s.headEnd + 120)}`);
    const kept = html.slice(at, s.end);
    if (kept.trim()) log.push({ kind: 'kept_under_featuring', text: kept.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) });
    cuts.push([s.start, at, FEATURING_SLOT]);
  }

  // 2. Intro credit lines (no Featuring heading), e.g. "<p>Vaidehi Joshi — …<br />chantastic — …</p>".
  if (!cuts.length) {
    const first = h2Sections(html)[0];
    const intro = html.slice(0, first ? first.start : html.length);
    for (const m of intro.matchAll(/<p>([\s\S]*?)<\/p>\n?/gi)) {
      const lines = m[1].split(/<br\s*\/?>\s*/i).filter((l) => l.trim());
      const cs = lines.map((l) => (/\s[—–]\s*<a\s/i.test(l) ? creditLine(l, people) : null));
      if (lines.length && cs.every((c) => c && c.person && !c.moved.length)) {
        cuts.push([m.index, m.index + m[0].length, FEATURING_SLOT]);
        for (const c of cs) log.push({ kind: 'intro_credit_removed', name: c.name });
        break;
      }
    }
  }

  // 3. Sponsor reads.
  let sponsorSlotPlaced = false;
  const slot = () => (sponsorSlotPlaced ? '' : ((sponsorSlotPlaced = true), SPONSORS_SLOT));
  for (const s of h2Sections(html)) {
    if (isSponsors(s.title)) {
      // Bare text after a read's last element is not part of the read (ep 114's Amazon Associate disclosure).
      const blocks = sponsorBlocks(html, s).map((b) => {
        const bh = html.slice(b.start, b.end);
        const last = bh.match(/^[\s\S]*<\/(?:p|ul|ol|div|h\d)>\n?/i);
        return last && bh.slice(last[0].length).trim() ? { ...b, end: b.start + last[0].length } : b;
      });
      const drop = blocks.filter((b) => matchSponsor(b, html.slice(b.start, b.end), sponsors)
        && !(b.untitled && sponsorMentions(html.slice(b.start, b.end), sponsors) > 1));
      for (const b of blocks) if (!drop.includes(b)) log.push({ kind: 'kept_in_sponsors_section', name: b.name, text: text(html.slice(b.start, b.end)).slice(0, 100) });
      for (const b of drop) log.push({ kind: 'sponsor_read_removed', name: matchSponsor(b, html.slice(b.start, b.end), sponsors).name });
      if (!drop.length) continue;
      if (drop.length === blocks.length && !html.slice(s.headEnd, blocks[0].start).trim()) cuts.push([s.start, blocks.at(-1).end, slot()]);
      else drop.forEach((b, i) => cuts.push([b.start, b.end, i === 0 ? slot() : '']));
    } else if (!isFeaturing(s.title)) {
      // <h3>Sponsor</h3> reads sitting under another heading (ep 73: after the Links list).
      const body = html.slice(s.headEnd, s.end);
      const heads = [...body.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)];
      heads.forEach((m, i) => {
        const sp = sponsors.find((x) => x.name.toLowerCase() === text(m[1]).toLowerCase());
        if (!sp) return;
        const start = s.headEnd + m.index, end = s.headEnd + (i + 1 < heads.length ? heads[i + 1].index : body.length);
        cuts.push([start, end, slot()]);
        log.push({ kind: 'headless_sponsor_read_removed', name: sp.name, under: s.title });
      });
    }
  }

  let out = html;
  for (const [a, b, r] of cuts.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + r + out.slice(b);

  // 4. Moved company / org links go to the top of the Links list.
  if (moved.length) {
    const links = h2Sections(out).find((s) => /^links\b/i.test(s.title));
    if (!links) {
      // No Links section (ep 52): add one right after the credits, where Links usually follows Featuring.
      const at = out.indexOf(FEATURING_SLOT) + FEATURING_SLOT.length;
      const list = `<h2>Links</h2>\n<ul>\n${moved.map((c) => movedLi(c) + '\n').join('')}</ul>\n`;
      log.push({ kind: 'links_section_added' });
      return { html: out.slice(0, at) + list + out.slice(at), log };
    }
    const ul = out.slice(links.headEnd, links.end).match(/<ul>\n?/i);
    if (!ul) throw new Error('Links section has no list');
    const at = links.headEnd + ul.index + ul[0].length;
    const nl = ul[0].endsWith('\n') ? '\n' : '';
    out = out.slice(0, at) + moved.map((c) => movedLi(c) + nl).join('') + out.slice(at);
  }
  return { html: out, log };
}
