#!/usr/bin/env node
// Exports the D1 records (episodes, people, sponsors, appearances, sponsorships, transcripts) as one JSON object
// in the shapes schemas/*.schema.json describe: people are assembled from people + person_aliases + person_links,
// and the transcripts JSON text columns are parsed.
// usage: node scripts/export-d1.mjs [--local] [--sample] > export.json
//   --sample  shortens long text (HTML, transcript text and segments) so the export can be committed as a fixture
//   then:     node scripts/validate-records.mjs export.json
import { execFileSync } from 'node:child_process';

const SQL = {
  episodes: 'SELECT * FROM episodes ORDER BY show_id, published_at',
  people: 'SELECT slug, name FROM people ORDER BY slug',
  aliases: 'SELECT alias, person_slug FROM person_aliases ORDER BY person_slug, alias',
  links: 'SELECT person_slug, kind, url FROM person_links ORDER BY person_slug, kind',
  sponsors: 'SELECT slug, name, url FROM sponsors ORDER BY slug',
  appearances: 'SELECT show_id, episode_guid, person_slug, role, position FROM episode_people ORDER BY show_id, episode_guid, position',
  sponsorships: 'SELECT show_id, episode_guid, sponsor_slug, position FROM episode_sponsors ORDER BY show_id, episode_guid, position',
  transcriptKeys: 'SELECT show_id, slug FROM transcripts ORDER BY show_id, CAST(slug AS INTEGER), slug',
};

// query(sql, params) -> rows (async)
export async function buildExport(query, { sample = false } = {}) {
  const cut = (s, n) => (sample && typeof s === 'string' && s.length > n ? s.slice(0, n) : s);
  const episodes = (await query(SQL.episodes)).map((e) => ({ ...e, ...Object.fromEntries(['description_html', 'content_html', 'transcript_html', 'summary', 'subtitle'].map((k) => [k, cut(e[k], 120)])) }));
  const aliases = await query(SQL.aliases), links = await query(SQL.links);
  const people = (await query(SQL.people)).map((p) => ({
    slug: p.slug, name: p.name,
    aliases: aliases.filter((a) => a.person_slug === p.slug).map((a) => a.alias),
    links: Object.fromEntries(links.filter((l) => l.person_slug === p.slug).map((l) => [l.kind, l.url])),
  }));
  const transcripts = [];
  const hasTranscripts = (await query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'transcripts'")).length > 0;
  const keys = hasTranscripts ? await query(SQL.transcriptKeys) : [];
  for (let i = 0; i < keys.length; i += 10) { // a few rows per query: rows carry the full transcript
    const batch = keys.slice(i, i + 10);
    const rows = await query(`SELECT * FROM transcripts WHERE ${batch.map(() => '(show_id = ? AND slug = ?)').join(' OR ')}`, batch.flatMap((k) => [k.show_id, k.slug]));
    for (const k of batch) {
      const r = rows.find((x) => x.show_id === k.show_id && x.slug === k.slug);
      const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return s; } }; // invalid JSON stays a string and fails the schema
      const segments = parse(r.segments);
      transcripts.push({ ...r, text: cut(r.text, 300), segments: sample && Array.isArray(segments) ? [...segments.slice(0, 3), ...segments.slice(-1)].map((s) => ({ ...s, text: cut(s.text, 120) })) : segments, speakers: parse(r.speakers), speaker_map: parse(r.speaker_map), ...('chapters' in r ? { chapters: parse(r.chapters), topics: parse(r.topics) } : {}) });
    }
  }
  return { exportedAt: new Date().toISOString(), sample, episodes, people, sponsors: await query(SQL.sponsors), appearances: await query(SQL.appearances), sponsorships: await query(SQL.sponsorships), transcripts };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const where = args.includes('--local') ? '--local' : '--remote';
  const lit = (v) => (typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
  const query = async (sql, params = []) => {
    let i = 0;
    const command = sql.replace(/\?/g, () => lit(params[i++]));
    const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'podcast-host', where, '--json', '--command', command], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
    return JSON.parse(out)[0].results;
  };
  const exp = await buildExport(query, { sample: args.includes('--sample') });
  process.stdout.write(JSON.stringify(exp, null, args.includes('--sample') ? 1 : 0) + '\n');
}
