// Feed item description / content:encoded: Discord promo strip, section order, and transcript link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { entitiesFromJson } from '../src/entities-json.js';
import { stripDiscordPromo } from '../src/notes.js';
import { buildFeed, feedItemNotes, summaryFeedHtml, feedTranscriptFooter, FEED_NOTES_MAX } from '../src/feed.js';
import { chaptersFeedHtml } from '../src/chapters.js';

const show = JSON.parse(readFileSync(new URL('../shows/reactpodcast.json', import.meta.url)));
const eps = JSON.parse(readFileSync(new URL('../data/reactpodcast/episodes.json', import.meta.url)));
const env = { ...show.environments.production, name: 'production' };
const entities = entitiesFromJson(JSON.parse(readFileSync(new URL('../data/reactpodcast/entities.json', import.meta.url))));
const byNum = (n) => eps.find((e) => Number(e.number) === n);
const item = (xml, n) => xml.split('<item>').find((x) => x.includes(`<itunes:episode>${n}</itunes:episode>`));
const cdata = (block, tag) => (block.match(new RegExp(`<${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${tag}>`)) || [])[1];
const chapters = [
  { start_ms: 0, title: 'Welcome' },
  { start_ms: 360000, title: 'Why Redwood & friends' },
  { start_ms: 1200000, title: 'GraphQL <and> Prisma' },
];
const summary = 'Tom talks about RedwoodJS, GraphQL, and Prisma.';

function indexes(html, parts) {
  return parts.map((p) => {
    const i = html.indexOf(p);
    assert.ok(i >= 0, `missing ${JSON.stringify(p).slice(0, 80)} in:\n${html.slice(0, 400)}`);
    return i;
  });
}

test('stripDiscordPromo removes every 116–123 promo variant and is a no-op on notes without it', () => {
  for (const n of [116, 117, 118, 119, 120, 121, 122, 123]) {
    const e = byNum(n);
    for (const h of [e.contentHtml, e.descriptionHtml]) {
      const out = stripDiscordPromo(h);
      assert.doesNotMatch(out, /<h3>Discord<\/h3>/, `episode ${n}`);
      assert.doesNotMatch(out, /discord\.gg\/dx7ZWCy/, `episode ${n}`);
      assert.doesNotMatch(out, /Listeners of React Podcast are chatting on Discord/, `episode ${n}`);
      assert.doesNotMatch(out, /Join the discussion(?: in)? Discord/, `episode ${n}`);
      assert.ok(out.includes('<h2>Links'), `episode ${n} keeps Links`);
    }
  }
  const e1 = byNum(1).contentHtml;
  assert.equal(stripDiscordPromo(e1), e1);
  assert.equal(stripDiscordPromo(''), '');
  assert.equal(stripDiscordPromo(null), null);
});

test('stripDiscordPromo keeps a Links-section Discord URL (episode 117 Redwood)', () => {
  const out = stripDiscordPromo(byNum(117).contentHtml);
  assert.match(out, /<a href="https:\/\/discord\.com\/invite\/jjSYEQd">Discord<\/a>/);
});

test('feed description order is summary, Featuring, Chapters, Links, Sponsors, transcript link', () => {
  const e = { ...byNum(117), chapters, transcriptSummary: summary, hasTranscript: true };
  const xml = buildFeed(show, env, [e], { entities });
  const it = item(xml, 117);
  const desc = cdata(it, 'description');
  const content = cdata(it, 'content:encoded');
  assert.equal(desc, content, 'description and content:encoded stay on the same builder');
  assert.equal(desc, feedItemNotes(show, env, e, e.descriptionHtml, entities));

  const [sumAt, featAt, chAt, linksAt, spAt, trAt] = indexes(desc, [
    `<p>${summary}</p>`,
    '<h2>Featuring</h2>',
    '<h2>Chapters</h2>',
    '<h2>Links</h2>',
    '<h2>Sponsors</h2>',
    'https://chantastic.fm/episodes/117#transcript',
  ]);
  assert.ok(sumAt < featAt && featAt < chAt && chAt < linksAt && linksAt < spAt && spAt < trAt, JSON.stringify({ sumAt, featAt, chAt, linksAt, spAt, trAt }));
  assert.ok(desc.startsWith(`<p>${summary}</p>`), 'summary is first and has no header');
  assert.doesNotMatch(desc.slice(0, desc.indexOf('<h2>Featuring</h2>')), /<h[1-6]/);
  assert.ok(desc.includes('00:00:00 Welcome') && desc.includes('00:20:00 GraphQL &lt;and&gt; Prisma'));
  assert.match(desc, /<p>Transcript: <a href="https:\/\/chantastic\.fm\/episodes\/117#transcript">https:\/\/chantastic\.fm\/episodes\/117#transcript<\/a><\/p>$/);
  assert.doesNotMatch(desc, /<h3>Discord<\/h3>/);
  assert.doesNotMatch(desc, /discord\.gg\/dx7ZWCy/);
  assert.match(desc, /<a href="https:\/\/discord\.com\/invite\/jjSYEQd">Discord<\/a>/);
  // itunes:summary stays the stored episode summary, not the stage D paragraph.
  assert.ok(it.includes(`<itunes:summary>`));
  assert.equal(it.includes(e.summary), true);
  assert.equal((it.match(/<guid[^>]*>295ab005-6933-4b49-8a0b-841e7931ba76<\/guid>/) || []).length, 1);
});

test('episodes without summary, chapters, or a transcript omit those parts and keep Featuring, Links, Sponsors', () => {
  const e = byNum(116);
  const withoutTr = { ...e, transcriptHtml: null, hasTranscript: false, chapters: null, transcriptSummary: null };
  const desc = feedItemNotes(show, env, withoutTr, withoutTr.descriptionHtml, entities);
  assert.doesNotMatch(desc, /<h2>Chapters<\/h2>/);
  assert.doesNotMatch(desc, /#transcript/);
  assert.doesNotMatch(desc, /<h3>Discord<\/h3>/);
  assert.doesNotMatch(desc, /discord\.gg\/dx7ZWCy/);
  const [newsAt, featAt, linksAt, spAt] = indexes(desc, ['<h2>News!</h2>', '<h2>Featuring</h2>', '<h2>Links</h2>', '<h2>Sponsors</h2>']);
  assert.ok(newsAt < featAt && featAt < linksAt && linksAt < spAt);
  assert.ok(desc.startsWith('<h2>News!</h2>'));
});

test('a transcript link is added only when the episode has a transcript; 116 with one gets it at the end', () => {
  const withTr = { ...byNum(116), hasTranscript: true };
  const without = { ...byNum(116), transcriptHtml: null, hasTranscript: false };
  const yes = feedItemNotes(show, env, withTr, withTr.descriptionHtml, entities);
  const no = feedItemNotes(show, env, without, without.descriptionHtml, entities);
  assert.ok(yes.endsWith(feedTranscriptFooter('https://chantastic.fm/episodes/116')));
  assert.equal(no.includes('#transcript'), false);
  assert.equal(yes.startsWith(no), true);
});

test('description and content:encoded stay consistent, under the cap, and GUIDs are unchanged', () => {
  const list = eps.map((e) => (Number(e.number) === 117 ? { ...e, chapters, transcriptSummary: summary, hasTranscript: true } : e));
  const xml = buildFeed(show, env, list, { entities });
  const guids = [...xml.matchAll(/<guid[^>]*>([^<]+)<\/guid>/g)].map((m) => m[1]);
  assert.equal(guids.length, 123);
  assert.deepEqual(new Set(guids), new Set(eps.map((e) => e.guid)));
  for (const n of [116, 117]) {
    const it = item(xml, n);
    const d = cdata(it, 'description');
    const c = cdata(it, 'content:encoded');
    assert.ok(d.length < FEED_NOTES_MAX, `${n} ${d.length}`);
    assert.equal(d, c);
    assert.doesNotMatch(d, /discord\.gg\/dx7ZWCy/);
  }
});

test('summaryFeedHtml and chaptersFeedHtml are omitted when empty', () => {
  assert.equal(summaryFeedHtml(null), '');
  assert.equal(summaryFeedHtml('  '), '');
  assert.equal(chaptersFeedHtml([]), '');
  assert.match(summaryFeedHtml('A <b> & c'), /A &lt;b&gt; &amp; c/);
});
