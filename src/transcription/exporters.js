// Exporters: the files other apps read. Each one takes the same caption cues (toCues in ./cues.js, cut from the raw
// recognition result with the accepted edits and pins applied) and writes one open format. Nothing here decides
// wording or timing; a cue comes out with the same text, times and speaker in all three.
//
//   vtt      WebVTT, <v Speaker> voice tags. Apple Podcasts, browsers.
//   srt      SubRip, "Speaker: text". YouTube and most video tools.
//   podcast  Podcasting 2.0 transcript JSON (podcast namespace, version 1.0.0): segments with speaker, startTime and
//            endTime in seconds, and body. For <podcast:transcript type="application/json">.
import { renderWebVtt, renderSrt, speakerLabel, cueTimes } from '../transcripts.js';

export const PODCAST_JSON_VERSION = '1.0.0';

export function renderPodcastJson(cues) {
  const segments = (cues || []).map((c) => {
    const { start, end } = cueTimes(c);
    return { speaker: speakerLabel(c), startTime: start / 1000, endTime: end / 1000, body: String(c.text ?? '').trim() };
  });
  return `${JSON.stringify({ version: PODCAST_JSON_VERSION, segments })}\n`;
}

export const EXPORTERS = {
  vtt: { ext: 'vtt', type: 'text/vtt; charset=utf-8', render: renderWebVtt },
  srt: { ext: 'srt', type: 'application/x-subrip; charset=utf-8', render: renderSrt },
  podcast: { ext: 'podcast.json', type: 'application/json; charset=utf-8', render: renderPodcastJson },
};

// [{ name, ext, type, body }] for every exporter, from one list of cues.
export const exportAll = (cues) => Object.entries(EXPORTERS).map(([name, x]) => ({ name, ext: x.ext, type: x.type, body: x.render(cues) }));
