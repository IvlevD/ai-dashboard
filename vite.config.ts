import { defineConfig } from 'vite';
// base './' => every asset path in dist/ is relative, so the folder can be uploaded to any static host/sub-path.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', assetsDir: 'assets', chunkSizeWarningLimit: 1500 },
  preview: { port: 4173, host: '0.0.0.0' },
});
