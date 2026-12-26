import { defineConfig } from 'vite';
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 }, server: { port: 5199 }, preview: { port: 5199 } });
