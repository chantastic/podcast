#!/usr/bin/env node
// Offline schema.org linter for the site's JSON-LD (used by test/structured-data.test.js; the live pages are also
// checked against validator.schema.org with scripts/check-structured-data.mjs).
// For every node: the @type exists; every property exists and its domain includes the node's type (or a supertype);
// object values have a type in the property's range; literals fit a datatype in the range (an absolute URL
// stands in for an object, as schema.org allows); @id references inside
// the block resolve (references to nodes defined on other pages are returned in `external`); plus the fields Google requires for BreadcrumbList.
// usage: node scripts/lint-jsonld.mjs page.html [...]   (exits 1 on errors)
import { readFileSync } from 'node:fs';

const vocab = JSON.parse(readFileSync(new URL('../test/support/schemaorg-vocab.json', import.meta.url), 'utf8'));
const DATATYPES = new Set(['Text', 'URL', 'Number', 'Integer', 'Float', 'Boolean', 'Date', 'DateTime', 'Time', 'CssSelectorType', 'XPathType', 'PronounceableText', 'DataType']);
const ISO_DURATION = /^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/;

const supers = (t, seen = new Set()) => {
  if (seen.has(t)) return seen;
  seen.add(t);
  for (const p of vocab.types[t] || []) supers(p, seen);
  return seen;
};
const isA = (types, wanted) => types.some((t) => [...supers(t)].some((s) => wanted.includes(s)));
const list = (v) => (Array.isArray(v) ? v : [v]);

export function extractJsonLd(html) {
  return [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}

export function lint(block) {
  const errors = [], warnings = [], pendingUsed = new Set(), external = new Set();
  const nodes = block['@graph'] || [block];
  const byId = new Map();
  const index = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(index);
    if (n['@id'] && n['@type']) byId.set(n['@id'], [...(byId.get(n['@id']) || []), ...list(n['@type'])]);
    Object.entries(n).forEach(([k, v]) => !k.startsWith('@') && index(v));
  };
  index(nodes);
  if (block['@context'] !== 'https://schema.org') errors.push(`@context is ${JSON.stringify(block['@context'])}, expected "https://schema.org"`);

  const check = (n, where) => {
    const types = list(n['@type'] || []);
    if (!types.length) {
      if (Object.keys(n).some((k) => !k.startsWith('@'))) errors.push(`${where}: node without @type`);
      else if (n['@id'] && !byId.has(n['@id'])) external.add(n['@id']);
      return;
    }
    for (const t of types) {
      if (!vocab.types[t]) errors.push(`${where}: unknown type ${t}`);
      if (vocab.pending.includes(t)) pendingUsed.add(t);
      if (vocab.superseded.includes(t)) warnings.push(`${where}: type ${t} is superseded`);
    }
    for (const [k, v] of Object.entries(n)) {
      if (k.startsWith('@')) continue;
      const p = vocab.props[k];
      const at = `${where} ${types.join('/')}.${k}`;
      if (!p) { errors.push(`${at}: unknown property`); continue; }
      if (vocab.superseded.includes(k)) warnings.push(`${at}: property is superseded`);
      if (vocab.pending.includes(k)) pendingUsed.add(k);
      if (!isA(types, p.domains)) errors.push(`${at}: not a property of ${types.join('/')} (domain: ${p.domains.join(', ')})`);
      for (const val of list(v)) {
        if (val && typeof val === 'object') {
          const vt = val['@type'] ? list(val['@type']) : byId.get(val['@id']);
          if (vt && !isA(vt, p.ranges)) errors.push(`${at}: value type ${vt.join('/')} not in range (${p.ranges.join(', ')})`);
          check(val, at);
        } else if (typeof val === 'string') {
          const textual = p.ranges.some((r) => DATATYPES.has(r) || isA([r], ['Enumeration']));
          if (p.ranges.includes('Duration') && !textual) { if (!ISO_DURATION.test(val)) errors.push(`${at}: "${val}" is not an ISO 8601 duration`); }
          else if (!textual && !/^https?:\/\//.test(val)) warnings.push(`${at}: text value where ${p.ranges.join('/')} is expected`);
          if (p.ranges.includes('URL') && !p.ranges.includes('Text') && !/^https:\/\//.test(val)) warnings.push(`${at}: "${val}" is not an absolute https URL`);
          if (p.ranges.includes('DateTime') && !p.ranges.includes('Text') && Number.isNaN(Date.parse(val))) errors.push(`${at}: "${val}" is not a date`);
        } else if (typeof val === 'number') {
          if (!p.ranges.some((r) => ['Number', 'Integer', 'Float', 'Text'].includes(r))) errors.push(`${at}: number where ${p.ranges.join('/')} is expected`);
        }
      }
    }
    if (types.includes('BreadcrumbList')) {
      const items = list(n.itemListElement || []);
      if (!items.length) errors.push(`${where}: BreadcrumbList without itemListElement`);
      items.forEach((li, i) => {
        if (li.position !== i + 1) errors.push(`${where}: breadcrumb ${i} position ${li.position}`);
        if (!li.name) errors.push(`${where}: breadcrumb ${i} has no name`);
        if (i < items.length - 1 && !li.item) errors.push(`${where}: breadcrumb ${i} has no item`);
      });
    }
  };
  nodes.forEach((n, i) => check(n, `@graph[${i}]`));
  return { errors, warnings, pending: [...pendingUsed].sort(), ids: [...byId.keys()], external: [...external].sort() };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let bad = 0;
  for (const f of process.argv.slice(2)) {
    for (const block of extractJsonLd(readFileSync(f, 'utf8'))) {
      const r = lint(block);
      bad += r.errors.length;
      console.log(`${f}: ${r.errors.length} errors, ${r.warnings.length} warnings${r.pending.length ? `, pending terms: ${r.pending.join(', ')}` : ''}`);
      [...r.errors, ...r.warnings].forEach((m) => console.log('  ' + m));
    }
  }
  process.exit(bad ? 1 : 0);
}
