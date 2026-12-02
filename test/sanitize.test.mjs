import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sanitizeHtml, safeUrl } from '../src/sanitize.js';

const data = (f) => JSON.parse(readFileSync(new URL(`../data/reactpodcast/${f}`, import.meta.url), 'utf8'));

test('sanitizeHtml is a no-op on every stored episode field (notes and legacy transcripts render byte-for-byte)', () => {
  for (const e of data('episodes.json')) {
    for (const k of ['descriptionHtml', 'contentHtml', 'transcriptHtml']) if (e[k]) assert.equal(sanitizeHtml(e[k]), e[k], `episode ${e.number} ${k}`);
  }
});

test('every stored person and sponsor link is a safe URL (so the render-time filter drops nothing today)', () => {
  const urls = JSON.stringify(data('entities.json')).match(/"(?:url|cta_url|ctaUrl|website|x|twitter|github|youtube|egghead|bluesky|mastodon|linkedin)":"[^"]*"/g) || [];
  for (const kv of urls) assert.ok(safeUrl(JSON.parse(`{${kv}}`)[kv.slice(1, kv.indexOf('"', 1))]), kv);
});

test('script, style, iframe and friends are removed with their content', () => {
  assert.equal(sanitizeHtml('<p>a</p><script>alert(1)</script><p>b</p>'), '<p>a</p><p>b</p>');
  assert.equal(sanitizeHtml('<SCRIPT src=//x></SCRIPT >ok'), 'ok');
  assert.equal(sanitizeHtml('<style>p{}</style><iframe src="https://x"></iframe><svg><script>1</script></svg>t'), 't');
  assert.equal(sanitizeHtml('<p>x<script>never closed'), '<p>x');
});

test('event handlers and unknown attributes are dropped; known tags are re-serialized', () => {
  assert.equal(sanitizeHtml('<p onclick="x()" class="c" title="t">a</p>'), '<p title="t">a</p>');
  assert.equal(sanitizeHtml('<img src="https://e.com/a.png" onerror=alert(1) alt=hi>'), '<img src="https://e.com/a.png" alt="hi">');
  assert.equal(sanitizeHtml("<a href='https://e.com/?a=1&b=\"2\"'>x</a>"), '<a href="https://e.com/?a=1&amp;b=&quot;2&quot;">x</a>');
  assert.equal(sanitizeHtml('<a href="https://e.com" target="_blank">x</a><br/><br />'), '<a href="https://e.com" target="_blank">x</a><br/><br />');
});

test('unknown tags are removed but their text is kept; stray < and malformed tags become text', () => {
  assert.equal(sanitizeHtml('<custom-el>hi</custom-el><form action=x><input name=a></form>'), 'hi');
  assert.equal(sanitizeHtml('1 < 2 and <a/href="javascript:alert(1)">x</a>'), '1 &lt; 2 and &lt;a/href="javascript:alert(1)">x</a>');
  assert.equal(sanitizeHtml('<p title="a>b">c</p>'), '<p title="a>b">c</p>');
});

test('dangerous URL schemes are dropped from href/src, including encoded and whitespace-split forms', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:x', ' javascript:x', 'java\tscript:x', 'jav&#x61;script:x', 'jav&#97;script:x', 'javascript&colon;x', 'data:text/html,<b>', 'vbscript:x']) {
    assert.equal(sanitizeHtml(`<a href="${bad}">x</a>`), '<a>x</a>', bad);
    assert.equal(safeUrl(bad), false, bad);
  }
  for (const ok of ['https://e.com', 'http://e.com/a:b', 'mailto:a@b.c', 'tel:+1', '/episodes/1', '#t=1:00', '?p=2', 'a/b:c']) assert.equal(safeUrl(ok), true, ok);
});

test('section marker comments survive; other comments are dropped', () => {
  assert.equal(sanitizeHtml('<p>a</p>\n<!--featuring--><h2>x</h2><!--sponsors-->'), '<p>a</p>\n<!--featuring--><h2>x</h2><!--sponsors-->');
  assert.equal(sanitizeHtml('a<!--><script>1</script>-->b'), 'ab'); // browsers end <!--> early; dropping it all is safe
  assert.equal(sanitizeHtml('a<!-- <img src=x onerror=1> -->b'), 'ab');
  assert.equal(sanitizeHtml('a<!--unterminated <script>'), 'a');
});
