// src/notes.js (one renderer for page + feed notes), src/notes-strip.js (stored notes without credits and
// sponsor reads) and migration 0005 (entity notes groundwork).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { seedSql } from '../scripts/seed.mjs';
import { DatabaseSync } from 'node:sqlite';
import { composeNotes, creditsHtml, h2Sections, notesFromEntities, stripDiscordPromo, FEATURING_SLOT, SPONSORS_SLOT } from '../src/notes.js';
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

test('stored notes carry no credits or sponsor reads, only the slots', () => {
  for (const e of eps) for (const h of [e.contentHtml, e.descriptionHtml]) {
    assert.equal(h2Sections(h).some((s) => /^featuring/i.test(s.title)), false, `episode ${e.number}`);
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

// ---- updated_at triggers (the feed's Last-Modified follows entity edits) ----
function db() {
  const d = new DatabaseSync(':memory:');
  d.exec('PRAGMA foreign_keys = ON;');
  for (const f of readdirSync(new URL('migrations/', root)).filter((f) => f.endsWith('.sql')).sort()) d.exec(readFileSync(new URL(`migrations/${f}`, root), 'utf8'));
  d.exec(seedSql('reactpodcast'));
  return d;
}

test('entity triggers move episodes.updated_at only for episodes that render the changed entity', () => {
  const d = db();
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
