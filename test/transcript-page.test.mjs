// The page shows a transcript by speaker, however small the stored segments are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderTranscriptHtml, PAGE_PARAGRAPH } from '../src/transcripts.js';

const seg = (speaker, name, start, text) => ({ speaker, speaker_name: name, start_ms: start, end_ms: start + 2000, text });
const paras = (html) => html.split('\n').filter((l) => l.startsWith('<p'));

test('caption-sized segments from one speaker read as one paragraph', () => {
  const html = renderTranscriptHtml([seg('A', 'chantastic', 0, 'Welcome to the show.'), seg('A', 'chantastic', 2000, 'How are you doing today?'), seg('B', 'Ken Wheeler', 5000, 'What up, what up?'), seg('B', 'Ken Wheeler', 7000, 'Great to be here.'), seg('A', 'chantastic', 9000, 'Good.')],
    { speakers: [{ label: 'A', slug: 'chantastic' }] });
  assert.deepEqual(paras(html), [
    '<p><a class="t" href="#t=00:00">[00:00:00]</a> <a href="/people/chantastic">chantastic</a>: Welcome to the show. How are you doing today?</p>',
    '<p><a class="t" href="#t=00:05">[00:00:05]</a> Ken Wheeler: What up, what up? Great to be here.</p>',
    '<p><a class="t" href="#t=00:09">[00:00:09]</a> <a href="/people/chantastic">chantastic</a>: Good.</p>',
  ]);
});
test('a long turn breaks into paragraphs with their own timestamps; the name is on the first only', () => {
  const sentence = 'This is a sentence of a fairly ordinary length for someone talking on a podcast.';
  const segs = Array.from({ length: 30 }, (_, i) => seg('B', 'Ken Wheeler', i * 4000, sentence));
  const out = paras(renderTranscriptHtml(segs));
  assert.ok(out.length >= 3 && out.length <= 5, `${out.length} paragraphs`);
  assert.match(out[0], /^<p><a class="t" href="#t=00:00">\[00:00:00\]<\/a> Ken Wheeler: This is/);
  for (const p of out.slice(1)) { assert.match(p, /^<p class="cont"><a class="t" href="#t=\d\d:\d\d">\[\d\d:\d\d:\d\d\]<\/a> This is/); assert.ok(!p.includes('Ken Wheeler')); }
  for (const p of out) assert.ok(p.replace(/<[^>]+>/g, '').length <= PAGE_PARAGRAPH + 40);
  assert.equal(out.join(' ').match(/This is a sentence/g).length, 30, 'no sentence lost');
});
test('segments that are already one per turn render as before', () => {
  const html = renderTranscriptHtml([seg('A', 'Michael Jackson', 6000, 'x'.repeat(2000)), seg('B', 'Ken Wheeler', 38000, 'What up?')]);
  assert.equal(paras(html).length, 2);
  assert.match(paras(html)[0], /^<p><a class="t" href="#t=00:06">\[00:00:06\]<\/a> Michael Jackson: x{2000}<\/p>$/);
});

// The grouping is for reading on the page only. Anything played along with the audio keeps one entry per sentence.
test('captions keep one cue per stored sentence; only the page groups them', async () => {
  const { renderWebVtt, renderSrt } = await import('../src/transcripts.js');
  const { renderPodcastJson } = await import('../src/transcription/exporters.js');
  const segs = [seg('B', 'Sara Vieira', 422000, 'Uh, yeah, at the beginning we were using Redux, then we changed to, uh, Apollo.'), seg('B', 'Sara Vieira', 425000, "And I've actually never used Relay in my life."),
    seg('B', 'Sara Vieira', 428000, "I have no idea if it's actually better, worse, just different, interesting. No idea."), seg('B', 'Sara Vieira', 435000, "I've only used Apollo."), seg('A', 'chantastic', 446000, "We aren't. So sad.")];
  assert.equal(paras(renderTranscriptHtml(segs)).length, 2, 'page: one paragraph per speaker turn');
  assert.equal(renderWebVtt(segs).match(/ --> /g).length, 5, 'vtt: one cue per sentence');
  assert.equal(renderSrt(segs).match(/ --> /g).length, 5, 'srt: one cue per sentence');
  assert.equal(JSON.parse(renderPodcastJson(segs)).segments.length, 5, 'podcast json: one segment per sentence');
  assert.match(renderWebVtt(segs), /00:07:05\.000 --> 00:07:07\.000\n<v Sara Vieira>And I've actually never used Relay in my life\./);
});
