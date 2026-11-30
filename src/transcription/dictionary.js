// The spelling dictionary: how a term is written. It is NOT the hint list. Hints (src/transcription/seeds.js) go to the
// recogniser and stay small; the dictionary never leaves this code, so it can be as long as it needs to be.
//
// Two uses:
//  1. Code fixes the spelling of an unambiguous term wherever it appears ("Github" -> "GitHub", "low-dash" -> "Lodash").
//     No model, no cost, same result every run.
//  2. A term in the dictionary counts as evidence for a correction the model proposes (validateEdit in ./correct.js).
//
// An entry: { term, ambiguous?, variants? }.
//   ambiguous  the term is also an ordinary word ("react to that", "a flow", "on spec"). Code never rewrites it; only
//              the correction model, reading the sentence, may.
//   variants   other spellings that always mean this term (matched whole, any casing).
//
// Two levels: TECH below is shared by every show; a show adds its own in shows/transcription/<show>.json "dictionary".
export const TECH = [
  { term: 'GitHub' }, { term: 'GitLab' }, { term: 'JavaScript' }, { term: 'TypeScript' }, { term: 'CoffeeScript' }, { term: 'ReasonML' },
  { term: 'OCaml' }, { term: 'GraphQL' }, { term: 'PostgreSQL' }, { term: 'MySQL' }, { term: 'MongoDB' }, { term: 'WebAssembly' },
  { term: 'MobX' }, { term: 'XState' }, { term: 'Redux' }, { term: 'RxJS' }, { term: 'jQuery' }, { term: 'JSX' }, { term: 'ESLint' },
  { term: 'CodeSandbox' }, { term: 'CodePen' }, { term: 'Popmotion' }, { term: 'RedwoodJS' }, { term: 'Webflow' }, { term: 'Firefox' },
  { term: 'macOS' }, { term: 'iOS' }, { term: 'YouTube' }, { term: 'LinkedIn' }, { term: 'WordPress' }, { term: 'DevTools' },
  { term: 'npm' }, { term: 'webpack' }, { term: 'JAMstack' }, { term: 'left-pad', variants: ['leftpad'] },
  // The recogniser writes the symbol and then says it again.
  { term: 'C#', variants: ['C# sharp'] }, { term: 'F#', variants: ['F# sharp'] },
  // From batch 1 (episodes 1-10).
  { term: 'stylis' }, { term: 'unpkg' }, { term: 'Prepack' }, { term: 'ReactXP' }, { term: 'Thinkmill' }, { term: 'WebpackBin' },
  { term: '6to5', variants: ['sixtofive', 'six to five', '6 to 5'] }, { term: 'MobX-State-Tree', variants: ['MobX State Tree', 'MobXState tree'] },
  { term: 'Lodash', variants: ['low-dash', 'lo-dash', 'lowdash'] },
  { term: 'Node.js', variants: ['NodeJS'] }, { term: 'Next.js', variants: ['NextJS'] }, { term: 'Vue.js', variants: ['VueJS'] },
  { term: 'React Native' }, { term: 'React Router' }, { term: 'Create React App' }, { term: 'Visual Studio Code' }, { term: 'VS Code', variants: ['VSCode'] },
  // Also ordinary words: left to the model.
  ...['React', 'Elm', 'Flow', 'Relay', 'Remix', 'Yarn', 'Jest', 'Cypress', 'Babel', 'Gatsby', 'Ember', 'Angular', 'Apollo', 'Storybook', 'Prettier',
    'Deno', 'Svelte', 'Vue', 'Immer', 'Rust', 'Swift', 'Python', 'Ruby', 'Java', 'Go', 'Suspense', 'Hooks', 'Netlify', 'Vercel', 'Figma', 'Sketch',
    'Twitter', 'Slack', 'Chrome', 'Safari', 'Windows', 'Linux', 'Docker', 'Kubernetes', 'Rails', 'Django', 'Express', 'Parcel', 'Rollup',
    'glamor', 'Emotion', 'Zeit', 'Cerebral', 'Sass', 'classnames'].map((term) => ({ term, ambiguous: true })),
];

const coreOf = (w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}#+]+$/gu, '');
const fold = (s) => s.toLowerCase();

// Shared terms plus the show's. A show entry with the same term (any casing) replaces the shared one.
// `names`: full names known for this episode (its seeds). "M. Weststrate" is then written out as "Michel Weststrate".
export function buildDictionary(showTerms = [], { names = [] } = {}) {
  const byKey = new Map();
  for (const t of [...TECH, ...showTerms]) { const e = typeof t === 'string' ? { term: t } : t; byKey.set(fold(e.term), { term: e.term, ambiguous: !!e.ambiguous, variants: e.variants || [] }); }
  const terms = [...byKey.values()];
  const rules = []; // unambiguous spellings code may rewrite: token cores (folded) -> canonical tokens
  for (const t of terms) {
    if (t.ambiguous) continue;
    const canon = t.term.split(/\s+/);
    for (const form of [t.term, ...t.variants]) rules.push({ from: form.split(/\s+/).map(fold), to: canon, term: t.term });
  }
  for (const name of names) {
    const parts = String(name).trim().split(/\s+/);
    if (parts.length < 2 || !parts.every((p) => /^\p{Lu}[\p{L}'’-]+$/u.test(p))) continue;
    rules.push({ from: [fold(parts[0][0]), ...parts.slice(1).map(fold)], to: parts, term: name, initial: true });
  }
  rules.sort((a, b) => b.from.length - a.from.length);
  // canon: how a single-word term is written, by its lower-case form. An edit the model proposes as "Glamor" is
  // written "glamor" when that is the dictionary's spelling.
  const canon = new Map(terms.filter((t) => !/\s/.test(t.term)).map((t) => [fold(t.term), t.term]));
  return { terms, rules, canon, tokens: new Set(terms.flatMap((t) => t.term.split(/\s+/).map(coreOf)).filter(Boolean)), key: terms.map((t) => [t.term, t.ambiguous, t.variants]) };
}

// Rewrite unambiguous terms in one turn. `replace(seg, at, count, tokens)` keeps the word list in step (replaceTokens in
// ./cues.js). Punctuation around a word and a possessive 's are kept. Returns [{ segment, at, old, new, term }].
export function normaliseSegment(seg, dict, replace) {
  const done = [];
  let tokens = seg.text.split(/\s+/);
  for (let i = 0; i < tokens.length; i++) {
    for (const r of dict.rules) {
      if (i + r.from.length > tokens.length) continue;
      const span = tokens.slice(i, i + r.from.length);
      const parts = span.map((w) => { const c = coreOf(w), k = c ? w.indexOf(c) : w.length; const poss = /['’]s$/u.exec(c)?.[0] || ''; return { pre: w.slice(0, k), core: poss ? c.slice(0, -poss.length) : c, poss, post: w.slice(k + c.length) }; });
      if (!parts.every((p, j) => fold(p.core) === r.from[j])) continue;
      if (r.initial) { if (!/^\.?$/.test(parts[0].post) || parts[0].poss) continue; parts[0].post = ''; }
      // Inner punctuation would be lost when the word count changes ("lo, dash"); leave those alone.
      // A comma inside a doubled term goes with the dropped word ("C#, sharp," -> "C#,").
      if (r.to.length !== r.from.length && parts.some((p, j) => (j > 0 && p.pre) || (j < parts.length - 1 && (p.poss || (p.post && !(r.to.length < r.from.length && p.post === ','))))))  continue;
      const last = parts.length - 1;
      const out = r.to.length === r.from.length ? r.to.map((t, j) => parts[j].pre + t + parts[j].poss + parts[j].post)
        : r.to.map((t, j) => (j === 0 ? parts[0].pre : '') + t + (j === r.to.length - 1 ? parts[last].poss + parts[last].post : ''));
      if (out.join(' ') !== span.join(' ')) {
        replace(seg, i, span.length, out);
        done.push({ segment: seg.id, at: i, old: span.join(' '), new: out.join(' '), term: r.term });
        tokens = seg.text.split(/\s+/);
      }
      i += out.length - 1;
      break;
    }
  }
  return done;
}
