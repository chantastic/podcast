# Transcript workflow (PR E + step 3)

Principles: a previous transcript is never an input, and nobody edits a transcript. Fixes are changes to the inputs
(seed, note or pin fixes) and the workflow re-runs. Everything is staged: drafts live in `transcript_versions`,
`transcript_corrections` (D1) and `<prefix>transcripts/versions/<slug>/...` (R2, sent with `x-robots-tag: noindex`).
The live `transcripts` row is kept as the previous version (rollback) and is not changed by any of this.

## Stages
| Stage | What | Cached by | Re-runs after |
|---|---|---|---|
| A | AssemblyAI transcription with the lean seed list (`run`/`sync`) | audio hash + seeds + model + request params | a seed fix |
| B | LLM correction pass: model proposes edits, code validates and applies them (`correct`) | stage A result + seeds + notes evidence + model + prompt version + chunk size + thresholds | a seed or note fix |
| C | pins, then VTT/Markdown/HTML/JSON render (`correct`/`render`) | (always re-runs, no API cost; file names carry a content hash) | any fix |
| D | chapters and topics: model points at transcript lines, code checks and writes them (`chapters`) | the stage C text + model + prompt version | anything that changes the text |

R2 keeps the raw AssemblyAI JSON (`versions/<slug>/<v>.json`), the stage B edit list (`versions/<slug>/<v>/correct/<model>-<key>.json`)
and the stage C files (`versions/<slug>/<v>.<model>.<hash>.{vtt,md,html,json}`). Staged objects under `transcripts/versions/`
are served with `x-robots-tag: noindex` and `cache-control: no-cache`.

Git copies of those job records, for review in the repo, live on the orphan [`records`](https://github.com/chantastic/podcast/tree/records) branch (never merged into code): `reactpodcast/trials/` and `reactpodcast/runs/batch-N/` (`<episode>.stage-b.json`, `<episode>.stage-c.json`, and selected caption files).

## Record shapes (model-independent)

The reviewing model's name is a value, not a different schema. Opus 5.5, GLM-5.3 and Gemma write the same stage B and
stage C documents. Fields that carry the model: `model` on the document and on each edit or listen note; `cacheKey`
(the fingerprint in `correctionPlan` includes the model name, plus seeds, evidence, settings, the prompt rules and
`OUTPUT_SCHEMA`); and the R2 file name (`<model>-<cacheKey prefix>` for stage B, `<v>.<model>.<hash>` for stage C).

The model must return JSON matching `OUTPUT_SCHEMA` in `src/transcription/correct.js` (`edits[]` and `listen[]`). The
same file's `validateEdit` accepts or rejects each edit. `runStageB` writes the stored stage B record; `runStageC`
writes the stage C JSON. Formal schemas: `schemas/transcript-stage-b.schema.json` and
`schemas/transcript-stage-c.schema.json`.

The stored stage B record lists every proposal under `applied` or `rejected` (rejected entries have `why` from
`validateEdit`). `calls[].edits` and `calls[].listen` are per-chunk counts only; the raw model payload is not kept.
Stage C JSON has `pins.applied` / `pins.stale`, `speakers`, `doubts` (speaker-assignment notes from
`nameSpeakersFromPeople` in `src/transcription/result.js`), speaker-turn `segments` (page, markdown, html) and
sentence-level `cues` (VTT).

## Lean seeds (stage A key terms)
`src/transcription/seeds.js`, sources only: (a) guests and hosts (names, `spoken`/`former_name` aliases), (b) people named
in link text, (c) product/library/company names from link text, (d) sponsor names, (e) the show `glossary` (lean:
show-wide terms only, e.g. Chantastic, React Podcast, spec.fm) plus show-scope seed fixes, (f) per-episode seeds
(`episode_terms`, written by `fix seed`). Visible link text only, never hrefs; proper nouns only (no "Reducers", no
dictionary words or their inflections); no URLs, and domains only when the domain is a glossary term or the guest's own
site shown as link text. No prompt, no title or description words. The glossary decides casing. The seed count is logged;
episodes over `seedLimit` are flagged. Review: `node scripts/transcribe.mjs seeds` -> `data/<show>/seed-terms.{json,md}`.

## Correction pass (stage B)
`src/transcription/correct.js`. Input: the new stage A transcript only. Evidence per ~15-minute chunk (split on segment
boundaries, previous chunk's last segments as read-only context): numbered segments with low-confidence words marked
(`config.correction.lowConfidence`), the seed list, and the notes + description with URLs stripped (the only place the
description is used). Output: edits `{segment, old, new, source: seed|notes|model-knowledge, reason, confidence}` and
"needs a listen" notes. Code rejects: old text that is not in the segment (or is there more than once), punctuation
changes, seed/notes edits whose new words are not in the seeds/notes, model-knowledge edits under
`modelKnowledgeMinConfidence`, and ordinary-word changes on words not marked low-confidence (casing-only fixes are
allowed).

Validation details (from the gemma trial on 61, 51 and 67, where correct edits were refused):

- **Matching ignores the punctuation around a word.** The model writes `swizzets.com`, the transcript has
  `swizzets.com,`. The edit applies and the transcript keeps its own comma.
- **Not ordinary words:** a handle (`@swizec`), a domain, or a seed term, even in lower case. Possessives count as
  their name (`Weststrate's` is backed by the seed `Weststrate`).
- **An initial written out** may lose its full stop (`M. Westrata's` to `Michel Weststrate's`).
- **Word count** may change only to rejoin a name the recogniser split, doubled or spelled out (`Men Dix` to `Mendix`,
  `C# sharp` to `C#`, a handle said letter by letter). It needs either new words that are a name from the seeds or
  notes, or every dropped word marked low-confidence. Limits: at most 12 words in, 6 out, 2 more than before
  (`COUNT_CHANGE`). `on to` to `onto` is refused. Word times stay real: replaced words share the span they replace.
- **No-ops** (identical old and new) are checked first and marked `noop: true` in `rejected`, so reports count them
  apart from real rejections.

Applied edits record `replaced` (the transcript's tokens) and `tokens` (what they became); stage C replays those.

### The confidence floor and its two lanes

A `model-knowledge` edit needs `modelKnowledgeMinConfidence` (0.9). Under that it is applied only when code, not the
model's label, finds a reason:

| Lane | Needs | Config |
|---|---|---|
| `dictionary` | the new words are dictionary terms, they sound like the old words, confidence at least 0.6 | `dictionaryMinConfidence` |
| `evidence` | the new words are in the seeds or notes (found by code, whatever source the model wrote), they sound like the old words, confidence at least 0.6 | `dictionaryMinConfidence` |
| `sounds-alike` | the new words sound like the old words, confidence at least 0.75 | `soundsAlikeMinConfidence` |

Evidence also includes **everyone the show has credited on any episode** (`store.showPeople`). A past guest is often
mentioned later, and their name is in no hint list or notes for that episode. All the new words must come from one
person's name. This list is never sent to the recogniser or shown to the model; it only decides whether a name the
model proposed on its own may be applied. From the trial: `Saranya Barak` to `Saron Yitbarek` (guest of episode 50,
mentioned in 61) and `Sebastien Marc Boguet` to `Sebastian Markbåge` (guest of 27, mentioned in 51).

From batch 1 (episodes 1-10):

- **A dictionary term in another casing** is written the dictionary's way: the model proposes `Glamor`, the record
  says `glamor`. A `notes` or `seed` label is accepted when the new words are dictionary terms or one credited person.
- **A join needs no evidence:** `React XP` to `ReactXP`, `Think Mill` to `Thinkmill`. Same letters, the spaces go, and
  the result is a name (not `on to` to `onto`). It still has to clear the floor or a lane.
- **Someone credited on this episode** passes at 0.75 without the sound test: `Well, Hayes, thank you` for the guest
  Ives. A name from another episode still has to sound like what was heard.

A name nobody has written down anywhere stays refused. Verify it, add a note on that episode, and run `correct` again.

**Cost estimates** use what the model really wrote per input token on completed runs, plus half again, once three paid
runs exist for that model (`estimate.basis: "observed (N runs)"`). Before that they use `estOutputTokensPerChunk`,
which put Opus at about three times its real cost.

A `seed` or `notes` edit under 0.9 is held to the same test: it must sound like the old words and reach 0.6. In the
trial a mis-cased seed got `JAMstack` changed to `JAMStack` at 0.5.

An edit let through this way carries `lane` in the record and is counted in the report. Unset either config value to
close that lane. The sound test is `soundsAlike` in `src/transcription/diff.js`; it is deliberately crude
(`copyright` and `copy-on-write` do not pass).

### Replay: a rule change does not pay the model again

Stage B keeps two things apart:

- **The question** (`proposalKey`): the transcript, seeds, notes, model, prompt and settings. The model's answer is
  stored once as `<model>-<proposalKey>.proposals.json`.
- **The judgement** (`cacheKey`): the question plus `VALIDATOR_VERSION`, the lane thresholds and the dictionary.

Change a validator rule, a threshold or the dictionary and `correct` finds the stored answer, judges it again and
writes a new record with `replay` set, `costUsd` 0 and no gateway call. Change the prompt, seeds, notes or model and
the question is new, so the model is called. `--force` always calls it. Records from before this split are read back
from their applied and rejected lists (`replay.from: "record"`).

## Stale flags

A fix marks its episode stale from the stage it feeds (seed: A, note: B, pin: C). The flag moves on as stages run:

- A transcription finishes (`sync`): a flag at A becomes B, if that version was submitted after the flag was last
  raised. Before this, nothing cleared a flag at A and the next run paid to transcribe the episode again.
- `correct` clears a flag at B or C. It also clears a flag at A when the transcription it used was submitted after the
  flag was raised (an episode transcribed before this rule existed is cleared by re-running `correct`, which is free).
- `render` clears a flag at C only.
- A second fix on an already-stale episode moves the flag's `since` forward, so a transcription submitted between the
  two fixes does not count as covering the second.

## Spelling dictionary

`src/transcription/dictionary.js` plus the show's `dictionary` in `shows/transcription/<show>.json`. It says how a term
is written. It is not the hint list: hints go to the recogniser and stay lean; the dictionary never leaves the code.

- **Unambiguous terms are fixed by code** in stage C, after the model's edits and before pins: `Github` to `GitHub`,
  `low-dash` to `Lodash`, `Chantastic` to `chantastic`. Listed as `normalised` in the stage C record. Word times kept.
- **Ambiguous terms** (`ambiguous: true`: React, Flow, Relay, Spec) are also ordinary words. Code never rewrites them.
  They count as evidence when the correction model proposes them (the `dictionary` lane above).
- **A doubled symbol** is one term: `C# sharp` and `C#, sharp,` become `C#`.
- **An initial for a seeded name** is written out: with `Michel Weststrate` in the episode's seeds, `M. Weststrate's`
  becomes `Michel Weststrate's`. Only for full names in that episode's seeds.
- A show entry replaces a shared entry with the same term. `variants` are other spellings that always mean the term.

The shared list is short on purpose (about fifteen names any show might say: GitHub, YouTube, iOS). Everything about
a show's own field lives in that show's `dictionary`: for React Podcast, the React and web development terms, the
host, the network and sponsors. A second show starts with the short shared list and adds its own.

**When to add a term.** These transcripts do not have to be perfect, and this stays a general tool. Add a term when
the same miss shows up across several episodes; leave a one-off alone. Add it to the show unless a show on an
unrelated subject would need it too.

Timestamps and speakers are never modified. Speakers are named from the episode's people.

Gateway: AssemblyAI LLM Gateway (same key and balance as transcription; `config.correction.gateway`). The model is a
per-show config value (`config.correction.model`, pricing in `config.correction.models`). Correction cost counts against
the same run and month caps as transcription.

## Who is speaking

`nameSpeakersFromPeople` (`src/transcription/result.js`) turns the recogniser's labels (A, B, C) into the episode's
credited people. It uses only what is said, never a voice, and leaves what it cannot tell as `Speaker X` with a doubt
in the record. In order:

1. **Host:** the label that says "I'm <host>", "I am your host, <host>" or "this is <host>" in the first three
   minutes. Failing that, the first speaker, with a doubt.
2. **Everyone else, by evidence:** a self-introduction ("I'm Dan"), or being handed the floor: a turn that ends with a
   person's name, followed by a new voice ("...my guest today, Mr. James Long." then "Hello everyone"). A full name is
   strong evidence; a first name is weak and counts only when one credited person has it.
3. **One guest and no evidence:** the label that talks most. **One person and one real voice left:** each other.
4. **An opening read the recogniser split off** ("brought to you by..." before the host's introduction, one or two
   turns, under a minute): the host, with a doubt. A show whose sponsor reads are not the host's sets
   `openingRead: "sponsor"` and gets the label `Sponsor`.

**Speaker Identification** (AssemblyAI) goes over the top of these rules when an episode has it: group episodes
request it with the transcription, and a follow-up runs when three or more voices turn up with no host introduction.
`nameEpisodeSpeakers` (`src/transcription/speaker-id.js`) is the one function every stage calls. It reads the mapping
from the raw result or from the `speaker-id.json` sidecar beside the version, and uses a name only when that person is
credited on the episode. Where it disagrees with the words-only rules, it wins and the disagreement is recorded as a
doubt. In the trial on ten group episodes it was right on every credited voice, including a seven-voice panel; the
words-only rules had two people swapped on one episode and gave up on two.

Naming runs in stage C, so a change to these rules re-renders for free (`render`); no transcription or model call.

## Captions (cues) and the page (turns)

Both come from one source, the corrected word list (stage A words, stage B edits, pins). They are cut differently:

- **Page, markdown, html:** speaker turns, one paragraph per turn.
- **VTT:** sentence-level cues (`src/transcription/cues.js`, `toCues`). A caption app shows one cue at a time, so a
  three-minute turn is not usable as one cue.

Cue rules: never cross a speaker change; break at the end of a sentence; split a sentence longer than 84 characters or
7 seconds near its middle, at a comma, semicolon, colon or dash when one is close; join a cue under 1 second to its
neighbour in the same turn when the joined cue still fits. Every cue keeps its `<v Speaker>` tag. Limits can be set per
show as `cues: { maxChars, maxMs, minMs }` in `shows/transcription/<show>.json`.

Cue times are the real start of the first word and end of the last word. A pin keeps the word list lined up with the
text: words it does not touch keep their times, and the words it writes share the span of the words they replace. Only a
turn the provider returned without aligned words falls back to times spread by word length (`exact: false` on the cue).

Exporters (`src/transcription/exporters.js`) write the caption files other apps read. Each takes the same cues and
writes one open format, so the three files always agree:

| File | Format | Read by |
|---|---|---|
| `.vtt` | WebVTT with `<v Speaker>` tags | Apple Podcasts, browsers |
| `.srt` | SubRip, `Speaker: text` | YouTube, video tools |
| `.podcast.json` | Podcasting 2.0 transcript JSON 1.0.0 (`speaker`, `startTime`, `endTime` in seconds, `body`) | apps that read `<podcast:transcript type="application/json">` |

A new format is one more entry in `EXPORTERS`. Stage C writes all of them next to the md, html and record json.

The stage C json holds both `segments` (turns) and `cues`. Promotion puts the cues live, so the live
`/media/.../transcripts/<slug>.vtt` route serves sentence captions and the page joins them by speaker.

## Chapters and topics (stage D)

`src/transcription/chapters.js`. One model call per episode on the corrected transcript (stage C), after everything
else. Staged until the episode is promoted (see Promotion).

- **What the model sees.** The caption sentences joined into numbered lines: one speaker per line, at most half a
  minute each. A long answer still offers a chapter start every 30 seconds.
- **What it returns** (schema-constrained): `chapters: [{ line, title }]`, `topics: [{ name, kind }]` and `summary`. It never
  writes a time. Code reads the time off the line, so a chapter can only start where something was said.
- **Summary.** The same call also returns two or three sentences on what is discussed. Code keeps it only if it is
  80 to 400 characters, plain text, and every name in it (a capitalised word that does not start a sentence) is said
  in the episode or is in its title. Otherwise there is no summary and the record says why. It goes live with the
  chapters (migration 0012): a "What we cover" paragraph on the episode page and `abstract` in structured data. The
  hand-written episode description, the page's meta description and the feed are not touched.
  **Voice** is per show: `chapters.summaryStyle` in the show's transcription settings, in plain words, with an
  example if that helps. It shapes how the summary reads; the checks above do not change. Changing it asks the model
  again (a new question).
  **What it builds on:** the episode's opening lines (usually the host's spoken intro, already in the transcript)
  and the episode's stored summary, the intro the host wrote. The written intro is passed without links; the
  summary should build on it, not copy it, and names in it count as known for the name check.
- **What code checks.** Chapters: the line exists, they run in order, at least 2 minutes apart, title at most 60
  characters, no repeated titles, at most 20. The first chapter is always at zero (moved there if it starts in the
  opening minute; otherwise an "Introduction" chapter is added). Fewer than 3 usable chapters writes none, since players
  ignore fewer. Topics: the name must be said in the episode, whole words, any casing; at most 15. What fails is
  listed with a reason in the record and never repaired.
- **Files**, beside the stage C files: `.d.json` (the record, `schemas/transcript-stage-d.schema.json`),
  `.chapters.json` (Podcasting 2.0 chapters, for `<podcast:chapters>`), `.chapters.txt` (`00:00:00 Title` lines for
  the description, which Apple Podcasts, Spotify and YouTube read).
- **Cost and replay.** About 10 cents an episode with Opus (roughly 25,000 tokens in, under 1,000 out). The answer
  is stored once per question (the lines, the model, the rules), so running again is free, and changing the checks
  (`chapters` in the show's transcription settings: `minGapMs`, `maxChapters`, `maxTopics`...) re-judges the stored
  answer for nothing. A corrected word or a pin changes the lines, so that episode is asked again. Spend counts
  toward the same run and month caps; it is recorded in `transcript_corrections` with the model written as
  `chapters:<model>` so stage B's estimates do not learn from it.
- **Run:** `node scripts/transcribe.mjs chapters 61 51 67 [--dry-run]`. Needs a current stage B for the episode.
  `--dry-run` sends nothing to the model. It does re-render the stage C files, which is free and writes the same
  content to the same content-hashed names.

Kept general on purpose: no show-specific rules, no title style beyond "short, in the speakers' words".

## Promotion (going live)

`src/transcription/promote.js`, table `transcript_promotions` (migration 0010). The only commands that write the live
`transcripts` table.

- `node scripts/transcribe.mjs promote 114 115 [--dry-run] [--who chan]` re-renders stage C (free), then puts its
  captions, text, speakers and file keys live. It needs a current stage B, and refuses while a pinned correction no
  longer lines up (`--force` to go ahead).
- **One statement switches the live row.** The new transcript is first built in `transcript_promotions` (large values
  arrive in chunks), with a copy of the live row as it was. A reader sees the old transcript or the new one.
- `node scripts/transcribe.mjs unpromote 114` takes the last promotion back: the live row becomes exactly what it was
  before (or is removed if there was none). Several promotions undo one at a time, newest first. Undo refuses if
  something else changed the live transcript since.
- The same render twice is skipped ("already live"). A dictionary change, a pin or a new correction makes a new
  render, so promoting again picks it up.
- No model or recogniser call; no cost. The feed's transcript tags follow the live row, so a first promotion adds
  them for that episode and moves the feed's build date.
- **Chapters and topics go with it.** If this render has a stage D record, its chapters and topics are written to
  the same live row in the same statement, and undo takes them back off. `--chapters` makes them first when the
  render has none (one model call, about 10 cents, under the caps). Without either, the episode goes live with no
  chapters; a render that changed (a dictionary term, a pin) needs its chapters made again.

The 20 episodes promoted on 2026-11-30 by a one-off script (1-16, 27, 51, 61, 67) have no row here; their backups are
with that script. Promoting them again through this command saves the then-live row like any other.

### Where chapters and topics show up (`src/chapters.js`)

Only for an episode whose live transcript has at least three chapters, the first at zero. Everything else is
byte-for-byte what it was.

| Place | What |
|---|---|
| Episode page | a Chapters list; each time seeks the player (the same `#t=` links as the transcript) |
| Page structured data | `keywords` and `about` from the topics; `hasPart` clips from the chapters |
| Feed item | `<podcast:chapters>` pointing at `/media/<prefix>chapters/<slug>.json` (served from D1), and a Chapters block of `00:00:00 Title` lines after the notes in `<description>` and `<content:encoded>`; the notes are trimmed to make room |

Migration 0011 adds `chapters` and `topics` to `transcripts` and `transcript_promotions`.

## Fixes (inputs)
```sh
node scripts/transcribe.mjs fix seed 51 "Mendix" --who chan --why "company Michel worked at"      # A, B, C (also episode_terms)
node scripts/transcribe.mjs fix seed - "chantastic" --scope show --who chan --why "host"          # show-wide
node scripts/transcribe.mjs fix note 67 "Packt" --who chan --why "publisher named at 45:13"         # B, C
node scripts/transcribe.mjs fix pin 51 24:59 "is like" "is like with MobX" --who chan --why "listened"   # C only
node scripts/transcribe.mjs fix listen 51 <listen-id> dismissed --who chan --why "audio is right"
node scripts/transcribe.mjs fix remove <id> --who chan --why "stand-in pin, no longer needed"
node scripts/transcribe.mjs fixes 51 ; node scripts/transcribe.mjs stale
```
Pins apply last and deterministically; a pin whose expected old text no longer matches is stale: skipped and listed in
every report, never forced. Note fixes are stage B evidence (and queued for the episode Links on approval; the live notes
are not changed here). Any fix marks the episode stale from the earliest stage it affects. `fix remove <id>` sets
`active = 0` (rows are kept) and marks stale from the same stage as adding that kind of fix.

## Running
```sh
node scripts/transcribe.mjs run 51 67 --dry-run ; ASSEMBLYAI_API_KEY=... node scripts/transcribe.mjs run 51 67 --max-usd 0.6
node scripts/transcribe.mjs sync --wait
node scripts/transcribe.mjs correct 61 51 67 --model claude-opus-5-5 --dry-run     # estimate only
ASSEMBLYAI_API_KEY=... node scripts/transcribe.mjs correct 61 51 67 --model claude-opus-5-5 --max-usd 1
node scripts/transcribe.mjs render 51 --model claude-opus-5-5                      # after a pin
```
Reports go to `--out` (default `/workspace/reactpodcast-archive/transcript-trial/correction/`): edits by source, rejected
edits with reasons, over-correction flags, "needs a listen" notes with their resolutions, stale pins, cost, run time and
the checklist in `data/<show>/trial-checks.json` (review only, never an input). Promotion is not part of this step.

## Safety
- **Speaker Identification**: group episodes (more than one credited guest, a panel, or 3+ credited people) include `speech_understanding.request.speaker_identification` (effort `low`) on the original AssemblyAI transcription request. Single-guest episodes skip it. If stage A then shows 3+ voices and no host introduction, a follow-up request is sent to the Speech Understanding API with the existing `transcript_id` (no re-transcription). Cost is `pricing.usdPerHour.speakerIdUsdPerHour` ($0.02) and counts toward the same run and month caps.
- **Caps**: `caps.runUsd`, `caps.monthUsd`, `caps.maxEpisodesPerRun`, plus `--max-usd`. Stage A (including Speaker Identification) and stage B are estimated
  before anything is sent and refused over a cap. Month spend = stage A attempts that reached the provider + stage B runs.
- **Failures** mark the version/correction `failed`; nothing is written to live.
- Worker jobs (`/_jobs/transcribe`, `/_jobs/transcribe-sync`) run stage A; stage B/C run from the CLI in this step.

## Pricing
Stage A: `pricing.usdPerHour` (AssemblyAI-STT-3.7 $0.21/hr + speaker labels $0.02/hr + keyterms $0.05/hr = $0.28/hr; no
prompt). Stage B: `correction.models.<id>.usdPerMTokens` from the LLM Gateway model list (in-region +10%). Re-check both
before a full run.
