import { describe, test, expect } from 'vitest';
import { clockTime, timestampHash, parseTimestampHash, renderTranscriptHtml, withSeekableTimestamps, clockToMs, renderWebVtt, renderSrt, formatVttTime, hasTimedSegments } from '../src/transcripts.js';
import { getTranscript, getEpisode, listEpisodes } from '../src/db.js';
import { env } from 'cloudflare:workers';
import { buildFeed } from '../src/feed.js';
import { notesEntities } from '../src/entities.js';
import { readFileSync } from 'node:fs';

const show = JSON.parse(readFileSync(new URL('../shows/reactpodcast.json', import.meta.url)));

describe('timestamp links', () => {
  test('clock is always HH:MM:SS (Birdcall display)', () => {
    expect(clockTime(0)).toBe('00:00:00');
    expect(clockTime(20510)).toBe('00:00:20');
    expect(clockTime(357580)).toBe('00:05:57');
    expect(clockTime(3723000)).toBe('01:02:03');
  });

  test('hash is #t=MM:SS under an hour and #t=H:MM:SS after', () => {
    expect(timestampHash(20510)).toBe('#t=00:20');
    expect(timestampHash(357580)).toBe('#t=05:57');
    expect(timestampHash(3723000)).toBe('#t=1:02:03');
    expect(parseTimestampHash('#t=00:20')).toBe(20);
    expect(parseTimestampHash('#t=05:57')).toBe(5 * 60 + 57);
    expect(parseTimestampHash('#t=1:02:03')).toBe(3723);
  });
});

describe('renderTranscriptHtml', () => {
  const segs = [
    { start_ms: 6660, end_ms: 20510, speaker: 'A', speaker_name: 'Sponsor', text: 'Brought to you by <React>.' },
    { start_ms: 20510, end_ms: 30000, speaker: 'B', speaker_name: 'Michael Chan', text: "I'm Chantastic." },
  ];
  const speakers = [
    { label: 'A', name: 'Sponsor', slug: null },
    { label: 'B', name: 'Michael Chan', slug: 'chantastic' },
  ];

  test('links named speakers and escapes text; sponsor stays plain', () => {
    const html = renderTranscriptHtml(segs, { speakers });
    expect(html).toContain('<a class="t" href="#t=00:06">[00:00:06]</a> Sponsor:');
    expect(html).toContain('<a href="/people/chantastic">Michael Chan</a>');
    expect(html).toContain('Brought to you by &lt;React&gt;.');
    expect(html).not.toContain('/people/sponsor');
  });

  test('generic labels are not people links', () => {
    const html = renderTranscriptHtml(
      [{ start_ms: 0, speaker: 'A', speaker_name: 'Speaker A', text: 'Hi' }],
      { speakers: [{ label: 'A', name: 'Speaker A', slug: null }] },
    );
    expect(html).toContain('Speaker A: Hi');
    expect(html).not.toContain('/people/');
  });
});

describe('D1 accessors', () => {
  test('getTranscript and hasTranscript for fixture rows', async () => {
    const t18 = await getTranscript(env.DB, 'reactpodcast', '18');
    expect(t18.speakers.map((s) => s.slug)).toEqual([null, 'chantastic', 'nikolai-tillmann']);
    const e18 = await getEpisode(env.DB, 'reactpodcast', '18');
    expect(e18.hasTranscript).toBe(true);
    expect(e18.transcriptVttKey).toBe('transcripts/18.vtt');
    expect(e18.transcriptHtml).toBeFalsy();
    const e1 = await getEpisode(env.DB, 'reactpodcast', '1');
    expect(e1.hasTranscript).toBe(false);
    const e112 = await getEpisode(env.DB, 'reactpodcast', '112');
    expect(e112.hasTranscript).toBe(true);
    expect(e112.transcriptHtml.length).toBeGreaterThan(100);
    const e14 = await getTranscript(env.DB, 'reactpodcast', '14');
    expect(e14.speakers.every((s) => s.slug == null)).toBe(true);
    expect(await getTranscript(env.DB, 'reactpodcast', '112')).toBeNull();
  });
});

describe('cue formats', () => {
  const segs = [
    { start_ms: 6660, end_ms: 20510, speaker: 'A', speaker_name: 'Sponsor', text: 'Brought to you by <React>.' },
    { start_ms: 20510, end_ms: 30000, speaker: 'B', speaker_name: 'Michael Chan', text: "I'm Chantastic." },
  ];
  test('WebVTT has speaker voice tags and escaped text', () => {
    const vtt = renderWebVtt(segs);
    expect(vtt).toMatch(/^WEBVTT\n/);
    expect(vtt).toContain('00:00:06.660 --> 00:00:20.510');
    expect(vtt).toContain('<v Sponsor>Brought to you by &lt;React&gt;.');
    expect(vtt).toContain("<v Michael Chan>I'm Chantastic.");
    expect(formatVttTime(0)).toBe('00:00:00.000');
  });
  test('SRT uses speaker labels and comma milliseconds', () => {
    const srt = renderSrt(segs);
    expect(srt).toContain('00:00:06,660 --> 00:00:20,510');
    expect(srt).toContain('Sponsor: Brought to you by <React>.');
    expect(srt).toContain("Michael Chan: I'm Chantastic.");
  });
  test('Simplecast [M:SS] timestamps become seek links; other brackets stay text', () => {
    const html = withSeekableTimestamps('<p>Kent: [0:03] Hello</p><p>[laughter]</p>');
    expect(html).toContain('<a class="t" href="#t=00:03">[0:03]</a>');
    expect(html).toContain('[laughter]');
    expect(clockToMs('0:03')).toBe(3000);
    expect(clockToMs('1:02:03')).toBe(3723000);
  });
  test('hasTimedSegments requires start_ms', () => {
    expect(hasTimedSegments({ segments: segs })).toBe(true);
    expect(hasTimedSegments({ segments: [] })).toBe(false);
    expect(hasTimedSegments(null)).toBe(false);
  });
});

describe('feed transcript tags', () => {
  test('timed episodes get VTT and SRT media tags; untimed episodes get none; no HTML tag', async () => {
    const envProd = { ...show.environments.production, name: 'production', block: true };
    const eps = await listEpisodes(env.DB, 'reactpodcast', { full: true });
    const xml = buildFeed(show, envProd, eps, { lastBuildDate: show.feedUpdatedAt, entities: await notesEntities(env.DB, 'reactpodcast') });
    expect(xml).not.toContain('type="text/html"');
    expect(xml).not.toContain('/episodes/18/transcript"');
    expect(xml).not.toContain('/episodes/112/transcript');
    expect(xml).not.toContain('/episodes/18/transcript.vtt');
    expect(xml).toContain('<podcast:transcript url="https://chantastic.fm/media/reactpodcast/transcripts/18.vtt" type="text/vtt"/>');
    expect(xml).toContain('<podcast:transcript url="https://chantastic.fm/media/reactpodcast/transcripts/18.srt" type="application/x-subrip"/>');
    expect(xml).toContain('<podcast:transcript url="https://chantastic.fm/media/reactpodcast/transcripts/14.vtt" type="text/vtt"/>');
    expect(xml).not.toContain('/transcripts/112.vtt');
    expect(xml).not.toContain('/transcripts/112.srt');
    expect(xml).toContain('<itunes:block>yes</itunes:block>');
    expect(xml).not.toContain('reactpodcast.com');
  });
});
