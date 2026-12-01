// Chapters and topics on the page, in structured data and in the feed (src/chapters.js). Episodes without them are
// untouched everywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chaptersHtml, chaptersFeedHtml, renderChaptersJson, topicsLd, chaptersLd, usableChapters } from '../src/chapters.js';
import { buildFeed, FEED_NOTES_MAX } from '../src/feed.js';
import { entitiesFromJson } from '../src/entities-json.js';
import { episodeLd } from '../src/structured-data.js';

const show = JSON.parse(readFileSync(new URL('../shows/reactpodcast.json', import.meta.url)));
const eps = JSON.parse(readFileSync(new URL('../data/reactpodcast/episodes.json', import.meta.url)));
const env = { ...show.environments.production, name: 'production' };
const entities = entitiesFromJson(JSON.parse(readFileSync(new URL('../data/reactpodcast/entities.json', import.meta.url))));
const chapters = [{ start_ms: 0, title: 'Welcome' }, { start_ms: 360000, title: 'Why Redwood & friends' }, { start_ms: 1200000, title: 'GraphQL <and> Prisma' }];
const topics = [{ name: 'Redwood', kind: 'technology', mentions: 40 }, { name: 'Tom Preston-Werner', kind: 'person', mentions: 3 }, { name: 'GitHub', kind: 'organization', mentions: 5 }];
const item = (xml, n) => xml.split('<item>').find((x) => x.includes(`<itunes:episode>${n}</itunes:episode>`));

test('fewer than three chapters, or none at zero, count as none', () => {
  assert.deepEqual(usableChapters(chapters.slice(0, 2)), []);
  assert.deepEqual(usableChapters(chapters.map((c) => ({ ...c, start_ms: c.start_ms + 5000 }))), []);
  assert.equal(chaptersHtml(null), '');
  assert.equal(chaptersFeedHtml([]), '');
  assert.deepEqual(chaptersLd(undefined, 'https://x/episodes/1'), {});
  assert.deepEqual(topicsLd([]), {});
});

test('page: chapter times are the same seek links the transcript uses; titles are escaped', () => {
  const html = chaptersHtml(chapters);
  assert.ok(html.includes('<li><a class="t" href="#t=06:00">00:06:00</a> Why Redwood &amp; friends</li>'), html);
  assert.ok(html.includes('GraphQL &lt;and&gt; Prisma'));
});

test('chapters file: Podcasting 2.0 shape', () => {
  assert.deepEqual(JSON.parse(renderChaptersJson(chapters)), { version: '1.2.0', chapters: [{ startTime: 0, title: 'Welcome' }, { startTime: 360, title: 'Why Redwood & friends' }, { startTime: 1200, title: 'GraphQL <and> Prisma' }] });
});

test('feed: an episode with chapters gets the tag and timestamp lines; every other item is unchanged', () => {
  const plain = buildFeed(show, env, eps, { entities });
  const withCh = buildFeed(show, env, eps.map((e) => (e.number === 117 ? { ...e, chapters } : e)), { entities });
  const it = item(withCh, 117);
  assert.ok(it.includes(`<podcast:chapters url="${env.mediaOrigin}/reactpodcast/chapters/117.json" type="application/json+chapters"/>`), 'tag');
  assert.equal((it.match(/<h2>Chapters<\/h2>\n<p>00:00:00 Welcome<br>\n00:06:00 Why Redwood &amp; friends<br>\n00:20:00 GraphQL &lt;and&gt; Prisma<\/p>/g) || []).length, 2, 'in description and content:encoded');
  for (const n of [1, 61, 116, 118, 123]) assert.equal(item(withCh, n), item(plain, n), `episode ${n} unchanged`);
  assert.ok(!plain.includes('podcast:chapters'));
});

test('feed: long notes are trimmed to make room, never the chapters', () => {
  const long = eps.map((e) => (e.number === 117 ? { ...e, chapters, descriptionHtml: `<p>${'word '.repeat(2000)}</p>`, contentHtml: null } : e));
  const it = item(buildFeed(show, env, long, { entities }), 117);
  const desc = it.match(/<description><!\[CDATA\[([\s\S]*?)\]\]><\/description>/)[1];
  assert.ok(desc.length < FEED_NOTES_MAX, String(desc.length));
  const chaptersHtml = '<h2>Chapters</h2>\n<p>00:00:00 Welcome<br>\n00:06:00 Why Redwood &amp; friends<br>\n00:20:00 GraphQL &lt;and&gt; Prisma</p>';
  assert.ok(desc.includes(chaptersHtml), 'chapters block is intact');
  const chAt = desc.indexOf(chaptersHtml);
  const featAt = desc.indexOf('<h2>Featuring</h2>');
  const footerAt = desc.indexOf('Full show notes:');
  if (featAt >= 0) assert.ok(featAt < chAt, 'chapters come after Featuring');
  if (footerAt >= 0) assert.ok(chAt < footerAt, 'chapters come before the trim footer');
  assert.ok(desc.includes('Full show notes:'), 'long notes still get a footer');
});

test('structured data: topics as keywords and named things, chapters as clips', () => {
  const e = eps.find((x) => x.number === 117);
  const ld = JSON.stringify(episodeLd(show, e, { chapters, topics }));
  assert.ok(ld.includes('"keywords":"Redwood, Tom Preston-Werner, GitHub"'));
  assert.ok(ld.includes('{"@type":"Person","name":"Tom Preston-Werner"}') && ld.includes('{"@type":"Organization","name":"GitHub"}') && ld.includes('{"@type":"Thing","name":"Redwood"}'));
  assert.ok(ld.includes('"@type":"Clip","name":"Why Redwood & friends","startOffset":360,"endOffset":1200'));
  assert.ok(/episodes\/[^"]*#t=06:00"/.test(ld));
  assert.equal(JSON.stringify(episodeLd(show, e, {})), JSON.stringify(episodeLd(show, e, { chapters: [], topics: [] })), 'none: unchanged');
  assert.ok(!JSON.stringify(episodeLd(show, e, {})).includes('hasPart'));
  assert.ok(JSON.stringify(episodeLd(show, e, { summary: 'What it covers.' })).includes('"abstract":"What it covers."'));
  assert.ok(!JSON.stringify(episodeLd(show, e, {})).includes('abstract'));
});
