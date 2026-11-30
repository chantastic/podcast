// src/notes.js (one renderer for page + feed notes) and migration 0005 (entity notes groundwork).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { composeNotes, stripEntityBlocks, creditsHtml, h2Sections, notesFromEntities } from '../src/notes.js';
import { buildFeed, FEED_NOTES_MAX } from '../src/feed.js';

const root = new URL('../', import.meta.url);
const J = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const show = J('shows/reactpodcast.json');
const env = show.environments.production;
const eps = J('data/reactpodcast/episodes.json').map((e) => ({ ...e, number: Number(e.number), audioBytes: Number(e.audioBytes), guidIsPermaLink: e.guidIsPermaLink === 'True' || e.guidIsPermaLink === true }));
const ent = J('data/reactpodcast/entities.json');
const ctas = J('data/reactpodcast/sponsor-ctas.json').sponsors;
const people = new Map(ent.people.map((p) => [p.slug, p]));
const noCta = ({ cta, cta_url, ...s }) => s;
const ctx = (e, withCtas = true) => ({
  people: ent.episodePeople.filter((r) => r.guid === e.guid).sort((a, b) => a.position - b.position).map((r) => ({ ...people.get(r.person), role: r.role, profileLinks: people.get(r.person).profileLinks || [] })),
  sponsors: ent.episodeSponsors.filter((r) => r.guid === e.guid).map((r) => { const s = ent.sponsors.find((x) => x.slug === r.sponsor); return withCtas ? s : noCta(s); }),
});
const on = { ...show, notesFromEntities: true };
const byNum = (n) => eps.find((e) => e.number === n);
const text = (h) => h.replace(/<[^>]+>/g, '').replace(/\s+/g, '');

test('notes are rendered from stored HTML until the show opts in', () => assert.equal(notesFromEntities(show), false));

test('with the flag off, composeNotes returns the stored notes byte for byte (all episodes, both fields)', () => {
  for (const e of eps) for (const h of [e.contentHtml, e.descriptionHtml]) assert.equal(composeNotes(show, h, ctx(e)), h, `episode ${e.number}`);
  for (const h of [null, undefined, '']) assert.equal(composeNotes(on, h, ctx(eps[0])), h);
});

test('with the flag on, the Featuring list comes from entities and everything else is kept', () => {
  const e = byNum(1);
  const out = composeNotes(on, e.contentHtml, ctx(e));
  assert.equal(h2Sections(out).filter((s) => s.title === 'Featuring').length, 1);
  assert.match(out, /<li>Nicolas Gallagher — <a href="https:\/\/twitter\.com\/necolas">Twitter<\/a>, <a href="https:\/\/github\.com\/necolas">GitHub<\/a>/);
  assert.ok(out.indexOf('Nicolas Gallagher —') < out.indexOf('Michael Jackson —'), 'guests before hosts');
  const links = e.contentHtml.slice(e.contentHtml.indexOf('<h2>Links</h2>')).trim();
  assert.ok(out.includes(links), 'Links section unchanged');
  assert.ok(out.startsWith(e.contentHtml.slice(0, e.contentHtml.indexOf('<h2>'))), 'intro unchanged');
});

test('a name or link edited on the entity changes every episode that credits the person', () => {
  const edited = (e) => { const c = ctx(e); c.people = c.people.map((p) => (p.slug === 'chantastic' ? { ...p, name: 'Chan', links: { ...p.links, website: 'https://example.com' } } : p)); return c; };
  for (const n of [25, 74, 123]) {
    const out = composeNotes(on, byNum(n).contentHtml, edited(byNum(n)));
    assert.match(out, /<li>Chan — .*<a href="https:\/\/example\.com">Website<\/a>/, `episode ${n}`);
    assert.doesNotMatch(out, /chan\.dev\/blog/);
  }
});

test('stripping credits and sponsor blocks never touches other content', () => {
  for (const e of eps) {
    const c = ctx(e);
    const stripped = stripEntityBlocks(e.contentHtml, c.sponsors);
    assert.equal(h2Sections(stripped).some((s) => /^featuring/i.test(s.title)), false, `episode ${e.number}`);
    for (const s of h2Sections(e.contentHtml).filter((s) => !/^(featuring|spons)/i.test(s.title))) {
      assert.ok(stripped.includes(e.contentHtml.slice(s.start, s.end).trim()), `episode ${e.number} keeps "${s.title}"`);
    }
  }
});

test('sponsor blocks become one normalized CTA each; non-sponsor promos stay', () => {
  const e = byNum(123);
  const out = composeNotes(on, e.contentHtml, ctx(e));
  assert.equal((out.match(/<h2>Sponsors<\/h2>/g) || []).length, 1);
  assert.ok(out.includes(`<h3>Retool</h3>\n<p>${ctas.retool.cta.replace(/&/g, '&amp;')} <a href="https://retool.com/reactpodcast">retool.com/reactpodcast</a></p>`));
  assert.doesNotMatch(out, /Get 30% off for 6 months/);
  const rdb = composeNotes(on, byNum(66).contentHtml, ctx(byNum(66)));
  assert.equal((rdb.match(/<h2>Spons/g) || []).length, 1);
  assert.match(rdb, /React Day Berlin/);
  assert.match(rdb, /<h3>Infinite Red<\/h3>\n<p>In over your head/);
  // No CTA yet: the stored read stays.
  const noCta = composeNotes(on, e.contentHtml, ctx(e, false));
  assert.match(noCta, /Get 30% off for 6 months/);
});

test('with the flag on the feed keeps 123 items, the same GUIDs, and notes under 4,000 characters', () => {
  const entities = new Map(eps.map((e) => [e.guid, ctx(e)]));
  const xml = buildFeed(on, env, eps, { lastBuildDate: show.feedUpdatedAt, entities });
  const before = buildFeed(show, env, eps, { lastBuildDate: show.feedUpdatedAt });
  const guids = (x) => [...x.matchAll(/<guid[^>]*>([^<]+)<\/guid>/g)].map((m) => m[1]);
  assert.deepEqual(guids(xml), guids(before));
  for (const m of xml.matchAll(/<(description|content:encoded)><!\[CDATA\[([\s\S]*?)\]\]><\/\1>/g)) assert.ok(m[2].length <= FEED_NOTES_MAX, `${m[1]} ${m[2].length}`);
  assert.equal(buildFeed(show, env, eps, { lastBuildDate: show.feedUpdatedAt, entities }), before, 'flag off ignores entities');
});

test('creditsHtml escapes names and links', () => {
  assert.equal(creditsHtml([{ name: 'A <b>&', role: 'guest', links: { website: 'https://a.dev/?x="1"' } }]),
    '<h2>Featuring</h2>\n<ul>\n<li>A &lt;b&gt;&amp; — <a href="https://a.dev/?x=&quot;1&quot;">Website</a></li>\n</ul>\n');
});

// ---- migration 0005 ----
const migrations = readdirSync(new URL('migrations/', root)).filter((f) => f.endsWith('.sql')).sort();
const sql0005 = readFileSync(new URL('migrations/0005_entity_notes.sql', root), 'utf8');
const seed = (s) => execFileSync('python3', [`scripts/${s}`, 'reactpodcast'], { cwd: new URL('.', root), encoding: 'utf8', maxBuffer: 1 << 28 });
function db(upTo) {
  const d = new DatabaseSync(':memory:');
  d.exec('PRAGMA foreign_keys = ON;');
  for (const f of migrations.filter((f) => f <= upTo)) d.exec(readFileSync(new URL(`migrations/${f}`, root), 'utf8'));
  if (upTo >= '0005') d.exec(seed('seed-entities.py'));
  else {
    // A pre-0005 database: today's entities minus what only exists from 0005 on (profile links, sponsor CTAs).
    d.exec(seed('seed-entities.py').split('\n').filter((l) => !l.startsWith('INSERT INTO person_profile_links'))
      .map((l) => l.replace(/^INSERT INTO sponsors \(slug, name, url, cta, cta_url\) VALUES \(('(?:[^']|'')*'), ('(?:[^']|'')*'), ('(?:[^']|'')*'|NULL), .*$/, 'INSERT INTO sponsors (slug, name, url) VALUES ($1, $2, $3);')).join('\n'));
  }
  d.exec(seed('seed-d1.py'));
  return d;
}
const dump = (d, tables) => Object.fromEntries(tables.map((t) => [t, JSON.stringify(d.prepare(`SELECT * FROM ${t}`).all().map((r) => JSON.stringify(r)).sort())]));
const OLD = ['episodes', 'people', 'person_aliases', 'person_links', 'episode_people', 'sponsors', 'episode_sponsors', 'transcripts'];

test('0005 is purely additive: only CREATE TABLE, ADD COLUMN and CREATE TRIGGER', () => {
  const stmts = sql0005.replace(/--.*$/gm, '').replace(/BEGIN[\s\S]*?END;/g, 'BEGIN END;').split(';').map((s) => s.trim()).filter((s) => s && s !== 'END');
  for (const s of stmts) assert.match(s, /^(CREATE TABLE IF NOT EXISTS|ALTER TABLE \w+ ADD COLUMN \w+ TEXT$|CREATE TRIGGER IF NOT EXISTS)/, s);
  // Trigger bodies only ever touch episodes.updated_at.
  for (const body of sql0005.matchAll(/BEGIN([\s\S]*?)END;/g)) assert.match(body[1].trim(), /^UPDATE episodes SET updated_at = strftime\('%Y-%m-%dT%H:%M:%SZ', 'now'\)\s+WHERE [^;]+;$/);
});

test('applying 0005 to a seeded 0004 database changes no existing row or column', () => {
  const d = db('0004_episode_updated_at.sql');
  const before = dump(d, OLD);
  const cols = (t) => d.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  const colsBefore = Object.fromEntries(OLD.map((t) => [t, cols(t)]));
  d.exec(sql0005);
  for (const t of OLD) {
    if (t === 'sponsors') {
      assert.deepEqual(cols(t), [...colsBefore[t], 'cta', 'cta_url']);
      assert.equal(JSON.stringify(d.prepare('SELECT slug, name, url FROM sponsors').all().map((r) => JSON.stringify(r)).sort()), before[t]);
      assert.equal(d.prepare('SELECT COUNT(*) n FROM sponsors WHERE cta IS NOT NULL OR cta_url IS NOT NULL').get().n, 0);
    } else {
      assert.deepEqual(cols(t), colsBefore[t], t);
      assert.equal(dump(d, [t])[t], before[t], t);
    }
  }
});

test('0005 triggers move episodes.updated_at only for episodes that render the changed entity', () => {
  const d = db('0005_entity_notes.sql');
  const stamp = '2000-01-01T00:00:00Z';
  // Only rows that differ: setting updated_at to its current value lets episodes_touch_updated_at (0004) stamp "now".
  const reset = () => d.exec(`UPDATE episodes SET updated_at = '${stamp}' WHERE updated_at <> '${stamp}'`);
  reset();
  const touched = () => d.prepare(`SELECT number FROM episodes WHERE updated_at <> '${stamp}' ORDER BY number`).all().map((r) => r.number);
  const expectNums = (sql) => d.prepare(sql).all().map((r) => r.number);

  d.prepare("UPDATE person_links SET url = 'https://example.com' WHERE person_slug = 'kent-c-dodds' AND kind = 'website'").run();
  assert.deepEqual(touched(), expectNums("SELECT e.number FROM episodes e JOIN episode_people ep ON ep.episode_guid = e.guid WHERE ep.person_slug = 'kent-c-dodds' ORDER BY 1"));
  reset();
  d.prepare("UPDATE people SET name = 'Kent' WHERE slug = 'kent-c-dodds'").run();
  assert.ok(touched().length >= 1); reset();
  d.prepare("INSERT INTO person_profile_links (person_slug, url, label) VALUES ('kent-c-dodds', 'https://egghead.io/kent', 'egghead')").run();
  assert.ok(touched().length >= 1); reset();
  d.prepare("UPDATE sponsors SET cta = 'Pitch.' WHERE slug = 'retool'").run();
  assert.deepEqual(touched(), expectNums("SELECT e.number FROM episodes e JOIN episode_sponsors es ON es.episode_guid = e.guid WHERE es.sponsor_slug = 'retool' ORDER BY 1"));
  reset();
  const g = d.prepare('SELECT guid FROM episodes WHERE number = 74').get().guid;
  d.prepare("INSERT INTO episode_people (show_id, episode_guid, person_slug, role, position) VALUES ('reactpodcast', ?, 'kent-c-dodds', 'guest', 9)").run(g);
  assert.deepEqual(touched(), [74]); reset();
  d.prepare("DELETE FROM episode_people WHERE episode_guid = ? AND person_slug = 'kent-c-dodds'").run(g);
  assert.deepEqual(touched(), [74]); reset();
  d.prepare("UPDATE people SET name = 'Nobody' WHERE slug = 'kent-c-dodds'").run();
  assert.equal(d.prepare("SELECT COUNT(*) n FROM episodes WHERE number = 74 AND updated_at <> ?").get(stamp).n, 0);
});
