// Security response headers.
// - globalHeaders(): every Worker response (src/worker.js): nosniff, referrer policy, and HSTS over https.
// - pageHeaders(): HTML pages (src/middleware.js): a Content-Security-Policy plus framing/opener/permissions policies.
// The CSP allows scripts from this origin plus exactly the inline player (src/player.js) by hash, so markup that
// slips into stored show notes or transcripts cannot run script (inline <script>, on* handlers or javascript: URLs).
// JSON-LD blocks are data, not script, so they need no hash. Styles stay 'unsafe-inline' (the shell inlines its CSS).
// Cloudflare Web Analytics is injected at the edge (not in our markup): its beacon script loads from
// static.cloudflareinsights.com and reports to cloudflareinsights.com, so both are allowed by name.
import { PLAYER_JS } from './player.js';

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
export const sha256Base64 = async (text) => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

// Computed on first use (Workers disallow some async work at global scope) and then reused by the isolate.
let inlineHashes;
export const inlineScriptHashes = () => (inlineHashes ??= Promise.all([PLAYER_JS].map(sha256Base64)));

const origin = (u) => new URL(u).origin;
const ANALYTICS_SCRIPT = 'https://static.cloudflareinsights.com';
const ANALYTICS_REPORT = 'https://cloudflareinsights.com';

export function contentSecurityPolicy(show, env, hashes) {
  // Audio and art come from the environment's media origin; in local dev and on previews a missing R2 object redirects to production.
  const media = [...new Set(["'self'", origin(env.mediaOrigin), origin(show.environments.production.mediaOrigin)])].join(' ');
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.map((h) => `'sha256-${h}'`).join(' ')} ${ANALYTICS_SCRIPT}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${media} data:`,
    `media-src ${media}`,
    `connect-src 'self' ${ANALYTICS_REPORT}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(env.allowHttp ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export async function pageHeaders(show, env) {
  return {
    'content-security-policy': contentSecurityPolicy(show, env, await inlineScriptHashes()),
    'x-frame-options': 'DENY',
    'cross-origin-opener-policy': 'same-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  };
}

// HSTS without includeSubDomains/preload: other chantastic.fm subdomains are not ours to pin.
export function globalHeaders(url) {
  return {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    ...(url.protocol === 'https:' ? { 'strict-transport-security': 'max-age=31536000' } : {}),
  };
}

// Adds headers without clobbering ones a handler already set. Responses from fetch()/ASSETS have immutable
// headers, so those are copied first (our own responses, including the pre-gzipped feed, are mutated in place).
export function withHeaders(res, headers) {
  const apply = (h) => { for (const [k, v] of Object.entries(headers)) if (!h.has(k)) h.set(k, v); };
  try { apply(res.headers); return res; } catch {
    const copy = new Response(res.body, res);
    apply(copy.headers);
    return copy;
  }
}
