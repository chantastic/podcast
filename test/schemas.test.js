import { describe, test, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { env } from 'cloudflare:workers'; // in-memory D1 built from migrations/ + seed scripts (test/support)
import { schemaValidator, validateRecords, seedRecords } from '../scripts/validate-records.mjs';
import { buildExport } from '../scripts/export-d1.mjs';

// JSON Schemas (schemas/*.schema.json, draft 2020-12) for the records, checked against the seed data, the D1
// built from it, and a sample export of production D1 (test/fixtures/d1/export-sample.json, made with
// `node scripts/export-d1.mjs --sample`). Known data problems are listed in test/fixtures/known-data-errors.json.
const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const sv = schemaValidator();
const known = read('test/fixtures/known-data-errors.json');
const lines = (problems) => problems.map((p) => `${p.record} ${p.key}: ${p.message}`).sort();
const query = async (sql, params = []) => (await env.DB.prepare(sql).bind(...params).all()).results;

describe('schemas', () => {
  const files = readdirSync(new URL('../schemas/', import.meta.url)).filter((f) => f.endsWith('.schema.json'));
  test.each(files)('%s is a valid draft 2020-12 schema with a matching $id', (f) => {
    const s = read(`schemas/${f}`);
    expect(s.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(s.$id).toBe(`https://chantastic.fm/schemas/${f}`);
    expect(sv.ajv.validateSchema(s)).toBe(true);
  });
  test('every record type has a schema', () => {
    for (const n of ['show', 'episode', 'person', 'sponsor', 'appearance', 'sponsorship', 'transcript', 'entities']) expect(sv.get(n), n).toBeTypeOf('function');
  });
});

describe('person records hold durable facts only', () => {
  const ok = { slug: 'ada-lovelace', name: 'Ada Lovelace', aliases: [], links: { x: 'https://x.com/ada', github: 'https://github.com/ada', website: 'https://ada.dev' } };
  test('a person with name, slug, aliases and personal links is valid', () => expect(sv.get('person')(ok)).toBe(true));
  test.each(['employer', 'company', 'worksFor', 'jobTitle', 'title', 'role', 'bio', 'affiliation'])('%s is rejected', (k) => {
    expect(sv.get('person')({ ...ok, [k]: 'Acme' })).toBe(false);
  });
  test('only x, github and website links', () => expect(sv.get('person')({ ...ok, links: { linkedin: 'https://linkedin.com/in/ada' } })).toBe(false));
  test('slugs are lower-case ASCII', () => expect(sv.get('person')({ ...ok, slug: 'tomasz-łakomy' })).toBe(false));
});

describe('transcript records', () => {
  const t = {
    show_id: 'reactpodcast', slug: '18', guid: 'g', assemblyai_id: 'a', speech_model: 'm', text: 'Hi.', audio_duration_seconds: 1,
    segments: [{ start_ms: 0, end_ms: 900, speaker: 'A', speaker_name: 'Michael Chan', text: 'Hi.' }],
    speakers: [{ label: 'A', name: 'Michael Chan', slug: 'michael-chan', talk_time_ms: 900, turns: 1 }],
    speaker_map: { A: 'Michael Chan' }, r2_json_key: 'transcripts/18.json', r2_md_key: 'transcripts/18.md', r2_vtt_key: 'transcripts/18.vtt',
    created_at: '2026-11-29T19:25:28Z', updated_at: '2026-11-29T19:25:28Z',
  };
  test('matches the D1 transcripts row with parsed JSON columns', () => expect(sv.get('transcript')(t)).toBe(true));
  test('speakers carry a person slug (or null)', () => {
    expect(sv.get('transcript')({ ...t, speakers: [{ ...t.speakers[0], slug: null }] })).toBe(true);
    const { slug, ...noSlug } = t.speakers[0];
    expect(sv.get('transcript')({ ...t, speakers: [noSlug] })).toBe(false);
  });
  test('cross-record checks: speaker slugs are people, segment labels are speakers', () => {
    const bad = { ...t, speakers: [{ ...t.speakers[0], slug: 'nobody' }], segments: [{ ...t.segments[0], speaker: 'B' }] };
    expect(lines(validateRecords({ people: [], transcripts: [bad] }, sv))).toEqual([
      'transcript reactpodcast/18: 1 segments use a speaker label not in speakers',
      'transcript reactpodcast/18: speaker A slug nobody is not a person',
    ]);
  });
});

describe('data', () => {
  test('show configs', () => {
    for (const f of readdirSync(new URL('../shows/', import.meta.url)).filter((f) => f.endsWith('.json'))) expect(lines(validateRecords({ shows: [read(`shows/${f}`)] }, sv)), f).toEqual([]);
  });
  test('seed data (shows, episodes.json, entities.json) has only the known problems', () => {
    expect(lines(validateRecords(seedRecords('reactpodcast'), sv))).toEqual(known.seed);
  });
  test('entities.json matches its schema apart from the known person-link problems', () => {
    const ents = read('data/reactpodcast/entities.json');
    const v = sv.get('entities');
    v(ents);
    const slugs = [...new Set((v.errors || []).map((e) => ents.people[Number(e.instancePath.match(/^\/people\/(\d+)\/links\//)?.[1])]?.slug))];
    expect(slugs.every((s) => s && known.seed.some((l) => l.startsWith(`person ${s}:`))), JSON.stringify(v.errors)).toBe(true);
  });
  test('D1 built from the seed exports records with only the known problems', async () => {
    const exp = await buildExport(query);
    expect(exp.episodes).toHaveLength(123);
    expect(lines(validateRecords(exp, sv))).toEqual(known.seed.filter((l) => !l.startsWith('entities ')));
  });
  test('production D1 sample export has only the known problems', () => {
    expect(lines(validateRecords(read('test/fixtures/d1/export-sample.json'), sv))).toEqual(known.d1);
  });
});
