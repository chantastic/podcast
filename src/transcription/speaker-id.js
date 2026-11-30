import { nameSpeakersFromPeople } from './result.js';
// AssemblyAI Speaker Identification (Speech Understanding). Used on group episodes only:
//   - Before transcription, if metadata says the episode is a group, include it on the original request
//     (`speech_understanding.request.speaker_identification`, effort "low").
//   - After stage A, if that did not run, 3+ voices are present, and the host never introduced themselves,
//     send a follow-up to the Speech Understanding API with the existing transcript_id (no re-transcription).
// Single-guest episodes (one guest, no second host/cohost) skip both. Medium effort is never used.
// https://www.assemblyai.com/docs/speech-understanding/speaker-identification

const TITLE = "(?:(?:mr|mrs|ms|dr)\\.?\\s+)?";
const esc = (n) => String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const UNDERSTANDING_URL = 'https://llm-gateway.assemblyai.com/v1/understanding';
export const SPEAKER_ID_EFFORT = 'low';

const isHostRole = (role) => role === 'host' || role === 'cohost';
const isGuestRole = (role) => role === 'guest' || role === 'panel';

// Group: more than one credited guest, a panel, or 3+ credited people (host + cohost + guest).
// A single host and a single guest is not a group, even if the recogniser later splits a bumper off.
export function isGroupEpisode(people = []) {
  const list = people.filter(Boolean);
  const guests = list.filter((p) => isGuestRole(p.role) || (!isHostRole(p.role) && p.role && p.role !== 'sponsor'));
  const unique = new Set(list.map((p) => p.slug || p.name).filter(Boolean));
  return guests.length > 1 || list.some((p) => p.role === 'panel') || unique.size >= 3;
}

export function speakerIdRate(pricing) {
  return Number(pricing?.usdPerHour?.speakerIdUsdPerHour ?? pricing?.speakerIdUsdPerHour ?? 0);
}

export function speakerIdCandidates(people = []) {
  const seen = new Set();
  const out = [];
  for (const p of people) {
    const name = p.name;
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const role = p.role || 'guest';
    const description = isHostRole(role)
      ? (role === 'cohost' || p.slug === 'chantastic' ? 'Cohost of the show' : 'Host of the show')
      : 'Guest on this episode';
    out.push({ name, description });
  }
  return out;
}

export function speakerIdentificationRequest(people, { effort = SPEAKER_ID_EFFORT } = {}) {
  return {
    speaker_type: 'name',
    speakers: speakerIdCandidates(people),
    effort: effort === 'medium' ? SPEAKER_ID_EFFORT : (effort || SPEAKER_ID_EFFORT),
  };
}

const spoken = (p) => [p.name, ...(p.aliases || []).filter((x) => !x.kind || x.kind === 'spoken').map((x) => (typeof x === 'string' ? x : x.alias))].filter(Boolean);

export function hasHostIntroduction(segments = [], people = [], { introMs = 180000 } = {}) {
  const host = people.find((p) => p.role === 'host');
  if (!host) return false;
  const names = spoken(host).map((n) => esc(n.toLowerCase())).join('|');
  if (!names) return false;
  const said = new RegExp(`\\b(?:(?:i'm|i am|this is|my name is)(?:,?\\s+your host,?)?|your host,?)\\s+${TITLE}(?:${names})\\b`, 'i');
  return segments.some((s) => s.start_ms <= introMs && said.test(s.text));
}

// Distinct voices with at least 30s of talk (same floor as nameSpeakersFromPeople).
export function voiceCount(segments = []) {
  const talk = new Map();
  for (const s of segments) {
    const ms = (s.end_ms ?? s.end ?? 0) - (s.start_ms ?? s.start ?? 0);
    talk.set(s.speaker, (talk.get(s.speaker) || 0) + ms);
  }
  return [...talk.values()].filter((ms) => ms >= 30000).length;
}

// Follow-up only when metadata did not already request identification, there are 3+ voices, and no host intro.
export function shouldFollowUpSpeakerId(segments, people, { alreadyRequested = false } = {}) {
  if (alreadyRequested) return false;
  return voiceCount(segments) >= 3 && !hasHostIntroduction(segments, people);
}

export function speakerIdFromTranscript(raw) {
  const su = raw?.speech_understanding || {};
  const resp = su.response || su;
  return resp?.speaker_identification || null;
}

// Prefer letter labels (A, B, C). If the provider already replaced them with names, invert the mapping.
export function diarizedSpeaker(utterance, mapping) {
  const speaker = utterance?.speaker;
  if (speaker == null) return speaker;
  if (mapping && Object.prototype.hasOwnProperty.call(mapping, speaker)) return speaker;
  if (mapping) {
    const invert = Object.fromEntries(Object.entries(mapping).map(([label, name]) => [name, label]));
    if (invert[speaker]) return invert[speaker];
  }
  return speaker;
}

export function applySpeakerIdMapping(named, mapping, people = []) {
  if (!mapping || !named) return named;
  const byName = new Map();
  for (const p of people) {
    for (const n of spoken(p)) if (n) byName.set(n.toLowerCase(), p);
  }
  const speakers = (named.speakers || []).map((s) => {
    const sidName = mapping[s.label];
    if (!sidName || sidName === s.label) return s;
    const person = byName.get(String(sidName).toLowerCase());
    // Only someone credited on this episode. A name from anywhere else is ignored and the label keeps what the
    // transcript's own words gave it (episode 3: an ad read was named after a co-host who is not on that episode).
    if (!person) return s;
    return { ...s, name: person.name, slug: person.slug };
  });
  const speakerMap = Object.fromEntries(speakers.map((s) => [s.label, s.name]));
  const segments = (named.segments || []).map((s) => ({ ...s, speaker_name: speakerMap[s.speaker] || s.speaker_name }));
  const matches = { ...(named.matches || {}) };
  const doubts = [...(named.doubts || [])];
  for (const s of speakers) {
    const sidName = mapping[s.label], was = named.matches?.[s.label];
    const used = !!sidName && sidName !== s.label && byName.has(String(sidName).toLowerCase());
    if (sidName && sidName !== s.label && !used) doubts.push(`speaker ${s.label}: speaker identification said "${sidName}", who is not credited on this episode; ignored`);
    if (used && was?.slug && was.slug !== s.slug) doubts.push(`speaker ${s.label}: speaker identification says ${s.name}; the transcript's words suggested ${was.name}`);
    matches[s.label] = { ...(was || {}), name: s.name, slug: s.slug, by: used ? 'speaker identification' : was?.by };
  }
  // A doubt about a label that speaker identification has since named no longer applies.
  const named_ = new Set(speakers.filter((s) => matches[s.label].by === 'speaker identification').map((s) => s.label));
  const hostSlugs = new Set(people.filter((p) => p.role === 'host').map((p) => p.slug));
  const hostNamed = speakers.some((x) => named_.has(x.label) && hostSlugs.has(x.slug));
  return { ...named, speakers, speakerMap, segments, matches, doubts: doubts.filter((d) => !(hostNamed && /^host /.test(d))).filter((d) => { const m = /^speaker (\S+): \d+s (?:not attributed|opening read)/.exec(d); return !(m && named_.has(m[1])); }) };
}

export async function identifySpeakers(fetchFn, apiKey, { transcriptId, people, effort = SPEAKER_ID_EFFORT }) {
  if (!apiKey) throw new Error('ASSEMBLYAI_API_KEY is not set');
  const speaker_identification = speakerIdentificationRequest(people, { effort });
  const body = { transcript_id: transcriptId, speech_understanding: { request: { speaker_identification } } };
  const res = await fetchFn(UNDERSTANDING_URL, { method: 'POST', headers: { authorization: apiKey, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 500) }; }
  if (!res.ok) throw new Error(`AssemblyAI Speaker Identification: HTTP ${res.status} ${data?.error || ''}`.trim());
  return data;
}

// The one place speakers are named, for every stage. The transcript's own words first (nameSpeakersFromPeople), then
// Speaker Identification over the top when the episode has it: in the raw result (requested with the transcription)
// or in the sidecar a follow-up wrote. `segments` are speaker turns in transcript order; they come back with letter
// labels and names.
export function nameEpisodeSpeakers(raw, segments, people, options = {}, sidecar = null) {
  const mapping = (speakerIdFromTranscript(raw) || speakerIdFromTranscript(sidecar?.response || sidecar))?.mapping || null;
  const lettered = segments.map((s) => ({ ...s, speaker: diarizedSpeaker(s, mapping) }));
  const named = nameSpeakersFromPeople(lettered, people, options);
  return mapping ? applySpeakerIdMapping(named, mapping, people) : named;
}
export const speakerIdSidecarKey = (show, slug, version) => `${show.r2Prefix}transcripts/versions/${slug}/${version}/speaker-id.json`;
export async function readSpeakerIdSidecar(io, show, slug, version) {
  const doc = await io.media.get(speakerIdSidecarKey(show, slug, version));
  try { return doc ? JSON.parse(doc) : null; } catch { return null; }
}
