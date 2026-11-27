import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  output: 'server',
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
