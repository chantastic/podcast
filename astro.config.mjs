import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

// Every page is rendered on request by the Worker (output: 'server') so it can read D1 by hostname.
// Sessions and the Images binding are off: nothing extra gets provisioned on deploy (free tier only).
export default defineConfig({
  output: 'server',
  trailingSlash: 'ignore', // src/site.js matchRoute() decides; legacy trailing-slash URLs redirect
  session: false,
  compressHTML: false, // keep the markup byte-for-byte like the pre-Astro renderer
  adapter: cloudflare({ imageService: 'passthrough' }),
  build: { inlineStylesheets: 'always' },
  devToolbar: { enabled: false },
});
