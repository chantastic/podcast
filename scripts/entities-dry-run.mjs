#!/usr/bin/env node
// DRY RUN (writes nothing but the review CSV): what moving credits and sponsor blocks out of the stored notes
// and into entities (docs/entities.md, src/notes.js) would change, episode by episode.
// usage: node scripts/entities-dry-run.mjs <show> [out.csv]   (default data/<show>/entities-review.csv)
// Inputs: data/<show>/episodes.json (same notes as D1), entities.json, entities-overrides.json,
// sponsor-ctas.json (approved). Every row is a change (or a kept exception); unchanged matching links are counted only.
import { readFileSync, writeFileSync } from 'node:fs';
import { h2Sections, sponsorBlocks, matchSponsor, composeNotes, stripEntityBlocks } from '../src/notes.js';
import { trimFeedHtml, FEED_NOTES_MAX } from '../src/feed.js';

const showId = process.argv[2] || 'reactpodcast';
const out = process.argv[3] || `data/${showId}/entities-review.csv`;
const J = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const show = J(`shows/${showId}.json`);
const episodes = J(`data/${showId}/episodes.json`);
const ent = J(`data/${showId}/entities.json`);
const ov = J(`data/${showId}/entities-overrides.json`);
const ctas = J(`data/${showId}/sponsor-ctas.json`).sponsors; // approved Nov 29, 2026; also in entities.json

// Decisions Chan approved for the migration (Nov 29, 2026). Applied in PR B, listed here so the CSV shows them.
const DECIDED = 'Chan 2026-11-29';
const PROFILE_LABELS = new Set(['medium', 'egghead', 'youtube', 'instagram', 'codepen', 'dribbble', 'newsletter', 'writing']);
const COMPANY_LABELS = new Set(['consultancy', 'fix my churn', 'accessible360', 'fullstack react']);
const ROLE_CHANGES = []; // ep 27 Michael Jackson -> host applied in PR B (entities-overrides roleOverrides)
const NOT_SPONSORS = { 31: 'GoFundMe for Gabe (Reactiflux)', 44: 'Manning discount code podreact19', 66: 'React Day Berlin discount code SpecFM' };

const fold = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const people = new Map(ent.people.map((p) => [p.slug, p]));
const bySlugName = new Map();
for (const p of ent.people) { bySlugName.set(fold(p.name), p.slug); for (const a of p.aliases) bySlugName.set(fold(a), p.slug); }
for (const [a, n] of Object.entries(ov.canonicalNames || {})) { const s = bySlugName.get(fold(n)); if (s) bySlugName.set(fold(a), s); }
const notPeople = new Set((ov.notPeople || []).map(fold));
const sponsors = ent.sponsors.map((s) => ({ ...s, ...(ctas[s.slug] || {}) }));
const rel = new Map(), srel = new Map();
for (const r of ent.episodePeople) (rel.get(r.guid) || rel.set(r.guid, []).get(r.guid)).push(r);
for (const r of ent.episodeSponsors) (srel.get(r.guid) || srel.set(r.guid, []).get(r.guid)).push(r);

const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const text = (h) => unesc(h.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const normUrl = (u) => unesc(u).trim().replace(/^https?:\/\/(www\.|mobile\.)?/i, '').replace(/^x\.com\//i, 'twitter.com/').replace(/#.*$/, '').replace(/\/$/, '').toLowerCase();
const kindOf = (u) => (/^https?:\/\/(www\.|mobile\.)?(twitter|x)\.com\/[A-Za-z0-9_]+\/?$/i.test(unesc(u)) ? 'x'
  : /^https?:\/\/(www\.)?github\.com\/[A-Za-z0-9-]+\/?$/i.test(unesc(u)) ? 'github' : null);
const lines = (h) => h.replace(/<(li|br\s*\/?|p|\/p|\/li|ul|\/ul)[^>]*>/gi, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
const CREDIT = /^([^<>—–]{2,60}?)\s*[—–]\s*(.*)$/s;
const A = /<a\s+[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;

const rows = [];
const stats = { episodes: 0, creditLines: 0, linksSame: 0, sponsorBlocks: 0, feedItemsOverCapBefore: 0, feedItemsOverCapAfter: 0, otherContentPreserved: 0 };
const row = (r) => rows.push({ needs_chan: '', decided_by: '', note: '', field: '', before: '', after: '', slug: '', name: '', ...r });
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

for (const e of [...episodes].sort((a, b) => Number(a.number) - Number(b.number))) {
  stats.episodes++;
  const n = Number(e.number), html = e.contentHtml || e.descriptionHtml || '', g = e.guid;
  const relHere = rel.get(g) || [], credited = new Set();
  const secs = h2Sections(html);
  const intro = secs.length ? html.slice(0, secs[0].start) : html;
  const zones = [...secs.filter((s) => /^featuring\b/i.test(s.title)).map((s) => ['Featuring', html.slice(s.headEnd, s.end)]), ['intro', intro]];
  for (const [zone, body] of zones) {
    for (const l of lines(body)) {
      const m = l.match(CREDIT); if (!m) continue;
      const links = [...m[2].matchAll(A)];
      if (!links.length || text(m[2].replace(A, '')).replace(/[\s,.&;|·/]|and/g, '')) continue;
      const name = text(m[1]).replace(/:$/, '');
      if (zone === 'intro' && !links.some(([, u]) => kindOf(u))) continue;
      stats.creditLines++;
      if (zone === 'intro') row({ episode: n, record: 'credit', name, action: 'credit_outside_featuring', note: 'credit line is in the intro, not under a Featuring heading; PR C must remove it explicitly', needs_chan: '' });
      if (notPeople.has(fold(name))) {
        row({ episode: n, record: 'credit', name, action: 'move_to_episode_links', before: links.map(([, u, t]) => `${text(t)}: ${unesc(u)}`).join(' | '), after: 'Links section item', decided_by: DECIDED, note: 'organisation listed under Featuring' });
        continue;
      }
      const slug = bySlugName.get(fold(name));
      if (!slug) { row({ episode: n, record: 'credit', name, action: 'no_entity', needs_chan: 'yes', note: 'credited name matches no person' }); continue; }
      const p = people.get(slug); credited.add(slug);
      if (!relHere.some((r) => r.person === slug)) row({ episode: n, record: 'credit', name, slug, action: 'not_related', needs_chan: 'yes', note: 'credited in notes but no episode_people row' });
      if (name !== p.name) row({ episode: n, record: 'credit', name, slug, field: 'name', before: name, after: p.name, action: 'name_from_entity', decided_by: DECIDED, note: 'Featuring shows the entity display name' });
      const seen = new Set();
      for (const [, u, t] of links) {
        const label = text(t), url = unesc(u), lab = label.toLowerCase();
        let kind = kindOf(url);
        if (!kind && p.links.website && normUrl(p.links.website) === normUrl(url)) kind = 'website';
        if (!kind && lab === 'website') kind = 'website';
        if (kind) {
          seen.add(kind);
          const stored = p.links[kind];
          if (stored && normUrl(stored) === normUrl(url)) {
            if (kind === 'website' && lab !== 'website') row({ episode: n, record: 'link', name: p.name, slug, field: 'website label', before: label, after: 'Website', action: 'label_change', decided_by: DECIDED, note: `${url} is stored as the website; PR B moves Medium URLs to profile links so the label stays "${label}"` });
            else stats.linksSame++;
          } else row({ episode: n, record: 'link', name: p.name, slug, field: kind, before: url, after: stored || '(none)', action: stored ? 'entity_wins' : 'link_missing_in_entity', decided_by: stored ? DECIDED : '', needs_chan: stored ? '' : 'yes' });
        } else if (PROFILE_LABELS.has(lab)) {
          row({ episode: n, record: 'link', name: p.name, slug, field: 'profile', before: `${label}: ${url}`, after: `person_profile_links (${label})`, action: 'profile_link', decided_by: DECIDED });
        } else if (COMPANY_LABELS.has(lab)) {
          row({ episode: n, record: 'link', name: p.name, slug, field: 'company', before: `${label}: ${url}`, after: 'Links section item', action: 'move_to_episode_links', decided_by: DECIDED });
        } else row({ episode: n, record: 'link', name: p.name, slug, before: `${label}: ${url}`, action: 'unclassified_link', needs_chan: 'yes' });
      }
      for (const k of ['x', 'github', 'website']) if (p.links[k] && !seen.has(k)) row({ episode: n, record: 'link', name: p.name, slug, field: k, before: '(not in notes)', after: p.links[k], action: 'link_added', decided_by: DECIDED, note: 'entity link the notes did not show' });
    }
  }
  for (const r of relHere) if (!credited.has(r.person)) row({ episode: n, record: 'credit', name: people.get(r.person).name, slug: r.person, field: r.role, before: '(no credit line)', after: 'generated Featuring entry', action: 'credits_added', decided_by: DECIDED });
  for (const c of ROLE_CHANGES.filter((c) => c.episode === n)) row({ episode: n, record: 'role', name: people.get(c.slug).name, slug: c.slug, field: 'role', before: c.from, after: c.to, action: 'role_change', decided_by: DECIDED });

  // Sponsors
  const spHere = (srel.get(g) || []).map((r) => sponsors.find((s) => s.slug === r.sponsor));
  const found = new Set();
  const spSecs = secs.filter((s) => /^spons[eo]r/i.test(s.title));
  const blocks = [...spSecs.flatMap((s) => sponsorBlocks(html, s).map((b) => ({ ...b, inSection: true }))),
    ...(spSecs.length ? [] : [...html.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)].map((m, i, all) => ({ start: m.index, end: all[i + 1]?.index ?? html.length, name: text(m[1]), inSection: false })))];
  for (const b of blocks) {
    const bh = html.slice(b.start, b.end);
    const s = matchSponsor(b, bh, sponsors);
    if (!s) { if (b.inSection) row({ episode: n, record: 'sponsor', name: b.name, before: text(bh).slice(0, 300), action: 'keep_in_notes', decided_by: NOT_SPONSORS[n] ? DECIDED : '', needs_chan: NOT_SPONSORS[n] ? '' : 'yes', note: NOT_SPONSORS[n] ? `not a sponsor: ${NOT_SPONSORS[n]}` : 'unrecognised block in Sponsors section' }); continue; }
    if (!spHere.some((x) => x.slug === s.slug)) { if (b.inSection) row({ episode: n, record: 'sponsor', name: s.name, slug: s.slug, action: 'not_related', needs_chan: 'yes' }); continue; }
    stats.sponsorBlocks++; found.add(s.slug);
    const url = s.cta_url || s.url;
    row({ episode: n, record: 'sponsor', name: s.name, slug: s.slug, field: 'cta', before: text(bh).replace(new RegExp(`^${s.name}\\s*`, 'i'), '').slice(0, 400), after: `${s.cta} ${url}`, action: 'cta_replaces_read', decided_by: DECIDED, note: `${b.inSection ? '' : 'read has no Sponsors heading (PR C must strip it); '}approved CTA (docs/sponsor-ctas-review.md)` });
  }
  for (const s of spHere) if (!found.has(s.slug)) row({ episode: n, record: 'sponsor', name: s.name, slug: s.slug, before: '(no read in notes)', after: `${s.cta} ${s.cta_url || s.url}`, action: 'cta_added', needs_chan: 'yes' });
  for (const [k, v] of Object.entries(NOT_SPONSORS)) if (Number(k) === n && !rows.some((r) => r.episode === n && r.action === 'keep_in_notes')) row({ episode: n, record: 'sponsor', name: v, action: 'keep_in_notes', decided_by: DECIDED, note: 'not a sponsor; stays as episode text' });

  // Simulated composition (flag on, entities + approved CTAs): everything that is not a credit or sponsor block is untouched.
  const ctx = {
    people: [...relHere].sort((a, b) => a.position - b.position).map((r) => ({ ...people.get(r.person), role: r.role, profileLinks: people.get(r.person).profileLinks || [] })),
    sponsors: spHere,
  };
  const composed = composeNotes({ ...show, notesFromEntities: true }, html, ctx);
  const rest = (h) => text(stripEntityBlocks(h, spHere)).replace(/\s+/g, '');
  if (rest(composed) === rest(html)) stats.otherContentPreserved++;
  else row({ episode: n, record: 'notes', action: 'other_content_changed', needs_chan: 'yes', note: 'composer changed text outside credits/sponsors; investigate before PR C' });
  const page = `https://chantastic.fm/episodes/${e.slug}`;
  if (html.length > FEED_NOTES_MAX) stats.feedItemsOverCapBefore++;
  if (composed.length > FEED_NOTES_MAX) stats.feedItemsOverCapAfter++;
  if (trimFeedHtml(composed, page).length > FEED_NOTES_MAX) row({ episode: n, record: 'feed', action: 'over_feed_cap', needs_chan: 'yes' });
}

const cols = ['episode', 'record', 'action', 'name', 'slug', 'field', 'before', 'after', 'decided_by', 'needs_chan', 'note'];
writeFileSync(out, [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n');
const byAction = rows.reduce((m, r) => ((m[r.action] = (m[r.action] || 0) + 1), m), {});
process.stderr.write(`${out}: ${rows.length} rows\n${JSON.stringify({ ...stats, byAction, needsChan: rows.filter((r) => r.needs_chan).length }, null, 1)}\n`);
