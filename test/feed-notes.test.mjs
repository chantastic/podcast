// Feed item description / content:encoded: Discord promo strip, section order, and transcript link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { entitiesFromJson } from '../src/entities-json.js';
import { stripDiscordPromo } from '../src/notes.js';
import { buildFeed, feedItemNotes, feedPeopleLine, summaryFeedHtml, writtenOutLinks, FEED_NOTES_MAX } from '../src/feed.js';
import { chaptersFeedHtml } from '../src/chapters.js';
import { esc } from '../src/xml.js';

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

test('in-player notes: summary, intro, one written-out page address, chapters, sponsors with written-out links', () => {
  const e = { ...byNum(117), chapters, transcriptSummary: summary, hasTranscript: true };
  const xml = buildFeed(show, env, [e], { entities });
  const it = item(xml, 117);
  const desc = cdata(it, 'description');
  assert.equal(desc, cdata(it, 'content:encoded'), 'description and content:encoded stay on the same builder');
  assert.equal(desc, feedItemNotes(show, env, e, e.descriptionHtml, entities));

  const page = '<p>Links, people and transcript: <a href="https://chantastic.fm/episodes/117">https://chantastic.fm/episodes/117</a></p>';
  const [sumAt, pageAt, chAt, spAt] = indexes(desc, [`<p>${summary}</p>`, page, '<h2>Chapters</h2>', '<h2>Sponsors</h2>']);
  assert.ok(sumAt === 0 && sumAt < pageAt && pageAt < chAt && chAt < spAt, JSON.stringify({ sumAt, pageAt, chAt, spAt }));
  assert.ok(desc.includes('00:00:00 Welcome') && desc.includes('00:20:00 GraphQL &lt;and&gt; Prisma'));
  // The people list and the Links section are on the episode page, not in the player.
  assert.doesNotMatch(desc, /<h2>Featuring<\/h2>|<h2>Links<\/h2>/);
  assert.doesNotMatch(desc, /twitter\.com\/mojombo|discord\.com\/invite|github\.com\/redwoodjs/);
  // A sponsor's link shows its full address, so it is tappable where anchors are not.
  assert.ok(desc.includes('<a href="https://aws.amazon.com/amplify/">https://aws.amazon.com/amplify/</a>'));
  assert.doesNotMatch(desc, />aws\.amazon\.com\/amplify</);
  assert.doesNotMatch(desc, /<h3>Discord<\/h3>|discord\.gg\/dx7ZWCy/);
  // itunes:summary and itunes:subtitle carry the stage D paragraph too, not the older stored summary.
  assert.ok(it.includes(`<itunes:summary>${summary}</itunes:summary>`));
  assert.equal(it.includes(`<itunes:summary>${esc(e.summary)}</itunes:summary>`), false);
  assert.equal((it.match(/<guid[^>]*>295ab005-6933-4b49-8a0b-841e7931ba76<\/guid>/) || []).length, 1);
});

test('the intro is the one written into the notes; without one, the stored summary; never a list of links', () => {
  const notes = (n, extra = {}) => { const e = { ...byNum(n), hasTranscript: false, chapters: null, transcriptSummary: null, ...extra }; return feedItemNotes(show, env, e, e.contentHtml || e.descriptionHtml, entities); };
  assert.ok(notes(61).startsWith('<p>This week we sit down with Phani Raju.</p>'), 'written into the notes');
  assert.ok(notes(117).startsWith('<p>Tom Preston-Werner is building a full-stack framework for React and GraphQL developers.<br>'), 'from the stored summary');
  assert.ok(notes(117, { transcriptSummary: summary }).startsWith(`<p>${summary}</p>\n<p>Guest: Tom Preston-Werner<br>`), 'a generated summary stands in for a missing intro');
  const e99 = notes(99);
  assert.ok(e99.startsWith('<p>Michael Jackson and Ryan Florence join chantastic'), '99 opens with a bare list of links; it is left for the page');
  assert.doesNotMatch(e99, /remix\.run|<ul>/);
});

test('other sections stay, after the page address; no transcript means the line does not promise one', () => {
  const e = { ...byNum(116), transcriptHtml: null, hasTranscript: false, chapters: null, transcriptSummary: null };
  const desc = feedItemNotes(show, env, e, e.descriptionHtml, entities);
  const [pageAt, newsAt, spAt] = indexes(desc, ['<p>Links and people: <a href="https://chantastic.fm/episodes/116">https://chantastic.fm/episodes/116</a></p>', '<h2>News!</h2>', '<h2>Sponsors</h2>']);
  assert.ok(pageAt < newsAt && newsAt < spAt);
  assert.doesNotMatch(desc, /<h2>Chapters<\/h2>|transcript|<h2>Featuring|<h2>Links/);
  const withTr = feedItemNotes(show, env, { ...e, hasTranscript: true }, e.descriptionHtml, entities);
  assert.ok(withTr.includes('<p>Links, people and transcript: <a href="https://chantastic.fm/episodes/116">'));
});

test('who is in it: guest and host names as plain text, right before the page address', () => {
  const e = byNum(117);
  const desc = feedItemNotes(show, env, e, e.descriptionHtml, entities);
  const who = '<p>Guest: Tom Preston-Werner<br>\nHost: chantastic</p>';
  assert.ok(desc.includes(`${who}\n<p>Links`), desc.slice(0, 900));
  assert.equal(feedPeopleLine([{ name: 'A', role: 'guest' }, { name: 'B & C', role: 'guest' }, { name: 'D', role: 'guest' }, { name: 'H', role: 'host' }, { name: 'I', role: 'host' }]), '<p>Guests: A, B &amp; C and D<br>\nHosts: H and I</p>');
  assert.equal(feedPeopleLine([{ name: 'H', role: 'host' }]), '<p>Host: H</p>');
  assert.equal(feedPeopleLine([]), '');
  assert.doesNotMatch(desc, /twitter\.com\/mojombo/);
});

test('writtenOutLinks: link text that is not the address keeps its words and gains the address', () => {
  assert.equal(writtenOutLinks('<p>Try <a href="https://retool.com/x?a=1&amp;b=2">Retool</a> today. <a href="https://www.g2i.co/">g2i.co</a> <a href="/episodes/1">one</a></p>'),
    '<p>Try Retool (<a href="https://retool.com/x?a=1&amp;b=2">https://retool.com/x?a=1&amp;b=2</a>) today. <a href="https://www.g2i.co/">https://www.g2i.co/</a> <a href="/episodes/1">one</a></p>');
});

test('over the cap: other sections go first, then the intro is trimmed; page address, chapters and sponsors stay', () => {
  const e = { ...byNum(116), chapters, hasTranscript: true };
  const long = `<p>${'word '.repeat(1200)}</p>\n<h2>News!</h2>\n<p>${'news '.repeat(300)}</p>\n<h2>Sponsors</h2>\n<p>Sponsor line.</p>`;
  const desc = feedItemNotes({ ...show, notesFromEntities: false }, env, e, long, entities);
  assert.ok(desc.length < FEED_NOTES_MAX, String(desc.length));
  assert.doesNotMatch(desc, /<h2>News!<\/h2>/);
  assert.ok(desc.includes('https://chantastic.fm/episodes/116</a></p>') && desc.includes('00:20:00 GraphQL') && desc.endsWith('<p>Sponsor line.</p>'));
  assert.ok(desc.startsWith('<p>word word'));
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

test('ownership proofs appear in the channel only while configured', () => {
  const plainXml = buildFeed(show, env, [byNum(117)], { entities });
  assert.doesNotMatch(plainXml, /applepodcastsverify|purpose="verify"/);
  const xml = buildFeed({ ...show, verify: { applePodcasts: 'abc<123', txt: ['S6lpp'] } }, env, [byNum(117)], { entities });
  const channel = xml.split('<item>')[0];
  assert.ok(channel.includes('<itunes:applepodcastsverify>abc&lt;123</itunes:applepodcastsverify>'));
  assert.ok(channel.includes('<podcast:txt purpose="applepodcastsverify">abc&lt;123</podcast:txt>'));
  assert.ok(channel.includes('<podcast:txt purpose="verify">S6lpp</podcast:txt>'));
});
