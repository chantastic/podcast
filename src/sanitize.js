// Allowlist sanitizer for stored HTML rendered into pages: episode notes (contentHtml / descriptionHtml) and legacy
// transcripts (transcriptHtml). Those come from imports and D1 rows, not from code, so they are treated as untrusted.
//
// It never passes markup through: every tag in the output is re-serialized from an allowlist, every other `<` is
// escaped to `&lt;`, and attribute values are re-quoted, so a browser can only ever see tags emitted here. Elements
// whose content is code (script, style, iframe, ...) are removed with their content; other unknown tags are removed
// and their text kept. On the current data this is a no-op (test/sanitize.test.mjs checks every seeded episode).
// The CSP (src/security.js) is the second line of defence.

const GLOBAL = ['title', 'lang', 'dir'];
const TAGS = {
  a: ['href', 'rel', 'target', 'name'],
  img: ['src', 'alt', 'width', 'height'],
  ol: ['start', 'reversed', 'type'],
  td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan', 'scope'],
  ...Object.fromEntries(['p', 'br', 'hr', 'ul', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'code',
    'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup', 'span', 'div', 'figure',
    'figcaption', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'caption', 'cite', 'q', 'abbr', 'time']
    .map((t) => [t, []])),
};
const VOID = new Set(['br', 'hr', 'img']);
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'template',
  'noscript', 'noembed', 'noframes', 'textarea', 'title', 'xmp', 'plaintext', 'svg', 'math', 'select', 'head']);
const URL_ATTRS = new Set(['href', 'src']);

// One tag at a fixed position: name, attributes (quoted values may contain `>`), then optional whitespace and `/`.
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)(\s*\/?)>/y;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

// Decodes the character references a browser would decode in an attribute before it reads a URL scheme.
const NAMED = { colon: ':', tab: '\t', newline: '\n', amp: '&', sol: '/', quot: '"', apos: "'", lpar: '(', rpar: ')', period: '.' };
const decodeRefs = (s) => s
  .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
  .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Math.min(parseInt(d, 10), 0x10ffff)))
  .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m);

// true for http(s), mailto and tel URLs and for relative URLs (paths, ?query, #fragment). Anything else with a scheme
// (javascript:, data:, vbscript:, ...) is refused. Browsers drop tabs/newlines and leading controls/spaces first.
export function safeUrl(url) {
  if (typeof url !== 'string') return false;
  const u = decodeRefs(url).replace(/[\u0000- \u007f-\u009f]/g, '');
  const scheme = /^([^/?#]*?):/.exec(u);
  return !scheme || /^(https?|mailto|tel)$/i.test(scheme[1]);
}

export function sanitizeHtml(html) {
  if (!html) return html;
  let out = '';
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { out += html.slice(i); break; }
    out += html.slice(i, lt);
    // Section markers like <!--featuring--> and <!--sponsors--> are kept when they hold plain words only; any other
    // comment is dropped (a comment can never contain markup, `--` or `>` that would let it close early).
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      const body = end < 0 ? null : html.slice(lt + 4, end);
      if (body !== null && /^[\w .:,-]*$/.test(body) && !body.includes('--') && !body.endsWith('-')) out += `<!--${body}-->`;
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    TAG.lastIndex = lt;
    const m = TAG.exec(html);
    if (!m) { out += '&lt;'; i = lt + 1; continue; }
    i = TAG.lastIndex;
    const [, close, rawName, rawAttrs, tail] = m;
    const name = rawName.toLowerCase();
    if (DROP_WITH_CONTENT.has(name)) {
      if (!close) {
        const end = new RegExp(`</${name}\\s*>`, 'ig');
        end.lastIndex = i;
        i = end.exec(html) ? end.lastIndex : html.length;
      }
      continue;
    }
    const allowed = TAGS[name];
    if (!allowed) continue;
    if (close) { if (!VOID.has(name)) out += `</${name}>`; continue; }
    let attrs = '';
    for (const a of rawAttrs.matchAll(ATTR)) {
      const attr = a[1].toLowerCase();
      if (!allowed.includes(attr) && !GLOBAL.includes(attr)) continue;
      const value = a[2] ?? a[3] ?? a[4];
      if (value === undefined) { if (attr === 'reversed') attrs += ' reversed'; continue; }
      if (URL_ATTRS.has(attr) && !safeUrl(value)) continue;
      // A double-quoted value cannot contain `"`, so it is kept byte-for-byte; others are re-quoted.
      attrs += ` ${attr}="${a[2] !== undefined ? value : value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
    }
    // target="_blank" needs no rel="noopener": browsers imply it (the HTML spec default since 2021).
    out += `<${name}${attrs}${tail}>`; // tail is only whitespace and an optional "/"; kept as written
  }
  return out;
}
