import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { entitiesFromJson } from './support/entities-json.js';
import { composeNotes } from '../src/notes.js';
import { buildFeed as build, trimFeedHtml, FEED_NOTES_MAX, feedNotesFooter, cleanHtml, feedItemNotes, itemSummary, subtitle255 } from '../src/feed.js';
import { canonicalizeLinks, episodeUrl } from '../src/urls.js';
import { metaDescription } from '../src/site.js';
import { legacyRedirect } from '../src/redirects.js';

const show = JSON.parse(readFileSync(new URL('../shows/reactpodcast.json', import.meta.url)));
const eps = JSON.parse(readFileSync(new URL('../data/reactpodcast/episodes.json', import.meta.url)));
const env = { ...show.environments.production, name: 'production' };
const entities = entitiesFromJson(JSON.parse(readFileSync(new URL('../data/reactpodcast/entities.json', import.meta.url))));
const buildFeed = (s, e, list, opts = {}) => build(s, e, list, { entities, ...opts });

test('feed keeps every GUID, pubDate, title and duration verbatim', () => {
  const xml = buildFeed(show, env, eps);
  for (const e of eps) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    assert.ok(xml.includes(`>${esc(e.guid)}</guid>`), `guid ${e.guid}`);
    assert.ok(xml.includes(`<pubDate>${e.pubDate}</pubDate>`), `pubDate ${e.number}`);
    assert.ok(xml.includes(`<title>${esc(e.title)}</title>`), `title ${e.number}`);
    assert.ok(xml.includes(`<itunes:duration>${e.duration}</itunes:duration>`), `duration ${e.number}`);
  }
  assert.equal((xml.match(/<item>/g) || []).length, eps.length);
});

test('channel copy, subtitle, keywords and Technology category stay as configured; itunes:block follows indexable', () => {
  const xml = buildFeed(show, { ...env, block: !show.environments.production.indexable }, eps);
  const line = 'Conversations with people who make things in tech, hosted by chantastic. Previously React Podcast.';
  const channel = xml.slice(0, xml.indexOf('<item>'));
  assert.equal(show.environments.production.indexable, true); // unlocked Dec 1 2026
  assert.equal(show.environments.staging.indexable, false);
  assert.ok(channel.includes(`<description>${line}</description>`));
  assert.ok(channel.includes(`<itunes:summary>${line}</itunes:summary>`));
  assert.ok(channel.includes(`<itunes:subtitle>${line}</itunes:subtitle>`));
  assert.ok(channel.includes('<itunes:keywords>AI, Software, Hardware, Content Creation, React, React Podcast, JavaScript, Programming</itunes:keywords>'));
  assert.ok(channel.includes('<itunes:category text="Technology"/>'));
  assert.ok(!channel.includes('itunes:block'));
  assert.ok(buildFeed(show, { ...env, block: true }, eps).includes('<itunes:block>yes</itunes:block>'));
  assert.equal((channel.match(/<itunes:subtitle>/g) || []).length, 1);
});

test('channel emits a permanent podcast:locked tag independent of itunes:block', () => {
  const locked = '<podcast:locked owner="hi+podcast@chan.dev">yes</podcast:locked>';
  assert.equal(show.locked, 'yes');
  const withBlock = buildFeed(show, { ...env, block: true }, eps);
  const withoutBlock = buildFeed(show, { ...env, block: false }, eps);
  assert.ok(withBlock.slice(0, withBlock.indexOf('<item>')).includes(locked));
  assert.ok(withoutBlock.slice(0, withoutBlock.indexOf('<item>')).includes(locked));
  assert.ok(withBlock.includes('<itunes:block>yes</itunes:block>'));
  assert.equal(withoutBlock.includes('<itunes:block>yes</itunes:block>'), false);
  assert.equal((withBlock.match(/<podcast:locked /g) || []).length, 1);
});

test('legacy URLs redirect to episode pages', () => {
  const nums = new Set(eps.map((e) => e.number));
  assert.deepEqual(legacyRedirect(show, '/42', nums), { location: '/episodes/42', status: 301 });
  assert.deepEqual(legacyRedirect(show, '/episodes/123-XHRPTLZZ', nums), { location: '/episodes/123', status: 301 });
  assert.deepEqual(legacyRedirect(show, '/episodes/123-XHRPTLZZ/transcript', nums), { location: '/episodes/123#transcript', status: 301 });
  assert.deepEqual(legacyRedirect(show, '/episodes/114/transcript/', nums), { location: '/episodes/114#transcript', status: 301 });
  assert.deepEqual(legacyRedirect(show, '/episodes/114/', nums), { location: '/episodes/114', status: 301 });
  assert.deepEqual(legacyRedirect(show, '/rss', nums), { location: '/feed.xml', status: 301 });
  assert.deepEqual(legacyRedirect(show, '/people/chris-on-code', nums), { location: '/people/chris-sev', status: 301 });
  assert.equal(legacyRedirect(show, '/999', nums), null);
});

test('metaDescription leaves short text alone and trims mid-word cuts at a word boundary', () => {
  assert.equal(metaDescription('Hello world'), 'Hello world');
  assert.equal(metaDescription('x'.repeat(300)), 'x'.repeat(300));
  const summary = eps.find((e) => e.number === 123).summary;
  assert.ok(summary.includes('what skills'));
  const desc = metaDescription(summary);
  assert.ok(desc.endsWith('…'));
  assert.ok(desc.length <= 300);
  assert.equal(desc.includes('what sk'), false);
  assert.ok(desc.endsWith(' what…') || /\swhat…$/.test(desc));
  const ep112 = metaDescription(eps.find((e) => e.number === 112).summary);
  assert.ok(ep112.endsWith('…'));
  assert.equal(ep112.includes('of conten'), false);
  assert.ok(/of…$/.test(ep112));
});

// Channel podcast:guid is uuidv5(ns ead4c236-bf58-58c6-a2c6-a6b28d128cb6, 'feeds.simplecast.com/JoR28o79')
// and must never change — not even if the public feed URL moves.
test('channel podcast:guid is the Simplecast-derived uuidv5 and is emitted once in the channel', () => {
  assert.equal(show.podcastGuid, '7b52726f-4fe8-525e-9e5d-8e9320f34a3e');
  const xml = buildFeed(show, env, eps);
  const channel = xml.slice(0, xml.indexOf('<item>'));
  assert.equal((channel.match(/<podcast:guid>/g) || []).length, 1);
  assert.ok(channel.includes('<podcast:guid>7b52726f-4fe8-525e-9e5d-8e9320f34a3e</podcast:guid>'));
  assert.equal((xml.match(/<podcast:guid>/g) || []).length, 1);
});

test('feed has no HTML transcript tags or transcript text in item descriptions', () => {
  const xml = buildFeed(show, env, eps);
  assert.equal(xml.includes('type="text/html"'), false);
  assert.equal(/<podcast:transcript[^>]*(?:\/episodes\/\d+(?:\/transcript|#transcript))/.test(xml), false);
  // episodes.json has no timed VTT keys, so this path emits no transcript tags at all.
  assert.equal(xml.includes('<podcast:transcript'), false);
  assert.equal(xml.includes('id="transcript"'), false);
  for (const e of eps) {
    assert.ok((e.summary || '').length < 4000, `itunes:summary ${e.number} is under 4,000 characters`);
  }
});


function feedItemBodies(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const item = m[1];
    const cdata = (tag) => {
      const re = new RegExp(`<${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>`);
      return (item.match(re) || [])[1] || '';
    };
    return {
      number: Number((item.match(/<itunes:episode>(\d+)<\/itunes:episode>/) || [])[1]),
      description: cdata('description'),
      content: cdata('content:encoded'),
    };
  });
}

function assertBalancedHtml(html, label) {
  const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const stack = [];
  const tagRe = /<!--[\s\S]*?-->|<[^>]+>/g;
  let m;
  while ((m = tagRe.exec(html))) {
    const raw = m[0];
    if (raw.startsWith('<!--')) continue;
    const name = (raw.match(/^<\/?([a-zA-Z][a-zA-Z0-9]*)/) || [])[1];
    assert.ok(name, `${label}: unparsable tag ${raw}`);
    const lower = name.toLowerCase();
    if (/^<\//.test(raw)) {
      assert.equal(stack.at(-1), lower, `${label}: unexpected </${lower}>, open=${stack.join('/')}`);
      stack.pop();
    } else if (!voidTags.has(lower) && !/\/\s*>$/.test(raw)) {
      stack.push(lower);
    }
  }
  assert.deepEqual(stack, [], `${label}: unclosed ${stack.join('/')}`);
  assert.equal(/<[^>]*$/.test(html), false, `${label}: ends mid-tag`);
}

test('trimFeedHtml leaves short notes unchanged and does not append a footer', () => {
  const html = '<p>Short notes with <a href="https://example.com">a link</a>.</p>';
  assert.equal(trimFeedHtml(html, 'https://chantastic.fm/episodes/1'), html);
  assert.equal(trimFeedHtml('', 'https://chantastic.fm/episodes/1'), '');
  assert.equal(trimFeedHtml(null, 'https://chantastic.fm/episodes/1'), null);
});

test('trimFeedHtml cuts at a whole list item, closes tags, and ends with a Full show notes link', () => {
  const lis = Array.from({ length: 80 }, (_, i) => `<li><a href="https://example.com/${i}">Link number ${i} about a longer topic name</a></li>`).join('\n');
  const html = [
    '<p>This week we sit down with Jane Guest and host chantastic.</p>',
    '<h2>Featuring</h2>',
    '<ul>',
    '<li>Jane Guest</li>',
    '<li>chantastic</li>',
    '</ul>',
    '<h2>Links</h2>',
    `<ul>\n${lis}\n</ul>`,
    '<h2>Sponsors</h2>',
    '<p>A sponsor blurb that should not appear once the links list overflows the cap.</p>',
  ].join('\n');
  assert.ok(html.length > FEED_NOTES_MAX);
  const url = 'https://chantastic.fm/episodes/87';
  const out = trimFeedHtml(html, url);
  assert.ok(out.length < FEED_NOTES_MAX, `trimmed length ${out.length}`);
  assert.ok(out.includes('Jane Guest'));
  assert.ok(out.includes('chantastic'));
  assert.ok(out.includes('<h2>Featuring</h2>'));
  assert.equal(out.includes('sponsor blurb'), false);
  assert.ok(out.endsWith(`\n${feedNotesFooter(url)}`));
  assert.ok(/<\/(li|ul|p)>\n<p>Full show notes:/.test(out));
  assertBalancedHtml(out, 'trimmed list');
});

test('trimFeedHtml closes a nested list when it cuts after an inner list item', () => {
  const html = `<p>Intro with Alex Name.</p>\n<ul>\n<li>One<ul>\n<li>Nested A</li>\n<li>Nested B ${'padding '.repeat(80)}</li>\n</ul></li>\n<li>Two should not fit</li>\n</ul>`;
  const url = 'https://chantastic.fm/episodes/1';
  const footer = `\n${feedNotesFooter(url)}`;
  // Tight cap: intro + first inner item + closers + footer must fit; the huge Nested B must not.
  const max = 400;
  const out = trimFeedHtml(html, url, max);
  assert.ok(out.length < max, `length ${out.length}`);
  assert.ok(out.includes('Alex Name'));
  assert.ok(out.includes('Nested A'));
  assert.equal(out.includes('Nested B'), false);
  assert.equal(out.includes('Two should not fit'), false);
  assert.ok(out.endsWith(footer));
  assertBalancedHtml(out, 'nested list');
});

test('feed item description and content:encoded stay under 4,000 characters', () => {
  const xml = buildFeed(show, env, eps);
  const items = feedItemBodies(xml);
  assert.equal(items.length, eps.length);
  let maxLen = 0;
  for (const item of items) {
    const src = eps.find((e) => e.number === item.number);
    assert.ok(item.description.length < FEED_NOTES_MAX, `description ${item.number} is ${item.description.length}`);
    if (item.content) assert.ok(item.content.length < FEED_NOTES_MAX, `content:encoded ${item.number} is ${item.content.length}`);
    maxLen = Math.max(maxLen, item.description.length, item.content.length);
    assertBalancedHtml(item.description, `description ${item.number}`);
    if (item.content) assertBalancedHtml(item.content, `content ${item.number}`);
    // In-player notes: one written-out address for the episode page; the Links and Featuring lists are on the page.
    const url = episodeUrl(env, src);
    assert.ok(item.description.includes(`<a href="${url}">${url}</a>`), `page address ${item.number}`);
    assert.equal(/<h2>(Featuring|Links)<\/h2>/.test(item.description), false, `no page-only sections ${item.number}`);
    assert.equal(item.description, feedItemNotes(show, env, src, src.descriptionHtml, entities), `description ${item.number} matches feedItemNotes`);
  }
  assert.ok(maxLen < FEED_NOTES_MAX);
});

test('every item credits its people as podcast:person (hosts, then guests) with page href and photo when known', () => {
  const xml = buildFeed(show, env, eps);
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  assert.equal(items.length, 123);
  for (const it of items) assert.ok(it.includes('<podcast:person '), 'each item has person tags');
  const ep1 = items.find((it) => it.includes('<itunes:episode>1</itunes:episode>'));
  assert.deepEqual([...ep1.matchAll(/<podcast:person [^\n]*/g)].map((m) => m[0]), [
    '<podcast:person role="host" href="https://chantastic.fm/people/michael-jackson" img="https://chantastic.fm/media/reactpodcast/people/michael-jackson.jpg">Michael Jackson</podcast:person>',
    '<podcast:person role="guest" href="https://chantastic.fm/people/nicolas-gallagher" img="https://chantastic.fm/media/reactpodcast/people/nicolas-gallagher.jpg">Nicolas Gallagher</podcast:person>',
  ]);
  const ep54 = items.find((it) => it.includes('<itunes:episode>54</itunes:episode>'));
  assert.match(ep54, /<podcast:person role="guest" href="https:\/\/chantastic\.fm\/people\/aaron-cannon">Aaron Cannon<\/podcast:person>/, 'no photo, no img');
  const ep52 = items.find((it) => it.includes('<itunes:episode>52</itunes:episode>'));
  assert.match(ep52, /img="https:\/\/chantastic\.fm\/media\/reactpodcast\/people\/sophia-shoemaker\.jpg">Sophia Shoemaker</);
  for (const m of xml.matchAll(/<podcast:person role="([^"]+)"/g)) assert.ok(['host', 'guest'].includes(m[1]));
  for (const m of xml.matchAll(/<podcast:person [^>]*img="([^"]+)"/g)) assert.match(m[1], /^https:\/\/chantastic\.fm\/media\/reactpodcast\/people\/[a-z0-9-]+\.jpg$/, 'every photo is our R2 copy, never hotlinked');
});

test('channel declares podcast:medium podcast and the show artwork as podcast:image with its size, once each', () => {
  const xml = buildFeed(show, env, eps);
  const channel = xml.slice(0, xml.indexOf('<item>'));
  assert.equal((xml.match(/<podcast:medium>/g) || []).length, 1);
  assert.ok(channel.includes('<podcast:medium>podcast</podcast:medium>'));
  assert.ok(buildFeed({ ...show, medium: 'music' }, env, eps).includes('<podcast:medium>music</podcast:medium>'));
  assert.equal((xml.match(/<podcast:image /g) || []).length, 1);
  assert.ok(channel.includes('<podcast:image href="https://chantastic.fm/media/reactpodcast/artwork/show-3000x3000.jpg" width="3000" height="3000"/>'));
  assert.ok(channel.includes('<itunes:image href="https://chantastic.fm/media/reactpodcast/artwork/show-3000x3000.jpg"/>'));
});

test('every item carries podcast:episode equal to its itunes:episode, once', () => {
  const items = [...buildFeed(show, env, eps).matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  assert.equal(items.length, eps.length);
  for (const it of items) {
    const n = (it.match(/<itunes:episode>(\d+)<\/itunes:episode>/) || [])[1];
    assert.ok(n);
    assert.equal((it.match(/<podcast:episode>/g) || []).length, 1, `episode ${n}`);
    assert.ok(it.includes(`<podcast:episode>${n}</podcast:episode>`), `episode ${n}`);
  }
});

test('item itunes:summary and itunes:subtitle carry the summary the description leads with; the subtitle is one line', () => {
  const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const items = [...buildFeed(show, env, eps).matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  for (const it of items) {
    const n = Number(it.match(/<itunes:episode>(\d+)</)[1]);
    const sub = unescape(it.match(/<itunes:subtitle>([\s\S]*?)<\/itunes:subtitle>/)[1]);
    assert.equal(/\n/.test(sub), false, `subtitle ${n} is one line`);
    assert.equal(unescape(it.match(/<itunes:summary>([\s\S]*?)<\/itunes:summary>/)[1]), itemSummary(eps.find((e) => e.number === n)), `summary ${n}`);
  }
  // Episode 123: the old Simplecast prose had a paragraph break; the subtitle is now one line.
  const it123 = items.find((it) => it.includes('<itunes:episode>123<'));
  assert.ok(it123.includes('<itunes:subtitle>They say hindsight is 2020. And at the end of the year 2020, it sure feels hard to disagree. Cassidy Williams opens up'));

  // With a generated summary, all three (description lead, itunes:summary, itunes:subtitle) say the same thing.
  const generated = 'Cassidy Williams planned 2020 as her last big conference-travel year. Then the pandemic canceled her talks.';
  const ep = { ...eps.find((e) => e.number === 123), transcriptSummary: generated };
  const one = [...buildFeed(show, env, [ep]).matchAll(/<item>([\s\S]*?)<\/item>/g)][0][1];
  assert.ok(one.includes(`<description><![CDATA[<p>${generated}</p>`));
  assert.ok(one.includes(`<itunes:summary>${generated}</itunes:summary>`));
  assert.ok(one.includes(`<itunes:subtitle>${subtitle255(generated)}</itunes:subtitle>`));
  assert.equal(one.includes('hindsight'), false);
});
