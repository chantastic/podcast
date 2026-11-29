#!/usr/bin/env node
// Validates podcast records against schemas/*.schema.json (JSON Schema draft 2020-12) plus the cross-record
// rules a schema cannot express (references between records, values that must agree).
// usage: node scripts/validate-records.mjs <export.json>     (an export from scripts/export-d1.mjs)
//        node scripts/validate-records.mjs --seed <show-id>  (shows/<id>.json + data/<id>/*.json)
// Prints one line per problem and exits 1 if there are any.
import { readFileSync, readdirSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const root = new URL('../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));

export function schemaValidator() {
  const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
  addFormats(ajv);
  for (const f of readdirSync(new URL('schemas/', root)).filter((f) => f.endsWith('.schema.json'))) ajv.addSchema(read(`schemas/${f}`));
  const get = (name) => ajv.getSchema(`https://chantastic.fm/schemas/${name}.schema.json`);
  return { ajv, get };
}

const fmt = (e) => `${e.instancePath || '/'} ${e.message}${e.params?.additionalProperty ? ` (${e.params.additionalProperty})` : ''}${e.params?.allowedValues ? ` ${JSON.stringify(e.params.allowedValues)}` : ''}`;

// seed-d1.py column mapping: camelCase episodes.json -> D1 row
const snake = (k) => (k === 'guidIsPermaLink' ? 'guid_is_permalink' : k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()));
export const episodeRowFromSeed = (showId, e) => ({ show_id: showId, ...Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'source').map(([k, v]) => [snake(k), k === 'guidIsPermaLink' ? (v ? 1 : 0) : v])) });

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const rfc2822ToIso = (s) => {
  const m = s.match(/^\w{3}, (\d{2}) (\w{3}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-]\d{4}|GMT)$/);
  if (!m) return null;
  const off = m[7] === 'GMT' ? 0 : (m[7][0] === '-' ? -1 : 1) * (Number(m[7].slice(1, 3)) * 60 + Number(m[7].slice(3)));
  return new Date(Date.UTC(m[3], MONTHS.indexOf(m[2]), m[1], m[4], m[5], m[6]) - off * 60000).toISOString().replace('.000Z', 'Z');
};
const hms = (s) => s.split(':').reduce((a, b) => a * 60 + Number(b), 0);

// records: { shows?, episodes?, people?, sponsors?, appearances?, sponsorships?, transcripts? } (arrays)
export function validateRecords(records, { get } = schemaValidator()) {
  const problems = [];
  const add = (record, key, message) => problems.push({ record, key: String(key), message });
  const check = (name, rows = [], keyOf) => rows.forEach((r) => { const v = get(name); if (!v(r)) v.errors.forEach((e) => add(name, keyOf(r), fmt(e))); });
  check('show', records.shows, (r) => r.id);
  check('episode', records.episodes, (r) => `${r.show_id}/${r.slug}`);
  check('person', records.people, (r) => r.slug);
  check('sponsor', records.sponsors, (r) => r.slug);
  check('appearance', records.appearances, (r) => `${r.show_id}/${r.episode_guid}/${r.person_slug}`);
  check('sponsorship', records.sponsorships, (r) => `${r.show_id}/${r.episode_guid}/${r.sponsor_slug}`);
  check('transcript', records.transcripts, (r) => `${r.show_id}/${r.slug}`);

  // cross-record rules
  const eps = new Map((records.episodes || []).map((e) => [`${e.show_id}\u0000${e.guid}`, e]));
  const people = new Set((records.people || []).map((p) => p.slug));
  const sponsors = new Set((records.sponsors || []).map((s) => s.slug));
  const seen = new Map();
  for (const e of records.episodes || []) {
    const k = `${e.show_id}/${e.slug}`;
    for (const [what, id] of [['slug', e.slug], ['number', e.number]]) {
      const u = `${e.show_id}/${what}/${id}`;
      if (seen.has(u)) add('episode', k, `duplicate ${what} ${id} (also ${seen.get(u)})`); else seen.set(u, e.guid);
    }
    if (typeof e.pub_date === 'string' && rfc2822ToIso(e.pub_date) && rfc2822ToIso(e.pub_date) !== e.published_at) add('episode', k, `published_at ${e.published_at} != pub_date ${e.pub_date} (${rfc2822ToIso(e.pub_date)})`);
    if (typeof e.duration === 'string' && hms(e.duration) !== e.duration_seconds) add('episode', k, `duration_seconds ${e.duration_seconds} != duration ${e.duration}`);
  }
  for (const p of records.people || []) {
    const w = p.links?.website;
    if (w && /^https?:\/\/(www\.|mobile\.)?(twitter\.com|x\.com|github\.com)\//.test(w)) add('person', p.slug, `links.website ${w} is an X/GitHub profile (misfiled link)`);
  }
  const aliasOwner = new Map();
  for (const p of records.people || []) for (const a of p.aliases || []) {
    const n = a.toLowerCase();
    if (aliasOwner.has(n) && aliasOwner.get(n) !== p.slug) add('person', p.slug, `alias "${a}" also belongs to ${aliasOwner.get(n)}`);
    aliasOwner.set(n, p.slug);
  }
  const ep = (r) => eps.get(`${r.show_id}\u0000${r.episode_guid ?? r.guid}`);
  if (records.episodes) {
    for (const r of records.appearances || []) {
      const k = `${r.show_id}/${r.episode_guid}/${r.person_slug}`;
      if (!ep(r)) add('appearance', k, 'episode_guid is not an episode');
      if (records.people && !people.has(r.person_slug)) add('appearance', k, 'person_slug is not a person');
    }
    for (const r of records.sponsorships || []) {
      const k = `${r.show_id}/${r.episode_guid}/${r.sponsor_slug}`;
      if (!ep(r)) add('sponsorship', k, 'episode_guid is not an episode');
      if (records.sponsors && !sponsors.has(r.sponsor_slug)) add('sponsorship', k, 'sponsor_slug is not a sponsor');
    }
  }
  for (const t of records.transcripts || []) {
    const k = `${t.show_id}/${t.slug}`;
    const e = records.episodes && ep(t);
    if (records.episodes && !e) add('transcript', k, 'guid is not an episode');
    else if (e && e.slug !== t.slug) add('transcript', k, `slug ${t.slug} != episode slug ${e.slug}`);
    if (!Array.isArray(t.speakers) || !Array.isArray(t.segments)) continue;
    const labels = new Map(t.speakers.map((s) => [s.label, s]));
    for (const s of t.speakers) if (s.slug && records.people && !people.has(s.slug)) add('transcript', k, `speaker ${s.label} slug ${s.slug} is not a person`);
    const badSeg = t.segments.filter((s) => !labels.has(s.speaker)).length;
    if (badSeg) add('transcript', k, `${badSeg} segments use a speaker label not in speakers`);
    const wrongName = t.segments.filter((s) => labels.has(s.speaker) && labels.get(s.speaker).name !== s.speaker_name).length;
    if (wrongName) add('transcript', k, `${wrongName} segments have a speaker_name that differs from speakers`);
    const backwards = t.segments.filter((s) => s.end_ms < s.start_ms).length;
    if (backwards) add('transcript', k, `${backwards} segments end before they start`);
    if (t.speaker_map) for (const [l, n] of Object.entries(t.speaker_map)) if (labels.has(l) && labels.get(l).name !== n) add('transcript', k, `speaker_map ${l}=${n} but speakers says ${labels.get(l).name}`);
  }
  return problems;
}

export function seedRecords(showId) {
  const ents = read(`data/${showId}/entities.json`);
  return {
    shows: [read(`shows/${showId}.json`)],
    episodes: read(`data/${showId}/episodes.json`).map((e) => episodeRowFromSeed(showId, e)),
    people: ents.people,
    sponsors: ents.sponsors,
    appearances: ents.episodePeople.map((r) => ({ show_id: showId, episode_guid: r.guid, person_slug: r.person, role: r.role, position: r.position })),
    sponsorships: ents.episodeSponsors.map((r) => ({ show_id: showId, episode_guid: r.guid, sponsor_slug: r.sponsor, position: r.position })),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [a, b] = process.argv.slice(2);
  const sv = schemaValidator();
  let problems;
  if (a === '--seed') {
    const ent = sv.get('entities');
    problems = validateRecords(seedRecords(b), sv);
    if (!ent(read(`data/${b}/entities.json`))) ent.errors.forEach((e) => problems.push({ record: 'entities', key: b, message: fmt(e) }));
  } else problems = validateRecords(JSON.parse(readFileSync(a, 'utf8')), sv);
  for (const p of problems) console.log(`${p.record} ${p.key}: ${p.message}`);
  console.log(`${problems.length} problem${problems.length === 1 ? '' : 's'}`);
  process.exit(problems.length ? 1 : 0);
}
