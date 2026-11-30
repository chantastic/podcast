// Registry of shows hosted by this Worker. Add a show by adding shows/<id>.json and importing it here.
import reactpodcast from './reactpodcast.json';
import reactpodcastTranscription from './transcription/reactpodcast.json';

export const SHOWS = [reactpodcast];
// Transcript re-run settings per show id (src/transcription, src/jobs/transcribe.js).
export const TRANSCRIPTION = { reactpodcast: reactpodcastTranscription };

// hostname -> { show, envName, env, role }
export function resolveHost(hostname) {
  for (const show of SHOWS) {
    for (const [envName, env] of Object.entries(show.environments)) {
      const role = env.hostnames[hostname];
      if (role) return { show, envName, env: { ...env, name: envName, block: !env.indexable }, role };
    }
  }
  return null;
}
