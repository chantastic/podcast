import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { entitiesFromJson } from '../src/entities-json.js';
import { buildFeed, subtitle255, SUBTITLE_MAX, FEED_NOTES_MAX } from '../src/feed.js';
import { esc } from '../src/xml.js';

const show = JSON.parse(readFileSync(new URL('../shows/reactpodcast.json', import.meta.url)));
const eps = JSON.parse(readFileSync(new URL('../data/reactpodcast/episodes.json', import.meta.url)));
const env = { ...show.environments.production, name: 'production' };

const RFC2822 = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} (?:[+-]\d{4}|GMT)$/;
const DURATION = /^\d{2}:\d{2}:\d{2}$/;
const TRANSCRIPT_TYPES = new Set(['text/vtt', 'application/srt', 'application/x-subrip']);
const TAG_NAME = /^[A-Za-z_][\w:.-]*$/;

function channelOf(xml) {
  const end = xml.indexOf('<item>');
  return end < 0 ? xml : xml.slice(0, end);
}

function itemsOf(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? m[1] : null;
}

function attr(block, name, attribute) {
  const m = block.match(new RegExp(`<${name}\\b([^>]*)/?>`));
  if (!m) return null;
  const a = m[1].match(new RegExp(`\\b${attribute}="([^"]*)"`));
  return a ? a[1] : null;
}

function cdata(block, name) {
  const m = block.match(new RegExp(`<${name}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${name}>`));
  return m ? m[1] : tag(block, name);
}

function assertWellFormedXml(xml, label) {
  const stack = [];
  let i = 0;
  const fail = (msg, at = i) => assert.fail(`${label}: ${msg} at ${at}`);
  const skipTo = (token, msg) => {
    const end = xml.indexOf(token, i);
    if (end < 0) fail(msg);
    i = end + token.length;
  };
  if (xml.startsWith('<?xml')) {
    i = 5;
    skipTo('?>', 'unterminated XML declaration');
  }
  while (i < xml.length) {
    if (xml.startsWith('<![CDATA[', i)) {
      i += 9;
      skipTo(']]>', 'unterminated CDATA');
      continue;
    }
    if (xml.startsWith('<!--', i)) {
      i += 4;
      skipTo('-->', 'unterminated comment');
      continue;
    }
    if (xml.startsWith('<?', i)) {
      i += 2;
      skipTo('?>', 'unterminated processing instruction');
      continue;
    }
    if (xml[i] === '<') {
      const isClose = xml[i + 1] === '/';
      let j = i + (isClose ? 2 : 1);
      const nameStart = j;
      while (j < xml.length && /[A-Za-z0-9:_.-]/.test(xml[j])) j++;
      const name = xml.slice(nameStart, j);
      if (!TAG_NAME.test(name)) fail(`invalid tag name ${JSON.stringify(name)}`);
      let quote = null;
      let selfClose = false;
      while (j < xml.length) {
        const ch = xml[j];
        if (quote) {
          if (ch === quote) quote = null;
          j++;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          j++;
          continue;
        }
        if (ch === '>') {
          selfClose = xml[j - 1] === '/';
          j++;
          break;
        }
        j++;
      }
      if (j > xml.length || xml[j - 1] !== '>') fail('unterminated tag');
      if (quote) fail(`unterminated attribute in <${name}>`);
      if (isClose) {
        if (stack.at(-1) !== name) fail(`unexpected </${name}>, open=${stack.join('/')}`);
        stack.pop();
      } else if (!selfClose) {
        stack.push(name);
      }
      i = j;
      continue;
    }
    const next = xml.indexOf('<', i);
    const text = xml.slice(i, next < 0 ? xml.length : next);
    if (/&(?![A-Za-z][A-Za-z0-9]*;|#\d+;|#x[0-9A-Fa-f]+;)/.test(text)) fail('bare ampersand in text');
    i = next < 0 ? xml.length : next;
  }
  assert.deepEqual(stack, [], `${label}: unclosed ${stack.join('/')}`);
}

export function assertValidPodcastFeed(xml, label) {
  assertWellFormedXml(xml, label);
  const channel = channelOf(xml);
  const items = itemsOf(xml);
  assert.ok(items.length > 0, `${label}: feed has items`);

  for (const name of ['title', 'description', 'language', 'itunes:explicit', 'podcast:guid']) {
    const v = tag(channel, name);
    assert.ok(v && v.trim(), `${label}: channel <${name}> is required`);
  }
  assert.ok(attr(channel, 'itunes:image', 'href'), `${label}: channel <itunes:image href> is required`);
  assert.ok(/<itunes:category\s+text="[^"]+"/.test(channel), `${label}: channel <itunes:category> is required`);
  assert.match(tag(channel, 'language'), /^[a-z]{2}(?:-[a-z]{2})?$/i, `${label}: language is an ISO 639 code`);
  assert.match(tag(channel, 'itunes:explicit'), /^(true|false)$/, `${label}: channel itunes:explicit is true/false`);
  assert.match(tag(channel, 'podcast:guid'), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, `${label}: channel podcast:guid is a UUID`);

  const pub = tag(channel, 'pubDate');
  if (pub) assert.match(pub, RFC2822, `${label}: channel pubDate is RFC 2822`);
  const built = tag(channel, 'lastBuildDate');
  if (built) assert.match(built, RFC2822, `${label}: lastBuildDate is RFC 2822`);

  for (const name of ['itunes:subtitle', 'itunes:summary', 'description']) {
    const v = name === 'description' ? (cdata(channel, name) ?? tag(channel, name)) : tag(channel, name);
    if (v == null) continue;
    const max = name === 'itunes:subtitle' ? SUBTITLE_MAX : FEED_NOTES_MAX;
    assert.ok(v.length <= max, `${label}: channel <${name}> emitted length ${v.length} exceeds ${max}`);
  }

  const guids = new Set();
  let transcriptTags = 0;
  for (const [idx, item] of items.entries()) {
    const loc = `${label} item ${idx + 1}`;
    const title = tag(item, 'title');
    assert.ok(title && title.trim(), `${loc}: <title> is required`);
    const guid = tag(item, 'guid');
    assert.ok(guid && guid.trim(), `${loc}: <guid> is required`);
    assert.equal(guids.has(guid), false, `${loc}: duplicate guid ${guid}`);
    guids.add(guid);

    const url = attr(item, 'enclosure', 'url');
    const length = attr(item, 'enclosure', 'length');
    const type = attr(item, 'enclosure', 'type');
    assert.ok(url, `${loc}: enclosure url is required`);
    assert.ok(type && type.trim(), `${loc}: enclosure type is required`);
    assert.ok(/^\d+$/.test(length || '') && Number(length) > 0, `${loc}: enclosure length is a positive integer`);

    const pubDate = tag(item, 'pubDate');
    assert.ok(pubDate, `${loc}: pubDate is required`);
    assert.match(pubDate, RFC2822, `${loc}: pubDate is RFC 2822 (${pubDate})`);

    const duration = tag(item, 'itunes:duration');
    assert.ok(duration, `${loc}: itunes:duration is required`);
    assert.match(duration, DURATION, `${loc}: itunes:duration is HH:MM:SS (${duration})`);

    const desc = cdata(item, 'description');
    if (desc != null) {
      assert.ok(desc.length < FEED_NOTES_MAX || desc.length === 0, `${loc}: description emitted length ${desc.length} is not under ${FEED_NOTES_MAX}`);
      // User said <=4000; earlier trim used strictly under 4000. Accept <= 4000 here to match Apple's cap, and our trim already stays under.
      assert.ok(desc.length <= FEED_NOTES_MAX, `${loc}: description emitted length ${desc.length} exceeds ${FEED_NOTES_MAX}`);
    }
    const content = cdata(item, 'content:encoded');
    if (content != null) assert.ok(content.length <= FEED_NOTES_MAX, `${loc}: content:encoded emitted length ${content.length} exceeds ${FEED_NOTES_MAX}`);
    const summary = tag(item, 'itunes:summary');
    if (summary != null) assert.ok(summary.length <= FEED_NOTES_MAX, `${loc}: itunes:summary emitted length ${summary.length} exceeds ${FEED_NOTES_MAX}`);
    const subtitle = tag(item, 'itunes:subtitle');
    if (subtitle != null) {
      assert.ok(subtitle.length <= SUBTITLE_MAX, `${loc}: itunes:subtitle emitted length ${subtitle.length} exceeds ${SUBTITLE_MAX}`);
    }

    for (const m of item.matchAll(/<podcast:transcript\b([^>]*)\/?>/g)) {
      transcriptTags += 1;
      const attrs = m[1];
      const turl = (attrs.match(/\burl="([^"]*)"/) || [])[1];
      const ttype = (attrs.match(/\btype="([^"]*)"/) || [])[1];
      assert.ok(turl, `${loc}: podcast:transcript url is required`);
      assert.ok(TRANSCRIPT_TYPES.has(ttype), `${loc}: podcast:transcript type ${JSON.stringify(ttype)} is not a valid type`);
    }
  }
  assert.equal(guids.size, items.length, `${label}: item GUIDs are unique`);
}

test('subtitle255 leaves short text alone and caps the escaped emitted value at 255', () => {
  assert.equal(subtitle255('Hello world'), 'Hello world');
  assert.equal(subtitle255('x'.repeat(255)), 'x'.repeat(255));
  assert.equal(subtitle255(''), '');
  const quoted = `${'x'.repeat(240)} "hello world" and more words after the quote`;
  assert.ok(esc(quoted).length > SUBTITLE_MAX);
  const out = subtitle255(quoted);
  assert.ok(esc(out).length <= SUBTITLE_MAX, `emitted length ${esc(out).length}`);
  assert.ok(out.endsWith('…'));
  assert.equal(out.includes('worl…') || /worl…$/.test(out), false);
  // Cuts on a word boundary, not mid-word or mid-entity.
  assert.match(out, /\S…$/);
  assert.equal(out.includes('&quot;'), false);
});

test('subtitle255 caps real episode subtitles so the escaped value stays at or under 255', () => {
  for (const e of eps) {
    if (!e.subtitle) continue;
    const out = subtitle255(e.subtitle);
    assert.ok(esc(out).length <= SUBTITLE_MAX, `episode ${e.number} emitted subtitle is ${esc(out).length}`);
    if (esc(e.subtitle).length > SUBTITLE_MAX) {
      assert.ok(out.endsWith('…'), `episode ${e.number} is trimmed at a word boundary`);
      const body = out.slice(0, -1);
      assert.equal(/\s$/.test(body), false);
      assert.equal(/\S$/.test(body), true);
    }
  }
});

test('built production feed passes Apple and length validation', () => {
  const entities = entitiesFromJson(JSON.parse(readFileSync(new URL('../data/reactpodcast/entities.json', import.meta.url))));
  assertValidPodcastFeed(buildFeed(show, env, eps, { entities }), 'buildFeed');
});

test('checked-in production feed fixture passes Apple and length validation', () => {
  const xml = readFileSync(new URL('../feeds/reactpodcast.production.xml', import.meta.url), 'utf8');
  assertValidPodcastFeed(xml, 'production fixture');
  assert.ok(xml.includes('<podcast:transcript'), 'production fixture includes transcript tags');
});

test('checked-in staging feed fixture passes Apple and length validation', () => {
  const xml = readFileSync(new URL('../feeds/reactpodcast.staging.xml', import.meta.url), 'utf8');
  assertValidPodcastFeed(xml, 'staging fixture');
});
