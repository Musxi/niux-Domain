import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  output: 'server',
  // Auth sessions are handled via signed HMAC cookies & Cloudflare D1 (Better Auth ready),
  // not Astro's KV session store. Using the built-in memory driver avoids requiring an unused
  // `SESSION` KV namespace binding in Cloudflare Pages.
  session: {
    driver: 'memory',
  },
  adapter: cloudflare({
    imageService: 'passthrough',
    platformProxy: {
      enabled: false,
    },
  }),
  server: {
    port: 3000,
    host: true,
  },
  devToolbar: {
    enabled: false,
  },
  security: {
    // We enforce explicit Origin/CSRF validation in src/lib/server/security.ts
    // so both Cloudflare Pages custom domains and preview iframes work seamlessly.
    checkOrigin: false,
  },
  vite: {
    build: {
      target: ['es2020', 'safari14', 'chrome87', 'firefox78'],
      cssTarget: 'safari14',
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  },
});
