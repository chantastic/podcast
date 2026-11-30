// Worker entry. Non-HTML requests (feed, media, redirects, robots, sitemap) are answered by src/edge.js
// exactly as before Astro; HTML routes are handed to Astro (src/pages) through the Cloudflare adapter.
import { handle } from '@astrojs/cloudflare/handler';
import { handleEdge } from './edge.js';
import { runScheduled } from './jobs/index.js';

export default {
  async fetch(request, env, ctx) {
    return (await handleEdge(request, env, ctx)) ?? handle(request, env, ctx);
  },
  // Cron triggers (wrangler.jsonc "triggers") run jobs in src/jobs/ that set a cron. None does today.
  async scheduled(controller, env, ctx) {
    await runScheduled(controller, env, ctx);
  },
};
