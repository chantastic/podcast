import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeed } from '../src/feed.js';
import { metaDescription } from '../src/site.js';
import { legacyRedirect } from '../src/redirects.js';

const show = JSON.parse(readFileSync(new URL('../shows/reactpodcast.json', import.meta.url)));
const eps = JSON.parse(readFileSync(new URL('../data/reactpodcast/episodes.json', import.meta.url)));
const env = { ...show.environments.production, name: 'production' };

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

test('channel copy, subtitle, keywords, Technology category and itunes:block stay as configured', () => {
  const blocked = { ...env, block: !show.environments.production.indexable };
  const xml = buildFeed(show, blocked, eps);
  const line = 'Conversations with people who make things in tech, hosted by chantastic. Previously React Podcast.';
  const channel = xml.slice(0, xml.indexOf('<item>'));
  assert.equal(show.environments.production.indexable, false);
  assert.equal(show.environments.staging.indexable, false);
  assert.ok(channel.includes(`<description>${line}</description>`));
  assert.ok(channel.includes(`<itunes:summary>${line}</itunes:summary>`));
  assert.ok(channel.includes(`<itunes:subtitle>${line}</itunes:subtitle>`));
  assert.ok(channel.includes('<itunes:keywords>AI, Software, Hardware, Content Creation, React, React Podcast, JavaScript, Programming</itunes:keywords>'));
  assert.ok(channel.includes('<itunes:category text="Technology"/>'));
  assert.ok(channel.includes('<itunes:block>yes</itunes:block>'));
  assert.equal((channel.match(/<itunes:subtitle>/g) || []).length, 1);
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
