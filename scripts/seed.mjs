// SQL that loads data/<show>/entities.json and episodes.json into D1. Entities go first: the updated_at triggers
// touch episodes on entity inserts, and seeding entities first keeps episodes.updated_at at the column default.
//
//   node scripts/seed.mjs <show> [entities|episodes] [--replace] > seed.sql
//
// D1 is the source of truth once seeded. Entities: by default rows that already exist are left alone (edits made in
// D1 win) and only missing people/sponsors/links/relations are added; --replace makes the JSON win (names, links,
// urls, and this show's episode relations). Slugs are never changed. Episodes are upserted whole.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const load = (show, file) => JSON.parse(readFileSync(new URL(`data/${show}/${file}`, root), 'utf8'));

const q = (v) => {
  if (v == null) return 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (Number.isInteger(v)) return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
};

export function entitiesSql(show, { replace = false } = {}) {
  const d = load(show, 'entities.json');
  const upd = (cols) => (replace ? `DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}` : 'DO NOTHING');
  const out = [];
  for (const p of d.people) {
    out.push(`INSERT INTO people (slug, name) VALUES (${q(p.slug)}, ${q(p.name)}) ON CONFLICT (slug) ${upd(['name'])};`);
    for (const a of p.aliases) {
      out.push(`INSERT INTO person_aliases (alias, person_slug) VALUES (${q(a)}, ${q(p.slug)}) ON CONFLICT DO NOTHING;`);
      const kind = p.aliasKinds?.[a];
      if (kind) out.push(`UPDATE person_aliases SET kind = ${q(kind)} WHERE alias = ${q(a)} AND person_slug = ${q(p.slug)}${replace ? '' : ' AND kind IS NULL'};`);
    }
    const img = p.image || {};
    const ex = (p.photoExclude || []).join(',') || null;
    if (p.image || ex) {
      out.push(`UPDATE people SET image_key = ${q(img.key)}, image_source = ${q(img.source)}, image_exclude = ${q(ex)} `
        + `WHERE slug = ${q(p.slug)}${replace ? '' : ' AND image_key IS NULL AND image_exclude IS NULL'};`);
    }
    for (const [kind, url] of Object.entries(p.links)) {
      out.push(`INSERT INTO person_links (person_slug, kind, url) VALUES (${q(p.slug)}, ${q(kind)}, ${q(url)}) ON CONFLICT (person_slug, kind) ${upd(['url'])};`);
    }
    (p.profileLinks || []).forEach((l, i) => out.push(`INSERT INTO person_profile_links (person_slug, url, label, position) VALUES (${q(p.slug)}, ${q(l.url)}, ${q(l.label)}, ${i}) `
      + `ON CONFLICT (person_slug, url) ${upd(['label', 'position'])};`));
  }
  for (const s of d.sponsors) {
    out.push(`INSERT INTO sponsors (slug, name, url, cta, cta_url) VALUES (${q(s.slug)}, ${q(s.name)}, ${q(s.url)}, ${q(s.cta)}, ${q(s.cta_url)}) `
      + `ON CONFLICT (slug) ${upd(['name', 'url', 'cta', 'cta_url'])};`);
  }
  if (replace) out.push(`DELETE FROM episode_people WHERE show_id = ${q(show)};`, `DELETE FROM episode_sponsors WHERE show_id = ${q(show)};`);
  for (const r of d.episodePeople) {
    out.push(`INSERT INTO episode_people (show_id, episode_guid, person_slug, role, position) VALUES (${q(show)}, ${q(r.guid)}, ${q(r.person)}, ${q(r.role)}, ${r.position}) ON CONFLICT DO NOTHING;`);
  }
  for (const r of d.episodeSponsors) {
    out.push(`INSERT INTO episode_sponsors (show_id, episode_guid, sponsor_slug, position) VALUES (${q(show)}, ${q(r.guid)}, ${q(r.sponsor)}, ${r.position}) ON CONFLICT DO NOTHING;`);
  }
  for (const r of d.episodeTerms || []) {
    out.push(`INSERT INTO episode_terms (show_id, episode_guid, term) VALUES (${q(show)}, ${q(r.guid)}, ${q(r.term)}) ON CONFLICT DO NOTHING;`);
  }
  return out.join('\n') + '\n';
}

// episodes.json (camelCase) -> D1 columns.
const EPISODE_COLS = {
  number: 'number', guid: 'guid', guid_is_permalink: 'guidIsPermaLink', title: 'title', itunes_title: 'itunesTitle',
  pub_date: 'pubDate', published_at: 'publishedAt', duration: 'duration', duration_seconds: 'durationSeconds',
  episode_type: 'episodeType', explicit: 'explicit', author: 'author', rss_author: 'rssAuthor', summary: 'summary',
  subtitle: 'subtitle', keywords: 'keywords', description_html: 'descriptionHtml', content_html: 'contentHtml',
  audio_key: 'audioKey', audio_bytes: 'audioBytes', audio_type: 'audioType', image_key: 'imageKey', slug: 'slug',
  legacy_token: 'legacyToken',
};

export function episodesSql(show) {
  const cols = ['show_id', ...Object.keys(EPISODE_COLS)].join(',');
  return load(show, 'episodes.json')
    .map((e) => `INSERT OR REPLACE INTO episodes (${cols}) VALUES (${[q(show), ...Object.values(EPISODE_COLS).map((k) => q(e[k]))].join(',')});`)
    .join('\n') + '\n';
}

export const seedSql = (show) => entitiesSql(show) + episodesSql(show);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [show, part] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!show) throw new Error('usage: node scripts/seed.mjs <show> [entities|episodes] [--replace]');
  const replace = process.argv.includes('--replace');
  process.stdout.write(part === 'entities' ? entitiesSql(show, { replace }) : part === 'episodes' ? episodesSql(show) : entitiesSql(show, { replace }) + episodesSql(show));
}
