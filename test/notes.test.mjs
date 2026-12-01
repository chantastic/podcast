// src/notes.js (one renderer for page + feed notes), src/notes-strip.js (stored notes without credits and
// sponsor reads) and migration 0005 (entity notes groundwork).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { composeNotes, creditsHtml, h2Sections, notesFromEntities, stripDiscordPromo, FEATURING_SLOT, SPONSORS_SLOT } from '../src/notes.js';
import { stripStoredNotes } from '../src/notes-strip.js';
import { buildFeed, FEED_NOTES_MAX } from '../src/feed.js';

const root = new URL('../', import.meta.url);
const J = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const show = J('shows/reactpodcast.json');
const env = show.environments.production;
const eps = J('data/reactpodcast/episodes.json').map((e) => ({ ...e, number: Number(e.number), audioBytes: Number(e.audioBytes), guidIsPermaLink: e.guidIsPermaLink === 'True' || e.guidIsPermaLink === true }));
const ent = J('data/reactpodcast/entities.json');
const ctas = J('data/reactpodcast/sponsor-ctas.json').sponsors;
const people = new Map(ent.people.map((p) => [p.slug, p]));
const ctx = (e) => ({
  people: ent.episodePeople.filter((r) => r.guid === e.guid).sort((a, b) => a.position - b.position).map((r) => ({ ...people.get(r.person), role: r.role })),
  sponsors: ent.episodeSponsors.filter((r) => r.guid === e.guid).map((r) => ent.sponsors.find((x) => x.slug === r.sponsor)),
});
const off = { ...show, notesFromEntities: false };
const byNum = (n) => eps.find((e) => e.number === n);
const page = (n) => composeNotes(show, byNum(n).contentHtml, ctx(byNum(n)));
const count = (s, re) => (s.match(re) || []).length;

test('the show renders notes from entities', () => assert.equal(notesFromEntities(show), true));

test('with the flag off, composeNotes returns the stored notes byte for byte, except the Discord promo is stripped', () => {
  for (const e of eps) for (const h of [e.contentHtml, e.descriptionHtml]) assert.equal(composeNotes(off, h, ctx(e)), stripDiscordPromo(h), `episode ${e.number}`);
  for (const h of [null, undefined, '']) assert.equal(composeNotes(show, h, ctx(eps[0])), h);
});

test('stored notes carry no credits or sponsor reads (strip-entity-notes.mjs has run; it is idempotent)', () => {
  for (const e of eps) for (const h of [e.contentHtml, e.descriptionHtml]) {
    assert.equal(h2Sections(h).some((s) => /^featuring/i.test(s.title)), false, `episode ${e.number}`);
    const r = stripStoredNotes(h, ctx(e));
    assert.equal(r.html, h, `episode ${e.number}`);
    for (const s of ctx(e).sponsors) assert.doesNotMatch(h, new RegExp(`<h3>${s.name}</h3>`), `episode ${e.number} ${s.name}`);
  }
  assert.equal(eps.filter((e) => e.contentHtml.includes(FEATURING_SLOT)).length, 121); // 99 and 107 never had credits
});

test('rendered notes: credits from entities, guests before hosts, everything else kept, no slot left behind', () => {
  const out = page(1);
  assert.equal(h2Sections(out).filter((s) => s.title === 'Featuring').length, 1);
  assert.match(out, /<li>Nicolas Gallagher — <a href="https:\/\/twitter\.com\/necolas">Twitter<\/a>, <a href="https:\/\/github\.com\/necolas">GitHub<\/a>/);
  assert.ok(out.indexOf('Nicolas Gallagher —') < out.indexOf('Michael Jackson —'), 'guests before hosts');
  assert.ok(out.includes(byNum(1).contentHtml.slice(byNum(1).contentHtml.indexOf('<h2>Links</h2>')).trim()), 'Links unchanged');
  for (const e of eps) {
    const o = composeNotes(show, e.contentHtml, ctx(e));
    assert.ok(!o.includes(FEATURING_SLOT) && !o.includes(SPONSORS_SLOT), `episode ${e.number}`);
    assert.equal(count(o, /<h2>Featuring<\/h2>/g), 1, `episode ${e.number} has one credits list`);
    assert.ok(count(o, /<h2>Spons/g) <= 1, `episode ${e.number}`);
  }
});

test('a name or link edited on the entity changes every episode that credits the person', () => {
  for (const n of [25, 74, 108, 123]) {
    const c = ctx(byNum(n)); c.people = c.people.map((p) => (p.slug === 'chantastic' ? { ...p, name: 'Chan', links: { ...p.links, website: 'https://example.com' } } : p));
    const out = composeNotes(show, byNum(n).contentHtml, c);
    assert.match(out, /<li>Chan — .*<a href="https:\/\/example\.com">Website<\/a>/, `episode ${n}`);
    assert.doesNotMatch(out, /chan\.dev[^"]*">Website/);
  }
});

test('profile links (egghead, …) are not in episode credits', () => {
  const credits = (n) => { const o = page(n); const s = h2Sections(o).find((x) => x.title === 'Featuring'); return o.slice(s.start, s.end); };
  for (const n of [30, 52, 79, 81, 86, 87, 88, 89, 93]) assert.doesNotMatch(credits(n), /egghead\.io\/instructors|cracked\.com|newsletter\.fullstackreact|instagram\.com\/thugdebugger|youtube\.com\/user\/Baconbrix|dribbble/, `episode ${n}`);
  assert.equal(creditsHtml([{ name: 'A', role: 'guest', links: {}, profileLinks: [{ url: 'https://egghead.io/a', label: 'egghead' }] }]), '<h2>Featuring</h2>\n<ul>\n<li>A</li>\n</ul>\n');
});

test('sponsor reads become one normalized CTA each; non-sponsor promos and other content stay', () => {
  const out = page(123);
  assert.equal(count(out, /<h2>Sponsors<\/h2>/g), 1);
  assert.ok(out.includes(`<h3>Retool</h3>\n<p>${ctas.retool.cta.replace(/&/g, '&amp;')} <a href="https://retool.com/reactpodcast">retool.com/reactpodcast</a></p>`));
  assert.doesNotMatch(out, /Get 30% off for 6 months/);
  assert.doesNotMatch(out, /<h3>Discord<\/h3>/);
  assert.doesNotMatch(out, /discord\.gg\/dx7ZWCy/);
  assert.doesNotMatch(out, /Listeners of React Podcast are chatting on Discord/);
  assert.match(out, /Cassidy Williams/);
  const rdb = page(66);
  assert.equal(count(rdb, /<h2>Spons/g), 1);
  assert.ok(rdb.indexOf('<h3>Toptal</h3>') < rdb.indexOf('Get 15% off React Day Berlin'), 'CTAs where the reads were, the React Day Berlin offer after them');
  assert.match(rdb, /discount code &quot;SpecFM&quot;/);
  assert.match(page(44), /<h2>Manning Discount for React<\/h2>[\s\S]*podreact19/);
  const e73 = page(73);
  assert.equal(count(e73, /<h3>G2i<\/h3>/g), 1);
  assert.ok(e73.indexOf('<h2>Links</h2>') < e73.indexOf('<h2>Sponsors</h2>'));
  assert.doesNotMatch(e73, /We Vet, You Get Hired/);
  const e108 = page(108);
  assert.ok(e108.startsWith('<h2>Featuring</h2>'), 'intro credit lines replaced by the generated list');
  assert.equal(count(e108, /vaidehijoshi">Twitter/g), 1);
});

test('company and organisation links moved from the credits into Links', () => {
  const inLinks = (n, re) => { const o = page(n); const s = h2Sections(o).find((x) => x.title === 'Links'); assert.match(o.slice(s.start, s.end), re, `episode ${n}`); };
  inLinks(29, /<li>Jared Palmer — <a href="https:\/\/palmer\.net">Consultancy<\/a><\/li>/);
  inLinks(41, /palmer\.net/);
  inLinks(49, /<li>Level Up Tutorials — <a href="https:\/\/twitter\.com\/leveluptuts">Twitter<\/a>/);
  inLinks(50, /CodeNewbie[\s\S]*Codeland/);
  inLinks(52, /fullstackreact\.com\/">Fullstack React/);
  inLinks(54, /accessible360\.com/);
  inLinks(63, /fixmychurn\.com/);
  inLinks(91, /<li>chromatic — <a href="https:\/\/twitter\.com\/chromaui">Twitter<\/a>, <a href="https:\/\/chromatic\.com">Website<\/a>, <a href="https:\/\/blog\.hichroma\.com">Blog<\/a><\/li>/);
});

test('content that sat under Featuring stays, after the generated list', () => {
  for (const [n, s] of [[67, "<h3>Swizec's projects</h3>"], [85, '<h3>React Suspense Course</h3>']]) {
    const o = page(n);
    assert.ok(o.indexOf('<h2>Featuring</h2>') < o.indexOf(s) && o.indexOf(s) < (o.indexOf('<h2>Links</h2>') + 1 || Infinity), `episode ${n}`);
  }
});

test('the show-wide Discord promo is stripped from page notes; a Links-section Discord link is kept', () => {
  for (const n of [116, 117, 118, 119, 120, 121, 122, 123]) {
    const o = page(n);
    assert.doesNotMatch(o, /<h3>Discord<\/h3>/, `episode ${n} promo heading`);
    assert.doesNotMatch(o, /discord\.gg\/dx7ZWCy/, `episode ${n} invite`);
    assert.doesNotMatch(o, /Listeners of React Podcast are chatting on Discord/, `episode ${n} chatting copy`);
    assert.doesNotMatch(o, /Join the discussion(?: in)? Discord/, `episode ${n} join copy`);
  }
  const e117 = page(117);
  assert.match(e117, /<a href="https:\/\/discord\.com\/invite\/jjSYEQd">Discord<\/a>/);
  for (const [n, re] of [
    [38, /React discord server/],
    [87, /on Discord/],
    [93, /Party Corgi Network/],
    [104, /Foam Discord/],
    [111, /Party Corgi Network Discord/],
    [112, /KCD Discord/],
    [113, /DIM Discord/],
  ]) assert.match(page(n), re, `episode ${n} keeps its Links Discord mention`);
});

test('stripStoredNotes: credits, company links, sponsor reads; other content and non-sponsors stay', () => {
  const pp = [{ name: 'Ann', aliases: [], links: { x: 'https://twitter.com/ann' } }, { name: 'chantastic', aliases: ['Michael Chan'], links: { website: 'https://chan.dev' } }];
  const sp = [{ name: 'Acme', url: 'https://acme.dev' }];
  const html = '<p>Intro.</p>\n<h2>Featuring</h2>\n<ul>\n<li>Ann — <a href="https://twitter.com/ann">Twitter</a>, <a href="https://co.dev">Co</a></li>\n<li>Michael Chan — <a href="https://chan.dev/blog">Website</a></li>\n</ul>\n<h3>Extra</h3>\n<p>Keep.</p>\n'
    + '<h2>Links</h2>\n<ul>\n<li><a href="https://x.dev">x</a></li>\n</ul>\n<h2>Sponsors</h2>\n<h3>Acme</h3>\n<p>Buy <a href="https://acme.dev/?utm=1">Acme</a>.</p>\n<h3>Conf discount</h3>\n<p>Code X.</p>\n';
  const r = stripStoredNotes(html, { people: pp, sponsors: sp });
  assert.equal(r.html, `<p>Intro.</p>\n${FEATURING_SLOT}<h3>Extra</h3>\n<p>Keep.</p>\n<h2>Links</h2>\n<ul>\n<li>Ann — <a href="https://co.dev">Co</a></li>\n<li><a href="https://x.dev">x</a></li>\n</ul>\n<h2>Sponsors</h2>\n${SPONSORS_SLOT}<h3>Conf discount</h3>\n<p>Code X.</p>\n`);
  assert.equal(stripStoredNotes(r.html, { people: pp, sponsors: sp }).html, r.html, 'idempotent');
  const out = composeNotes(show, r.html, { people: pp.map((p, i) => ({ ...p, role: i ? 'host' : 'guest' })), sponsors: [{ ...sp[0], cta: 'Acme ships.' }] });
  assert.equal(out, '<p>Intro.</p>\n<h2>Featuring</h2>\n<ul>\n<li>Ann — <a href="https://twitter.com/ann">Twitter</a></li>\n<li>chantastic — <a href="https://chan.dev">Website</a></li>\n</ul>\n<h3>Extra</h3>\n<p>Keep.</p>\n'
    + '<h2>Links</h2>\n<ul>\n<li>Ann — <a href="https://co.dev">Co</a></li>\n<li><a href="https://x.dev">x</a></li>\n</ul>\n<h2>Sponsors</h2>\n<h3>Acme</h3>\n<p>Acme ships. <a href="https://acme.dev">acme.dev</a></p>\n<h3>Conf discount</h3>\n<p>Code X.</p>');
});

test('the feed keeps 123 items, the same GUIDs, and notes under 4,000 characters', () => {
  const entities = new Map(eps.map((e) => [e.guid, ctx(e)]));
  const xml = buildFeed(show, env, eps, { lastBuildDate: show.feedUpdatedAt, entities });
  const guids = (x) => [...x.matchAll(/<guid[^>]*>([^<]+)<\/guid>/g)].map((m) => m[1]);
  assert.equal(guids(xml).length, 123);
  assert.deepEqual(guids(xml), guids(buildFeed(off, env, eps, { lastBuildDate: show.feedUpdatedAt })));
  for (const m of xml.matchAll(/<(description|content:encoded)><!\[CDATA\[([\s\S]*?)\]\]><\/\1>/g)) assert.ok(m[2].length <= FEED_NOTES_MAX, `${m[1]} ${m[2].length}`);
  assert.doesNotMatch(xml, /<!--(featuring|sponsors)-->/);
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
  const entitiesSql = seed('seed-entities.py').split('\n').filter((l) => (upTo >= '0006' || !l.startsWith('UPDATE people SET image_')) && (upTo >= '0007' || !l.startsWith('UPDATE person_aliases SET kind'))).join('\n');
  if (upTo >= '0005') d.exec(entitiesSql);
  else {
    // A pre-0005 database: today's entities minus what only exists from 0005 on (profile links, sponsor CTAs).
    d.exec(entitiesSql.split('\n').filter((l) => !l.startsWith('INSERT INTO person_profile_links') && !l.startsWith('INSERT INTO episode_terms'))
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

test('0006 only adds nullable people.image_* columns', () => {
  const sql = readFileSync(new URL('migrations/0006_person_images.sql', root), 'utf8').replace(/--.*$/gm, '');
  const stmts = sql.split(';').map((x) => x.trim()).filter(Boolean);
  assert.deepEqual(stmts, ['ALTER TABLE people ADD COLUMN image_key TEXT', 'ALTER TABLE people ADD COLUMN image_source TEXT', 'ALTER TABLE people ADD COLUMN image_exclude TEXT']);
});

test('0007 is additive: a nullable person_aliases.kind and the transcript_versions table, no triggers', () => {
  const sql = readFileSync(new URL('migrations/0007_transcript_versions.sql', root), 'utf8').replace(/--.*$/gm, '');
  const stmts = sql.split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.ok(stmts.every((x) => /^(ALTER TABLE person_aliases ADD COLUMN kind TEXT CHECK|CREATE TABLE IF NOT EXISTS transcript_versions|CREATE (UNIQUE )?INDEX IF NOT EXISTS transcript_versions_)/.test(x)), stmts.join('\n'));
  assert.ok(!/\b(TRIGGER|UPDATE|DELETE|DROP|INSERT)\b/i.test(sql));
  // seeding fills kinds; a pre-0007 seed skips them; every row and column that existed before is unchanged
  const before = db('0006~'), after = db('0007~');
  const tables = ['episodes', 'people', 'person_links', 'episode_people', 'sponsors', 'episode_sponsors', 'transcripts'];
  assert.deepEqual(dump(after, tables), dump(before, tables));
  assert.deepEqual(after.prepare("SELECT alias, kind FROM person_aliases WHERE person_slug IN ('emma-bostian', 'phani-raju') ORDER BY alias").all().map((r) => ({ ...r })), [{ alias: 'Emma Wedekind', kind: 'former_name' }, { alias: 'Rajuyn', kind: 'typo' }]);
});

test('0008 added transcripts.hand_edited and hand_edit_note (removed again by 0009)', () => {
  const sql = readFileSync(new URL('migrations/0008_transcripts_hand_edited.sql', root), 'utf8').replace(/--.*$/gm, '');
  const stmts = sql.split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(stmts, ['ALTER TABLE transcripts ADD COLUMN hand_edited INTEGER NOT NULL DEFAULT 0 CHECK (hand_edited IN (0, 1))', 'ALTER TABLE transcripts ADD COLUMN hand_edit_note TEXT']);
});

test('0009 drops only the hand-edited columns and adds the workflow tables; every other row and column is unchanged', () => {
  const sql = readFileSync(new URL('migrations/0009_transcript_workflow.sql', root), 'utf8').replace(/--.*$/gm, '');
  const stmts = sql.split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(stmts.filter((x) => !/^CREATE (TABLE|(UNIQUE )?INDEX) IF NOT EXISTS transcript_(fixes|stale|corrections)/.test(x)), ['ALTER TABLE transcripts DROP COLUMN hand_edited', 'ALTER TABLE transcripts DROP COLUMN hand_edit_note']);
  assert.ok(!/\b(TRIGGER|UPDATE|DELETE|INSERT)\b/i.test(sql));
  const before = db('0008~'), after = db('0009~');
  before.exec("UPDATE transcripts SET hand_edited = 0"); // (none seeded here; the 48 live flags are dropped with the column)
  const strip = (d) => d.prepare('SELECT * FROM transcripts').all().map(({ hand_edited, hand_edit_note, ...r }) => JSON.stringify(r)).sort();
  assert.deepEqual(strip(after), strip(before));
  const others = OLD.filter((t) => t !== 'transcripts').concat(['transcript_versions', 'episode_terms']);
  assert.deepEqual(dump(after, others), dump(before, others));
  assert.ok(!after.prepare('PRAGMA table_info(transcripts)').all().some((c) => /hand_edit/.test(c.name)));
});
