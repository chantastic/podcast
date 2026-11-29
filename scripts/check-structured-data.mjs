#!/usr/bin/env node
// Checks the JSON-LD of live pages with the schema.org validator (validator.schema.org) and the offline linter.
// usage: node scripts/check-structured-data.mjs https://chantastic.fm [path ...]
//        (no paths: home, indexes, an episode, a transcript, a person and a sponsor page)
import { lint, extractJsonLd } from './lint-jsonld.mjs';

const [base, ...rest] = process.argv.slice(2);
const paths = rest.length ? rest : ['/', '/episodes', '/episodes/123', '/episodes/112/transcript', '/people', '/people/michael-chan', '/sponsors', '/sponsors/infinite-red'];
const UA = { 'user-agent': 'Mozilla/5.0 (podcast-host structured-data check)' };
let failed = 0;
for (const p of paths) {
  const html = await (await fetch(base + p, { headers: UA })).text();
  const res = await fetch('https://validator.schema.org/validate', { method: 'POST', headers: { ...UA, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ html }) });
  const v = JSON.parse((await res.text()).replace(/^\)\]\}'\n?/, ''));
  const problems = [...JSON.stringify(v).matchAll(/"errorType":"([^"]+)"[^}]*?"args":\[([^\]]*)\]/g)].map((m) => `${m[1]}(${m[2]})`);
  const l = extractJsonLd(html).map(lint);
  const lintErrors = l.flatMap((r) => r.errors), lintWarnings = l.flatMap((r) => r.warnings);
  failed += v.totalNumErrors + lintErrors.length;
  console.log(`${p}: validator.schema.org ${v.totalNumErrors} errors / ${v.totalNumWarnings} warnings; lint ${lintErrors.length} errors / ${lintWarnings.length} warnings`);
  [...new Set(problems), ...lintErrors, ...lintWarnings].forEach((m) => console.log('  ' + m));
}
process.exit(failed ? 1 : 0);
