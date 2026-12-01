#!/usr/bin/env node
// Transcript re-runs from the command line (src/transcription; the same code the transcribe jobs run in the Worker).
// Reads/writes remote D1 + R2 through wrangler (your logged-in account); provider calls use $ASSEMBLYAI_API_KEY.
//
// Stages: A = transcription (run/sync), B = LLM correction (correct), C = pinned corrections + render (correct/render),
//         D = chapters + topics (chapters).
//   node scripts/transcribe.mjs seeds [--from data|d1] [--out data/<show>/seed-terms]   lean seed list per episode (review files)
//   node scripts/transcribe.mjs estimate [--from data|d1]                                 stage A cost of re-running every episode
//   node scripts/transcribe.mjs run 51 67 [--dry-run] [--max-usd 1.5] [--force] [--force-failure audio]     stage A
//   node scripts/transcribe.mjs sync [61 ...] [--wait]                                    collect finished stage A results
//   node scripts/transcribe.mjs status [61 ...]
//   node scripts/transcribe.mjs correct 61 51 67 [--model glm-5.3] [--version N] [--max-usd 1] [--dry-run] [--force] [--out dir]
//                                                                                         stage B (cached) + C, report per episode
//   node scripts/transcribe.mjs chapters 61 51 67 [--model M] [--version N] [--max-usd 1] [--dry-run] [--force]
//                                                                                         stage D: chapters + topics from the stage C result (needs a current stage B; one model call, stored)
//   node scripts/transcribe.mjs render 51 [--model M] [--version N]                        stage C only (pins), no API cost
//   node scripts/transcribe.mjs promote 114 115 [--chapters] [--dry-run] [--who chan] [--force]   put the staged transcript live, with its chapters and topics;
//                                                                                         --chapters makes them first if this render has none (stage D, under the caps)
//   node scripts/transcribe.mjs unpromote 114 [--dry-run]                                 take the last promotion back
//   node scripts/transcribe.mjs fix seed 51 "Mendix" --who chan --why "..." [--scope show]   -> re-runs A, B, C
//   node scripts/transcribe.mjs fix note 67 "Packt" [--href URL] --who chan --why "..."      -> re-runs B, C
//   node scripts/transcribe.mjs fix pin 51 24:59 "because um, you" "because um, with MobX you" --who chan --why "..."  -> C
//   node scripts/transcribe.mjs fix listen 51 <listen-id> dismissed|fixed [--fix-id N] --who chan --why "..."
//   node scripts/transcribe.mjs fix remove <id> --who chan --why "..."   # deactivate a fix; stale from the same stage as adding it\n//   node scripts/transcribe.mjs fixes [51]  |  stale
//   node scripts/transcribe.mjs diff 61 [--version N] [--expect "Phani Raju" ...] [--out dir]   live vs draft report (review only)
//
// Only promote/unpromote write the live `transcripts` table. --show <id> picks the show (default reactpodcast).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { cliIo } from './transcribe-io.mjs';
import { buildSeeds, estimateUsd } from '../src/transcription/seeds.js';
import { isGroupEpisode } from '../src/transcription/speaker-id.js';
import { inputsFromData, loadInputsD1 } from '../src/transcription/inputs.js';
import { submitRun, syncRun } from '../src/transcription/run.js';
import * as store from '../src/transcription/store.js';
import { compare, ts } from '../src/transcription/diff.js';
import { runStageB, runStageC, budgetFor, estimateCorrection, correctionPlan, wordSegments, modelTag } from '../src/transcription/correct.js';
import { runChecks } from '../src/transcription/checks.js';
import { promoteEpisode, undoPromotion } from '../src/transcription/promote.js';
import { runStageD, chaptersPlan, renderChapterLines } from '../src/transcription/chapters.js';

const root = new URL('../', import.meta.url);
const J = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));

export function parseArgs(argv) {
  const out = { _: [], expect: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--expect') out.expect.push(argv[++i]);
    else if (a.startsWith('--')) { const k = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase()); const v = argv[i + 1]; if (v === undefined || v.startsWith('--')) out[k] = true; else { out[k] = v; i++; } }
    else out._.push(a);
  }
  return out;
}

function context(args) {
  const id = args.show || 'reactpodcast';
  const show = J(`shows/${id}.json`);
  const config = J(`shows/transcription/${id}.json`);
  return { show, config };
}

const io = (show) => cliIo({ mediaOrigin: show.environments.production.mediaOrigin });

async function allInputs(args, ctx) {
  const eps = J(`data/${ctx.show.id}/episodes.json`);
  const list = (eps.episodes || eps).sort((a, b) => a.number - b.number);
  if (args.from === 'd1') return (await loadInputsD1(io(ctx.show).db, ctx.show.id, list.map((e) => e.number))).inputs;
  const entities = J(`data/${ctx.show.id}/entities.json`);
  return list.map((e) => inputsFromData(entities, list, e.number));
}

async function seeds(args) {
  const ctx = context(args);
  const inputs = await allInputs(args, ctx);
  const rows = inputs.map((i) => ({ number: i.episode.number, slug: i.episode.slug, title: i.episode.title, ...buildSeeds({ config: ctx.config, ...i, notesFromEntities: ctx.show.notesFromEntities === true }) }));
  const base = args.out || `data/${ctx.show.id}/seed-terms`;
  const json = {
    _comment: 'Generated by scripts/transcribe.mjs seeds. Per-episode transcription hints: keyterms (sent as keyterms_prompt; no prompt is sent). Review copy; the job rebuilds these from D1 at run time.',
    show: ctx.show.id, generatedFrom: args.from || 'data', glossary: ctx.config.glossary,
    episodes: rows.map((r) => ({ number: r.number, slug: r.slug, title: r.title, count: r.count, overLimit: r.overLimit || undefined, keyterms: r.terms.map((t) => ({ term: t.term, sources: t.sources })) })),
  };
  // one key term per line
  writeFileSync(new URL(`${base}.json`, root), JSON.stringify(json, null, 1).replace(/\{\n\s+"term": ("(?:[^"\\]|\\.)*"),\n\s+"sources": \[\n((?:\s+"(?:[^"\\]|\\.)*",?\n)+)\s+\]\n\s+\}/g, (_, t, src) => `{ "term": ${t}, "sources": [${src.trim().split(/,?\n\s*/).join(', ')}] }`).replace(/\[\n\s+("[^\n]*",?\n\s+)*"[^\n]*"\n\s+\]/g, (m) => m.replace(/\n\s+/g, ' ')) + '\n');
  const aliases = new Map();
  for (const r of rows) for (const a of r.aliases) aliases.set(`${a.person}|${a.alias}`, a);
  const conflicts = new Map();
  for (const r of rows) for (const c of r.conflicts) conflicts.set(`${c.kept}|${c.other}`, { ...c, episodes: [...(conflicts.get(`${c.kept}|${c.other}`)?.episodes || []), r.number] });
  const counts = rows.map((r) => r.keyterms.length);
  const bySource = {};
  for (const r of rows) for (const t of r.terms) { const s = t.sources[0].split(':')[0]; bySource[s] = (bySource[s] || 0) + 1; }
  const uniq = new Set(rows.flatMap((r) => r.keyterms.map((t) => t.toLowerCase())));
  const md = [`# Transcription seed terms (${ctx.show.id})`, '', `Generated by \`node scripts/transcribe.mjs seeds\` from ${args.from === 'd1' ? 'remote D1' : 'data/' + ctx.show.id + '/entities.json + episodes.json'}. Full list: \`${base}.json\`.`, '',
    `- Episodes: ${rows.length}`, `- Seeds per episode: min ${Math.min(...counts)}, median ${[...counts].sort((a, b) => a - b)[Math.floor(counts.length / 2)]}, max ${Math.max(...counts)} (seedLimit ${ctx.config.seedLimit ?? 'none'}; over: ${rows.filter((r) => r.overLimit).map((r) => r.number).join(', ') || 'none'})`,
    `- Distinct terms across all episodes: ${uniq.size} (glossary ${ctx.config.glossary.length} show-wide)`, `- Term slots by highest-priority source: ${Object.entries(bySource).map(([k, v]) => `${k} ${v}`).join(', ')}`, '',
    '## Aliases', '', '| Person | Alias | Kind | Seeded |', '|---|---|---|---|',
    ...[...aliases.values()].sort((a, b) => a.person.localeCompare(b.person)).map((a) => `| ${a.person} | ${a.alias} | ${a.kind} | ${a.seeded ? 'yes' : 'no'} |`), '',
    '## Casing conflicts (higher-priority source kept)', '', ...[...conflicts.values()].map((c) => `- kept \`${c.kept}\` (${c.keptFrom}) over \`${c.other}\` (${c.otherFrom}) — episodes ${c.episodes.join(', ')}`), '',
    '## Per episode', '', ...rows.map((r) => `### ${r.title}\n\nSeeds (${r.keyterms.length}${r.overLimit ? ', OVER LIMIT' : ''}; glossary omitted below): ${r.terms.filter((t) => !t.sources.every((s) => s === 'glossary')).map((t) => `\`${t.term}\``).join(', ')}\n${r.dropped.length ? `\nDropped: ${r.dropped.map((d) => `${d.term} (${d.why})`).join('; ')}\n` : ''}`)];
  writeFileSync(new URL(`${base}.md`, root), md.join('\n') + '\n');
  console.log(JSON.stringify({ episodes: rows.length, perEpisode: { min: Math.min(...counts), max: Math.max(...counts) }, overLimit: rows.filter((r) => r.overLimit).map((r) => r.number), distinct: uniq.size, bySource, files: [`${base}.json`, `${base}.md`] }, null, 1));
}

async function estimate(args) {
  const ctx = context(args);
  const inputs = await allInputs(args, ctx);
  let provider = new Map();
  if (args.from === 'd1') provider = new Map((await io(ctx.show).db.all('SELECT slug, audio_duration_seconds FROM transcripts WHERE show_id = ?', [ctx.show.id])).map((r) => [r.slug, r.audio_duration_seconds]));
  let seconds = 0, usd = 0;
  const rows = inputs.map((i) => {
    const s = Number(provider.get(i.episode.slug) || i.episode.durationSeconds);
    const seed = buildSeeds({ config: ctx.config, ...i, notesFromEntities: ctx.show.notesFromEntities === true });
    const speakerId = !!(ctx.config.speakerLabels && isGroupEpisode(i.people));
    const c = estimateUsd(s, ctx.config.pricing, { keyterms: seed.keyterms.length > 0, prompt: false, speakerLabels: ctx.config.speakerLabels, speakerId });
    seconds += s; usd += c;
    return { number: i.episode.number, seconds: s, usd: c, speakerId: speakerId || undefined };
  });
  const r = ctx.config.pricing.usdPerHour;
  const base = (r.model || 0) + (r.speakerLabels || 0) + (r.keyterms || 0);
  console.log(JSON.stringify({ episodes: rows.length, hours: Math.round((seconds / 3600) * 100) / 100, usdPerHour: { ...r, total: Math.round((base) * 100) / 100, groupTotal: Math.round((base + (r.speakerIdUsdPerHour || 0)) * 100) / 100 }, speakerIdUsdPerHour: r.speakerIdUsdPerHour ?? ctx.config.pricing.speakerIdUsdPerHour ?? 0, speakerIdEpisodes: rows.filter((x) => x.speakerId).map((x) => x.number), totalUsd: Math.round(usd * 100) / 100, pricing: { source: ctx.config.pricing.source, asOf: ctx.config.pricing.asOf }, durationsFrom: args.from === 'd1' ? 'provider audio_duration (transcripts), else episodes.duration_seconds' : 'episodes.json durationSeconds', longest: rows.sort((a, b) => b.seconds - a.seconds).slice(0, 3) }, null, 1));
}

const nums = (args) => args._.slice(1).map(String);

async function run(args) {
  const ctx = context(args);
  const res = await submitRun(io(ctx.show), ctx, { episodes: nums(args), dryRun: !!args.dryRun, force: !!args.force, maxRunUsd: args.maxUsd != null ? Number(args.maxUsd) : undefined, forceFailure: args.forceFailure });
  console.log(JSON.stringify(res, null, 1));
}

async function sync(args) {
  const ctx = context(args);
  const episodes = nums(args).length ? nums(args) : undefined;
  for (;;) {
    const res = await syncRun(io(ctx.show), ctx, { episodes, forceFailure: args.forceFailure });
    console.log(JSON.stringify({ at: new Date().toISOString(), ...res }, null, 1));
    if (!args.wait || !res.pending) return;
    await new Promise((r) => setTimeout(r, Number(args.every || 30) * 1000));
  }
}

async function status(args) {
  const ctx = context(args);
  console.log(JSON.stringify(await store.versions(io(ctx.show).db, ctx.show.id, nums(args).length ? nums(args) : undefined), null, 1));
}

// --base live (default) compares against the served transcript; --base <N> against draft version N.
async function diff(args) {
  const ctx = context(args);
  const x = io(ctx.show);
  const slug = String(args._[1]);
  const v = await store.getVersion(x.db, ctx.show.id, slug, args.version ? Number(args.version) : null);
  if (!v || v.status !== 'completed') throw new Error(`no completed draft version for ${slug}`);
  let base, baseRawKey, baseInfo, baseLabel;
  if (!args.base || args.base === 'live') {
    base = await store.liveTranscript(x.db, ctx.show.id, slug);
    if (!base) throw new Error(`no live transcript for ${slug}`);
    baseRawKey = base.r2_json_key; baseLabel = 'live';
    baseInfo = { label: 'live', provider_id: base.assemblyai_id, model: base.speech_model, note: "no key terms; served text includes the archive's manual name pass" };
  } else {
    const b = await store.getVersion(x.db, ctx.show.id, slug, Number(String(args.base).replace(/^v/, '')));
    if (!b || b.status !== 'completed') throw new Error(`no completed version ${args.base} for ${slug}`);
    base = { segments: JSON.parse(b.segments) }; baseRawKey = b.r2_json_key; baseLabel = `v${b.version}`;
    baseInfo = { label: baseLabel, provider_id: b.provider_id, model: b.speech_model, note: `${JSON.parse(b.params).keyterms_prompt.length} key terms${JSON.parse(b.params).prompt ? ' + prompt' : ''}` };
  }
  const [baseRaw, draft] = await Promise.all([baseRawKey ? x.media.get(baseRawKey) : null, x.media.get(v.r2_json_key)]);
  const params = JSON.parse(v.params);
  const dict = new Set(readFileSync(new URL('data/english-10k.txt', root), 'utf8').split(/\s+/).filter(Boolean));
  const r = compare({ live: base, liveRaw: baseRaw && JSON.parse(baseRaw), draft: JSON.parse(draft), baseLabel, keyterms: params.keyterms_prompt, expected: args.expect.map((term) => ({ term })), dict });
  const [ep] = await x.db.all('SELECT number, title FROM episodes WHERE show_id = ? AND slug = ?', [ctx.show.id, slug]);
  const report = { episode: ep, slug, live: baseInfo, draft: { version: v.version, provider_id: v.provider_id, model: v.speech_model, cost_usd: v.cost_usd, speakers: JSON.parse(v.speakers || '[]'), keyterms: params.keyterms_prompt.length, prompt: params.prompt }, ...r };
  const dir = args.out || '/workspace/reactpodcast-archive/transcript-trial';
  mkdirSync(dir, { recursive: true });
  const name = `${slug}.v${v.version}${baseLabel === 'live' ? '' : `-vs-${baseLabel}`}.diff`;
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(report, null, 1));
  writeFileSync(join(dir, `${name}.md`), renderReport(report));
  console.log(JSON.stringify({ slug, version: v.version, base: baseLabel, words: r.words, fixes: r.fixes.map((f) => ({ term: f.term, base: f.live, draft: f.draft, verdict: f.verdict })), nameTermChanges: r.nameTermChanges.length, review: r.review.length, regressions: r.regressions.length, overCorrections: r.overCorrections.length, files: [join(dir, `${name}.md`), join(dir, `${name}.json`)] }, null, 1));
}

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
export function renderReport(r) {
  const w = r.words;
  const B = r.baseLabel || 'live';
  const L = [`# ${r.episode?.title || r.slug}: ${B} vs draft v${r.draft.version}`, '',
    `Old = ${B}: AssemblyAI ${r.live.provider_id} (${r.live.model}, ${r.live.note || 'no key terms'}). New = draft: ${r.draft.provider_id} (${r.draft.model}, ${r.draft.keyterms} key terms + prompt), cost $${r.draft.cost_usd}.`,
    `Times: draft = provider word start; old = ${r.exactLiveTimes ? 'provider word start' : 'interpolated within the segment (≈)'}.`, '',
    '## Word counts', '', '| | |', '|---|---|',
    `| Words ${B} / draft | ${w.live} / ${w.draft} |`, `| Changed spans | ${w.changedHunks} |`, `| Words removed from ${B} / added in draft | ${w.removed} / ${w.added} |`,
    `| Word difference rate (avg of removed+added ÷ ${B} words) | ${w.diffRate}% |`, `| Same word, casing/punctuation only | ${w.casingOrPunctuationOnly} |`,
    `| Name/term changes | ${r.nameTermChanges.length} |`, `| Regressions (definite / possible) | ${r.regressions.filter((x) => x.kind.startsWith('regression:')).length} / ${r.regressions.filter((x) => x.kind.startsWith('regression?')).length} |`,
    `| Needs ear review (a hint replaced a different name/domain) | ${(r.review || []).length} |`, '',
    '## Expected fixes', '', `| Term | ${B[0].toUpperCase() + B.slice(1)} exact (near) | Draft exact (near) | Verdict |`, '|---|---|---|---|',
    ...r.fixes.map((f) => `| ${cell(f.term)} | ${f.live.exact} (${f.live.near}) | ${f.draft.exact} (${f.draft.near}) | **${f.verdict}** |`), ''];
  for (const f of r.fixes) {
    L.push(`### ${f.term}`, '', `| Draft time | ${B[0].toUpperCase() + B.slice(1)} time | ${B[0].toUpperCase() + B.slice(1)} says | Draft says | Match |`, '|---|---|---|---|---|');
    for (const o of f.occurrences) {
      const draftSide = o.where === 'draft' ? [o.ms, o.text] : [o.otherMs, o.other];
      const liveSide = o.where === 'live' ? [o.ms, o.text] : [o.otherMs, o.other];
      L.push(`| ${ts(draftSide[0])} | ${ts(liveSide[0])} | ${cell(liveSide[1])} | ${cell(draftSide[1])} | ${o.where} ${o.match} |`);
    }
    if (!f.occurrences.length) L.push('| — | — | (no exact or near occurrence in either version) | | |');
    L.push('');
  }
  L.push('## Name/term changes (every one)', '', `| Draft time | ${B[0].toUpperCase() + B.slice(1)} time | ${B[0].toUpperCase() + B.slice(1)} (old) | Draft (new) | Kind | Words −/+ |`, '|---|---|---|---|---|---|');
  for (const c of r.nameTermChanges) L.push(`| ${ts(c.draftMs)} | ${ts(c.liveMs)} | ${cell(c.liveContext)} | ${cell(c.draftContext)} | ${c.kind}${c.gained.length ? ` +${c.gained.join(', ')}` : ''}${c.lost.length ? ` −${c.lost.join(', ')}` : ''} | ${c.words.removed}/${c.words.added} |`);
  L.push('', '## Over-correction check', '', 'Every spot where the new text has a seeded term and the old text had a different capitalised word (Chan, item 6). "Sounds alike" = the old word resembles the term (likely a fix); "no" = likely the hint overreaching.', '',
    '| Draft time | Old time | Old | New | Seeded term(s) | Old capitalised word(s) | Sounds alike |', '|---|---|---|---|---|---|---|');
  for (const c of r.overCorrections || []) L.push(`| ${ts(c.draftMs)} | ${ts(c.liveMs)} | ${cell(c.liveContext)} | ${cell(c.draftContext)} | ${cell(c.overCorrection.terms.join(', '))} | ${cell(c.overCorrection.oldWords.join(' '))} | ${c.overCorrection.soundsAlike ? 'yes' : '**no**'} |`);
  if (!(r.overCorrections || []).length) L.push('| — | — | none | | | | |');
  L.push('', '## Needs ear review', '', `A key term in the draft replaced a different name or domain that ${B} had. Either a fix or the hint overreaching (e.g. a sponsor domain replacing a spoken vanity URL).`, '',
    `| Draft time | ${B[0].toUpperCase() + B.slice(1)} time | ${B[0].toUpperCase() + B.slice(1)} (old) | Draft (new) | Kind |`, '|---|---|---|---|---|');
  for (const c of r.review || []) L.push(`| ${ts(c.draftMs)} | ${ts(c.liveMs)} | ${cell(c.liveContext)} | ${cell(c.draftContext)} | ${c.kind} |`);
  if (!(r.review || []).length) L.push('| — | — | none | | |');
  L.push('', '## Regressions', '', `Definite: a key term in ${B} is gone in the draft at that spot. Possible: a name in ${B} became ordinary words, or ${B} words were all dictionary words/key terms and the draft has a word that is neither (review by ear).`, '',
    `| Draft time | ${B[0].toUpperCase() + B.slice(1)} time | ${B[0].toUpperCase() + B.slice(1)} (old) | Draft (new) | Kind |`, '|---|---|---|---|---|');
  for (const c of r.regressions) L.push(`| ${ts(c.draftMs)} | ${ts(c.liveMs)} | ${cell(c.liveContext)} | ${cell(c.draftContext)} | ${c.kind} |`);
  if (!r.regressions.length) L.push('| — | — | none found | | |');
  L.push('', '## Speakers (draft labels matched to live by time overlap)', '', ...r.draft.speakers.map((s) => `- ${s.label} → ${s.name}${s.slug ? ` (${s.slug})` : ''}: ${Math.round(s.talk_time_ms / 1000)}s, ${s.turns} turns`), '');
  return L.join('\n');
}

// Promotion of a stage C output to the live row is not part of this step (nothing is promoted until Chan approves).
// Put the staged transcript live (src/transcription/promote.js). Needs a current stage B; re-renders stage C (free)
// so what goes live is exactly what the current rules, dictionary and pins produce.
async function promote(args, { undo = false } = {}) {
  const ctx = context(args);
  const x = io(ctx.show);
  const model = args.model || ctx.config.correction.model;
  const list = nums(args);
  if (!list.length) throw new Error('give episode numbers');
  const out = [];
  let budget = null;
  if (undo) {
    for (const ep of list) {
      try { const e = await episodeGuid(x, ctx, ep); out.push(await undoPromotion(x, ctx, { slug: e.slug, dryRun: !!args.dryRun })); }
      catch (e) { out.push({ slug: String(ep), error: e.message }); }
    }
  } else {
    const { inputs, missing } = await loadInputsD1(x.db, ctx.show.id, list);
    if (missing.length) throw new Error(`no such episode: ${missing.join(', ')}`);
    for (const input of inputs) {
      const slug = input.episode.slug;
      try {
        const b = await cachedStageB(x, ctx, { slug, version: args.version ? Number(args.version) : null, model, input });
        const c = await runStageC(x, ctx, { slug, input, stageA: b.plan.v, stageB: b.doc, model, title: input.episode.title });
        if (c.pins.stale.length && !args.force) throw new Error(`${c.pins.stale.length} pinned correction(s) no longer line up; fix or remove them, or pass --force`);
        // Chapters and topics for this exact render: the stored stage D record, or (with --chapters) made now, under the caps.
        const base = c.keys.json.replace(/\.json$/, '');
        let d = JSON.parse((await x.media.get(`${base}.d.json`)) || 'null');
        if (!d && args.chapters && !args.dryRun) {
          x.llmKey = process.env[ctx.config.correction.gateway.keyEnv];
          budget ||= await budgetFor(x, ctx, args.maxUsd != null ? Number(args.maxUsd) : undefined);
          d = (await runStageD(x, ctx, { slug, version: b.plan.v.version, model: ctx.config.chapters?.model || ctx.config.correction.model, title: input.episode.title, cues: c.cues, intro: input.episode.summary, base, budget })).doc;
        }
        const e = await episodeGuid(x, ctx, slug);
        out.push(await promoteEpisode(x, ctx, { slug, guid: e.guid, stageA: b.plan.v, c, d, model, who: args.who ? String(args.who) : null, force: !!args.force, dryRun: !!args.dryRun }));
      } catch (e) { out.push({ slug, error: e.message }); }
    }
  }
  console.log(JSON.stringify({ [undo ? 'undone' : 'promoted']: out.filter((r) => r.status === (undo ? 'undone' : 'promoted')).length, dryRun: !!args.dryRun, episodes: out }, null, 1));
  if (out.some((r) => r.error)) process.exitCode = 1;
}
const unpromote = (args) => promote(args, { undo: true });

const parseFixArgs = (args) => { if (!args.who || !args.why) throw new Error('every fix needs --who and --why'); return { who: String(args.who), why: String(args.why) }; };

async function episodeGuid(x, ctx, ep) {
  const [r] = await x.db.all('SELECT slug, guid FROM episodes WHERE show_id = ? AND (CAST(number AS TEXT) = ? OR slug = ?)', [ctx.show.id, String(ep), String(ep)]);
  if (!r) throw new Error(`no such episode ${ep}`);
  return r;
}

async function fix(args) {
  const ctx = context(args);
  const x = io(ctx.show);
  const [kind, ep, ...rest] = args._.slice(1);
  const { who, why } = parseFixArgs(args);
  const now = x.now();
  if (kind === 'seed') {
    const term = rest[0];
    if (!term) throw new Error('fix seed <episode> "<term>"');
    if (args.scope === 'show') {
      const id = await store.addFix(x.db, { showId: ctx.show.id, slug: null, kind: 'seed', payload: { term, scope: 'show' }, who, why }, now);
      for (const r of await x.db.all('SELECT slug FROM episodes WHERE show_id = ?', [ctx.show.id])) await store.markStale(x.db, ctx.show.id, r.slug, 'A', now);
      return console.log(JSON.stringify({ fix: id, kind, scope: 'show', term, stale: 'all episodes (stage A)' }));
    }
    const e = await episodeGuid(x, ctx, ep);
    await x.db.run('INSERT INTO episode_terms (show_id, episode_guid, term) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [ctx.show.id, e.guid, term]);
    const id = await store.addFix(x.db, { showId: ctx.show.id, slug: e.slug, kind: 'seed', payload: { term, scope: 'episode' }, who, why }, now);
    await store.markStale(x.db, ctx.show.id, e.slug, 'A', now);
    return console.log(JSON.stringify({ fix: id, kind, slug: e.slug, term, stale: 'A' }));
  }
  if (kind === 'note') {
    const e = await episodeGuid(x, ctx, ep);
    const text = rest[0];
    if (!text) throw new Error('fix note <episode> "<text>" [--href URL]');
    const id = await store.addFix(x.db, { showId: ctx.show.id, slug: e.slug, kind: 'note', payload: { text, href: args.href || null }, who, why }, now);
    await store.markStale(x.db, ctx.show.id, e.slug, 'B', now);
    return console.log(JSON.stringify({ fix: id, kind, slug: e.slug, text, stale: 'B', note: 'evidence for stage B now; queued for the episode Links (a live page change) on approval' }));
  }
  if (kind === 'pin') {
    const e = await episodeGuid(x, ctx, ep);
    const [at, old, neu] = rest;
    if (!at || !old || neu == null) throw new Error('fix pin <episode> <mm:ss|#segment> "<expected old text>" "<new text>"');
    const payload = at.startsWith('#') ? { segment: Number(at.slice(1)), old, new: neu } : { at, old, new: neu };
    const id = await store.addFix(x.db, { showId: ctx.show.id, slug: e.slug, kind: 'pin', payload, who, why }, now);
    await store.markStale(x.db, ctx.show.id, e.slug, 'C', now);
    return console.log(JSON.stringify({ fix: id, kind, slug: e.slug, ...payload, stale: 'C' }));
  }
  if (kind === 'listen') {
    const e = await episodeGuid(x, ctx, ep);
    const [listenId, decision] = rest;
    if (!listenId || !['dismissed', 'fixed'].includes(decision)) throw new Error('fix listen <episode> <listen-id> dismissed|fixed [--fix-id N]');
    const id = await store.addFix(x.db, { showId: ctx.show.id, slug: e.slug, kind: 'listen', payload: { listen_id: listenId, decision, fix_id: args.fixId ? Number(args.fixId) : null }, who, why }, now);
    return console.log(JSON.stringify({ fix: id, kind, slug: e.slug, listenId, decision }));
  }
  if (kind === 'remove') {
    const id = Number(ep);
    if (!Number.isInteger(id) || id < 1) throw new Error('fix remove <id>');
    const row = await store.deactivateFix(x.db, { showId: ctx.show.id, id });
    const stage = { seed: 'A', note: 'B', pin: 'C' }[row.kind];
    if (stage && row.kind === 'seed' && !row.slug) {
      for (const r of await x.db.all('SELECT slug FROM episodes WHERE show_id = ?', [ctx.show.id])) await store.markStale(x.db, ctx.show.id, r.slug, 'A', now);
      return console.log(JSON.stringify({ fix: id, removed: true, kind: row.kind, scope: 'show', payload: row.payload, who, why, stale: 'all episodes (stage A)' }));
    }
    if (stage && row.slug) await store.markStale(x.db, ctx.show.id, row.slug, stage, now);
    return console.log(JSON.stringify({ fix: id, removed: true, kind: row.kind, slug: row.slug, payload: row.payload, who, why, stale: stage || null }));
  }
  throw new Error('fix seed|note|pin|listen|remove ...');
}

async function fixesCmd(args) {
  const ctx = context(args);
  const x = io(ctx.show);
  const ep = args._[1] ? (await episodeGuid(x, ctx, args._[1])).slug : null;
  console.log(JSON.stringify(await store.fixes(x.db, ctx.show.id, ep), null, 1));
}
async function staleCmd(args) {
  const ctx = context(args);
  console.log(JSON.stringify(await store.stale(io(ctx.show).db, ctx.show.id), null, 1));
}

// Stage B (cached) + stage C for each episode, then the review report: edits by source, rejected, over-correction
// flags (per applied edit, and the stage A vs stage B diff), "needs a listen" notes, stale pins, cost, run time, checks.
async function correct(args, { stageCOnly = false } = {}) {
  const ctx = context(args);
  const x = io(ctx.show);
  x.llmKey = process.env[ctx.config.correction.gateway.keyEnv];
  const model = args.model || ctx.config.correction.model;
  const { inputs, missing } = await loadInputsD1(x.db, ctx.show.id, nums(args));
  if (missing.length) throw new Error(`no such episode: ${missing.join(', ')}`);
  const budget = await budgetFor(x, ctx, args.maxUsd != null ? Number(args.maxUsd) : undefined);
  const dict = new Set(readFileSync(new URL('data/english-10k.txt', root), 'utf8').split(/\s+/).filter(Boolean));
  const checks = existsSync(new URL(`data/${ctx.show.id}/trial-checks.json`, root)) ? J(`data/${ctx.show.id}/trial-checks.json`) : { checks: [] };
  const dir = args.out || '/workspace/reactpodcast-archive/transcript-trial/correction';
  mkdirSync(dir, { recursive: true });
  const summary = [];
  for (const input of inputs) {
    const slug = input.episode.slug;
    const version = args.version ? Number(args.version) : null;
    if (args.dryRun) {
      const plan = { model, ...(await correctionPlan(x, ctx, { slug, version, model, input })) };
      const raw = JSON.parse(await x.media.get(plan.v.r2_json_key));
      const est = await estimateCorrection(x, ctx, plan, wordSegments(raw));
      budget.check(est.usd, `${slug} ${model}`); budget.spend(est.usd);
      summary.push({ slug, version: plan.v.version, model, cacheKey: plan.cacheKey.slice(0, 16), estimate: est, seeds: plan.seeds.length });
      continue;
    }
    let b = null, err = null;
    const t0 = Date.now();
    try { b = stageCOnly ? await cachedStageB(x, ctx, { slug, version, model, input }) : await runStageB(x, ctx, { slug, version, model, input, force: !!args.force, budget }); }
    catch (e) { err = e.message; }
    if (!b) { summary.push({ slug, model, error: err }); continue; }
    const stageA = b.plan.v;
    const c = await runStageC(x, ctx, { slug, input, stageA, stageB: b.doc, model, title: input.episode.title });
    await store.clearStaleIfSatisfied(x.db, ctx.show.id, slug, stageCOnly ? 'C' : 'B', stageA.created_at);
    const diff = compare({ live: { segments: wordSegments(c.raw) }, liveRaw: c.raw, draft: c.draftRaw, baseLabel: 'stage A', keyterms: b.plan.seeds, dict });
    const listenFixes = (await store.fixes(x.db, ctx.show.id, slug, 'listen')).map((f) => f.payload);
    const listens = b.doc.listens.map((l) => ({ ...l, resolution: listenFixes.find((f) => f.listen_id === l.id) || null }));
    const checkResults = runChecks((checks.checks || []).filter((k) => String(k.episode) === String(input.episode.number)), { segments: c.segments, listens, applied: b.doc.applied, rejected: b.doc.rejected, overCorrections: diff.overCorrections });
    const bySource = {};
    for (const e of b.doc.applied) bySource[e.source] = (bySource[e.source] || 0) + 1;
    const report = { episode: { number: input.episode.number, slug, title: input.episode.title }, model, gateway: b.doc.gateway, stageA: { version: stageA.version, providerId: stageA.provider_id, seeds: b.plan.seeds.length },
      stageB: { cached: b.cached, cacheKey: b.doc.cacheKey.slice(0, 16), costUsd: b.cached ? 0 : b.doc.costUsd, originalCostUsd: b.doc.costUsd, runMs: b.cached ? 0 : b.doc.runMs, originalRunMs: b.doc.runMs, usage: b.doc.usage, chunks: b.doc.calls.length, chunkErrors: b.doc.calls.filter((k) => k.error) },
      edits: { applied: b.doc.applied.length, bySource, byLane: { dictionary: b.doc.applied.filter((e) => e.lane === 'dictionary').length, soundsAlike: b.doc.applied.filter((e) => e.lane === 'sounds-alike').length }, normalised: c.normalised.length, replayed: !!b.doc.replay, rejected: b.doc.rejected.filter((e) => !e.noop).length, noops: b.doc.rejected.filter((e) => e.noop).length, modelKnowledge: b.doc.applied.filter((e) => e.source === 'model-knowledge') },
      applied: b.doc.applied, rejected: b.doc.rejected, overCorrections: { perEdit: b.doc.applied.filter((e) => e.overCorrection), diff: diff.overCorrections.map((k) => ({ ms: k.draftMs, old: k.liveContext, new: k.draftContext, terms: k.overCorrection.terms, oldWords: k.overCorrection.oldWords, soundsAlike: k.overCorrection.soundsAlike })) },
      listens, pins: c.pins, speakers: c.named.speakers, speakerDoubts: c.named.doubts, checks: checkResults,
      files: Object.fromEntries(Object.entries(c.keys).map(([k, v]) => [k, `${ctx.show.environments.production.mediaOrigin}/${v}`])), stageCRunMs: Date.now() - t0 };
    const name = `${slug}.v${stageA.version}.${modelTag(model)}`;
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(report, null, 1));
    writeFileSync(join(dir, `${name}.md`), renderCorrectionReport(report));
    summary.push({ slug, model, version: stageA.version, cached: b.cached, costUsd: report.stageB.costUsd, runMs: report.stageB.runMs, applied: report.edits.applied, bySource, rejected: report.edits.rejected, overCorrections: report.overCorrections.perEdit.length, listens: listens.length, stalePins: c.pins.stale.length, checks: checkResults.map((k) => `${k.label}: ${k.status}`), vtt: report.files.vtt, report: join(dir, `${name}.md`) });
  }
  console.log(JSON.stringify({ model, runUsd: budget.run, monthUsd: budget.month, runCapUsd: budget.runCap === Infinity ? null : budget.runCap, dryRun: !!args.dryRun, episodes: summary }, null, 1));
}

// Stage C only: needs a completed stage B with the current cache key (else say which stage is stale).
async function cachedStageB(x, ctx, { slug, version, model, input }) {
  const plan = { model, ...(await correctionPlan(x, ctx, { slug, version, model, input })) };
  const row = await store.correctionRun(x.db, { showId: ctx.show.id, slug, version: plan.v.version, model, cacheKey: plan.cacheKey });
  if (row?.status !== 'completed') throw new Error(`stage B for ${slug} (${model}) is stale or missing; run "correct" (free when the model's answer to the same question is already stored)`);
  return { cached: true, doc: JSON.parse(await x.media.get(row.r2_key)), plan };
}
const render = (args) => correct(args, { stageCOnly: true });

// Stage D for episodes whose stage B is current: re-renders stage C (free), then chapters + topics.
async function chapters(args) {
  const ctx = context(args);
  const x = io(ctx.show);
  x.llmKey = process.env[ctx.config.correction.gateway.keyEnv];
  const model = args.model || ctx.config.chapters?.model || ctx.config.correction.model;
  const { inputs, missing } = await loadInputsD1(x.db, ctx.show.id, nums(args));
  if (missing.length) throw new Error(`no such episode: ${missing.join(', ')}`);
  const budget = await budgetFor(x, ctx, args.maxUsd != null ? Number(args.maxUsd) : undefined);
  const summary = [];
  for (const input of inputs) {
    const slug = input.episode.slug;
    try {
      const b = await cachedStageB(x, ctx, { slug, version: args.version ? Number(args.version) : null, model: args.correctionModel || ctx.config.correction.model, input });
      const c = await runStageC(x, ctx, { slug, input, stageA: b.plan.v, stageB: b.doc, model: b.doc.model, title: input.episode.title });
      const d = { slug, version: b.plan.v.version, model, title: input.episode.title, cues: c.cues, intro: input.episode.summary };
      if (args.dryRun) {
        const plan = await chaptersPlan(ctx, d);
        const stored = !!(await x.media.get(`${ctx.show.r2Prefix}transcripts/versions/${slug}/${d.version}/chapters/${modelTag(model)}-${plan.key.slice(0, 16)}.answer.json`));
        if (!stored) { budget.check(plan.estimate.usd, `${slug} chapters ${model}`); budget.spend(plan.estimate.usd); }
        summary.push({ slug, version: d.version, model, lines: plan.lines.length, estimate: plan.estimate, stored });
        continue;
      }
      const r = await runStageD(x, ctx, { ...d, base: c.keys.json.replace(/\.json$/, ''), force: !!args.force, budget });
      summary.push({ slug, version: d.version, model, replayed: r.replayed, costUsd: r.doc.costUsd, chapters: r.doc.chapters.length, chaptersRefused: r.doc.chaptersRefused, topics: r.doc.topics.map((t) => t.name), topicsRefused: r.doc.topicsRefused, summary: r.doc.summary, summaryRefused: r.doc.summaryRefused, note: r.doc.note,
        description: renderChapterLines(r.doc.chapters), files: Object.fromEntries(Object.entries(r.keys).map(([k, v]) => [k, `${ctx.show.environments.production.mediaOrigin}/${v}`])) });
    } catch (e) { summary.push({ slug, model, error: e.message }); }
  }
  console.log(JSON.stringify({ model, runUsd: budget.run, monthUsd: budget.month, runCapUsd: budget.runCap === Infinity ? null : budget.runCap, dryRun: !!args.dryRun, episodes: summary }, null, 1));
}

export function renderCorrectionReport(r) {
  const t = (ms) => ts(ms);
  const L = [`# ${r.episode.title}: correction pass (${r.model})`, '',
    `Stage A: transcription v${r.stageA.version} (${r.stageA.providerId}), ${r.stageA.seeds} seeds. Stage B: ${r.model} via ${r.gateway}, ${r.stageB.chunks} chunks, ${r.stageB.cached ? `cached (originally $${r.stageB.originalCostUsd}, ${Math.round(r.stageB.originalRunMs / 1000)}s)` : `$${r.stageB.costUsd}, ${Math.round(r.stageB.runMs / 1000)}s`}, tokens in ${r.stageB.usage.input} / out ${r.stageB.usage.output}.`, '',
    `Edits applied: ${r.edits.applied} (${Object.entries(r.edits.bySource).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}). Rejected: ${r.edits.rejected}${r.edits.noops ? ` (plus ${r.edits.noops} no-ops: identical old and new text)` : ''}. Under the confidence floor: ${r.edits.byLane.dictionary} by dictionary, ${r.edits.byLane.soundsAlike} by sound. Dictionary spellings fixed by code: ${r.edits.normalised}.${r.edits.replayed ? ' Replayed from the stored answer (no model call).' : ''} Over-correction flags: ${r.overCorrections.perEdit.length}. Needs a listen: ${r.listens.length}. Stale pins: ${r.pins.stale.length}.`, '',
    `Captions: ${r.files.vtt}`, '', '## Checks', '', '| Item | Status | Evidence |', '|---|---|---|', ...r.checks.map((k) => `| ${k.label} | **${k.status}** | ${String(k.evidence).replace(/\|/g, '\\|')} |`), '',
    '## Applied edits', '', '| Time | Old | New | Source | Conf | Reason | Over-correction |', '|---|---|---|---|---|---|---|',
    ...r.applied.map((e) => `| ${t(e.ms)} | ${e.old} | ${e.new} | ${e.source} | ${e.confidence} | ${String(e.reason).replace(/\|/g, '/')} | ${e.overCorrection ? (e.overCorrection.soundsAlike ? 'flag (sounds alike)' : '**flag (does not sound alike)**') : ''} |`),
    '', '## Rejected edits', '', '| Time | Old | New | Source | Conf | Why rejected |', '|---|---|---|---|---|---|', ...r.rejected.map((e) => `| ${t(e.ms)} | ${e.old} | ${e.new} | ${e.source} | ${e.confidence} | ${e.why} |`),
    '', '## Needs a listen', '', '| Id | Time | Words | Note | Resolution |', '|---|---|---|---|---|', ...r.listens.map((l) => `| ${l.id} | ${l.time} | ${l.words} | ${String(l.note).replace(/\|/g, '/')} | ${l.resolution ? `${l.resolution.decision}${l.resolution.fix_id ? ` (fix ${l.resolution.fix_id})` : ''}` : 'open'} |`),
    '', '## Over-correction report (stage A vs stage B, seeded terms)', '', '| Time | Old | New | Seeded term | Sounds alike |', '|---|---|---|---|---|', ...r.overCorrections.diff.map((k) => `| ${t(k.ms)} | ${k.old} | ${k.new} | ${k.terms.join(', ')} | ${k.soundsAlike ? 'yes' : '**no**'} |`),
    '', '## Pinned corrections', '', `Applied: ${r.pins.applied.map((p) => `#${p.id} ${p.at ?? `seg ${p.segment}`} "${p.old}" -> "${p.new}"`).join('; ') || 'none'}`, `Stale (skipped, never forced): ${r.pins.stale.map((p) => `#${p.id} ${p.at} "${p.old}" (${p.reason})`).join('; ') || 'none'}`,
    '', `Speakers: ${r.speakers.map((s) => `${s.label} → ${s.name}`).join(', ')}${r.speakerDoubts.length ? ` (doubts: ${r.speakerDoubts.join('; ')})` : ''}`, ''];
  return L.join('\n');
}

const COMMANDS = { seeds, estimate, run, sync, status, diff, promote, unpromote, correct, render, chapters, fix, fixes: fixesCmd, stale: staleCmd };
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  const cmd = COMMANDS[args._[0]];
  if (!cmd) { console.error(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n')); process.exit(2); }
  cmd(args).catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}
