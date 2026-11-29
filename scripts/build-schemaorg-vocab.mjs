#!/usr/bin/env node
// Compacts the schema.org vocabulary (https://schema.org/version/latest/schemaorg-current-https.jsonld) into
// test/support/schemaorg-vocab.json for the offline JSON-LD linter (scripts/lint-jsonld.mjs).
// usage: node scripts/build-schemaorg-vocab.mjs schemaorg-current-https.jsonld <version> > test/support/schemaorg-vocab.json
import { readFileSync } from 'node:fs';

const [file, version] = process.argv.slice(2);
const g = JSON.parse(readFileSync(file, 'utf8'))['@graph'];
const ids = (v) => (v ? (Array.isArray(v) ? v : [v]).map((x) => x['@id'].replace(/^schema:/, '')) : []);
const types = {}, props = {}, pending = [], superseded = [];
for (const n of g) {
  const id = n['@id'].replace(/^schema:/, '');
  if (!n['@id'].startsWith('schema:')) continue;
  const t = [].concat(n['@type']);
  if (ids(n['schema:isPartOf']).some((p) => p.includes('pending'))) pending.push(id);
  if (n['schema:supersededBy']) superseded.push(id);
  if (t.includes('rdfs:Class') || t.includes('schema:DataType')) types[id] = ids(n['rdfs:subClassOf']);
  else if (t.includes('rdf:Property')) props[id] = { domains: ids(n['schema:domainIncludes']), ranges: ids(n['schema:rangeIncludes']) };
  else if (t.some((x) => x.startsWith('schema:'))) types[id] = t.map((x) => x.replace(/^schema:/, '')); // enumeration members
}
process.stdout.write(JSON.stringify({ source: 'https://schema.org/version/latest/schemaorg-current-https.jsonld', version, types, props, pending: pending.sort(), superseded: superseded.sort() }) + '\n');
