// AssemblyAI pre-recorded API (https://www.assemblyai.com/docs). Same model and options as the archive batch
// (speech_models ['assemblyai-stt-3-7'], speaker_labels, punctuate, format_text) plus the episode's hints:
// keyterms_prompt (<= 1000 terms, <= 6 words each) and prompt (a plain-language description of the episode).
export const API = 'https://api.assemblyai.com/v2';

export function requestBody({ audioUrl, model, keyterms = [], prompt, speakerLabels = true, webhook, speechUnderstanding }) {
  const body = { audio_url: audioUrl, speech_models: [model], speaker_labels: !!speakerLabels, punctuate: true, format_text: true };
  if (keyterms.length) body.keyterms_prompt = keyterms;
  if (prompt) body.prompt = prompt;
  if (speechUnderstanding) body.speech_understanding = speechUnderstanding;
  if (webhook?.url) {
    body.webhook_url = webhook.url;
    if (webhook.headerName && webhook.headerValue) { body.webhook_auth_header_name = webhook.headerName; body.webhook_auth_header_value = webhook.headerValue; }
  }
  return body;
}

async function call(fetchFn, apiKey, path, init = {}) {
  if (!apiKey) throw new Error('ASSEMBLYAI_API_KEY is not set');
  const res = await fetchFn(`${API}${path}`, { ...init, headers: { authorization: apiKey, 'content-type': 'application/json', ...(init.headers || {}) } });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 500) }; }
  if (!res.ok) throw new Error(`AssemblyAI ${init.method || 'GET'} ${path}: HTTP ${res.status} ${data?.error || ''}`.trim());
  return data;
}

export const submit = (fetchFn, apiKey, body) => call(fetchFn, apiKey, '/transcript', { method: 'POST', body: JSON.stringify(body) });
export const getTranscript = (fetchFn, apiKey, id) => call(fetchFn, apiKey, `/transcript/${encodeURIComponent(id)}`);
