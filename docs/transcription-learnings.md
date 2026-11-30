# Transcription: what each batch taught us

**Calibration (Chan, 2026-11-30).** The transcripts do not have to be perfect, and this must stay a general-purpose
tool. Do not chase single cases or casing. A finding earns a change only when it recurs across episodes: a rule if any
show would need it, a show dictionary term otherwise. Known small errors are accepted and not tracked. Per batch, look
for three things: did it run, are the speakers named, is a guest's or sponsor's name wrong.

The back catalog runs in small batches. After each one, every finding is filed here under one of two headings, with the
change it led to. The point is that a fix made for React Podcast also improves the next show, where it can.

- **General**: true for any show. Lands in code (`src/transcription/`), the shared dictionary, the prompt, or the cue
  rules.
- **This show**: true for React Podcast only. Lands in `shows/transcription/reactpodcast.json`, its seeds, or a note
  or pin on one episode.

When unsure, file it under this show. Promote it to general when a second show needs the same thing.

How a batch is reviewed: [docs/transcription.md](transcription.md). Records live on the orphan [`records`](https://github.com/chantastic/podcast/tree/records) branch (never merged into code): [`reactpodcast/trials/`](https://github.com/chantastic/podcast/tree/records/reactpodcast/trials) (trials) and [`reactpodcast/runs/batch-N/`](https://github.com/chantastic/podcast/tree/records/reactpodcast/runs) (batches: `<episode>.stage-b.json`, `<episode>.stage-c.json`, and selected caption files).

## Trials (episodes 61, 51, 67; gemma, GLM-5.3, Sonnet 5.5, Opus 5.5)

### General

| Finding | Change | Where |
|---|---|---|
| One caption per speaker turn gave cues over three minutes long | Sentence-level cues from the word list: 84 characters, 7 seconds, never across speakers | `cues.js` (#43) |
| Correct edits refused because the transcript had a comma or full stop attached | Old text matches without the punctuation around words | `correct.js` (#44) |
| A handle or a domain was treated as an ordinary word | Handles, domains and seed terms are never ordinary | `correct.js` (#44) |
| The recogniser doubles or splits a name ("C# sharp", "Men Dix") | Word count may change to rejoin a name, with evidence or low confidence | `correct.js` (#44) |
| A weak model proposed "and" to "and" 40 times; it read as 40 rejections | No-ops are counted apart | `correct.js` (#44) |
| A rule change meant paying the model again | The model's answer is stored apart from the judgement of it; rule changes replay for free | `correct.js` (#47) |
| Right edits sat just under the 0.9 floor (Lodash, Spec) | Lanes under the floor: dictionary term, seed or notes evidence, or sounds alike | `correct.js` (#47, #48) |
| A mis-cased seed got a correct word changed at 0.5 confidence | Seed and notes edits under 0.9 must sound like the original | `correct.js` (#48) |
| Casing of common tech terms varied run to run | Shared spelling dictionary, applied by code, never sent to the recogniser | `dictionary.js` (#47) |
| The model fixed a surname and left the initial ("M. Weststrate's") | An initial is written out for a name in the episode's seeds | `dictionary.js` (#48) |
| An episode already re-transcribed stayed flagged for transcription | A finished transcription moves the flag on | `store.js` (#48) |
| GLM-5.3 spent its output budget thinking; 8 of 13 chunks were cut off | Not used. A model that reasons at length needs a larger output budget before it is comparable | config |
| Sonnet 5.5 would not touch a name it thought might be a nickname | Opus 5.5 is the correction model | config |
| Heavy hinting caused wrong swaps (Mendix to MobX) | Hints stay lean: names and proper nouns only, no descriptions, no link addresses | `seeds.js` |
| Leaner hints made the recogniser hear the guest's first name inside his blog address | Open. A guest's own site may need to be evidence for the correction step | open |
| Names said on air but written nowhere are proposed correctly and refused | Between batches: verify each by search, add confirmed ones as notes, re-run those episodes | process |

### This show

| Finding | Change | Where |
|---|---|---|
| The host's name appeared in two casings and as two speaker labels | "chantastic", lower case, everywhere. "Michael Chan" only where said | show config (#46) |
| The network name in the sign-off came out "Speck" | "Spec" is a show seed and a show dictionary term | seeds, show config |
| The guest's handle on 61 was spelled out letter by letter | "@PhaniRajuyn" and "Rajuyn" are seeds on 61 | seeds |
| 61: blog address heard as "phani.github.io" | Note on 61 | note |
| 51: "copyright collections" for "copy-on-write collections" | Note on 51 | note |
| 51 at 3:36, 19:51 and 24:59 cannot be settled without listening | Open, for Chan | pin, when heard |

## Batch 1

Not run yet.

### General

### This show
