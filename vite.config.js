import { defineConfig } from 'vite';

// Relative base: the built site works from any static host or sub-path (GitHub Pages, Netlify, Cloudflare Pages).
export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 800 },
  test: { include: ['tests/**/*.test.js'] },
});
