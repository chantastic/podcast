import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeed } from '../src/feed.js';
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

test('legacy URLs redirect to episode pages', () => {
  const nums = new Set(eps.map((e) => e.number));
  assert.deepEqual(legacyRedirect(show, '/42', nums), { location: '/episodes/42', status: 301 });
  assert.deepEqual(legacyRedirect(show, '/episodes/123-XHRPTLZZ', nums), { location: '/episodes/123', status: 301 });
  assert.deepEqual(legacyRedirect(show, '/episodes/114/', nums), { location: '/episodes/114', status: 301 });
  assert.deepEqual(legacyRedirect(show, '/rss', nums), { location: '/feed.xml', status: 301 });
  assert.deepEqual(legacyRedirect(show, '/people/chris-on-code', nums), { location: '/people/chris-sev', status: 301 });
  assert.equal(legacyRedirect(show, '/999', nums), null);
});
