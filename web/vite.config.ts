import { build, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  plugins: [react(), {
    name: 'offline-catalog-gallery',
    apply: 'build',
    async closeBundle() {
      await build({
        configFile: false,
        define: { 'process.env.NODE_ENV': JSON.stringify('production') },
        esbuild: { jsx: 'automatic' },
        build: {
          outDir: fileURLToPath(new URL('./dist/gallery/', import.meta.url)),
          emptyOutDir: true,
          lib: {
            entry: fileURLToPath(new URL('./src/catalog-offline.tsx', import.meta.url)),
            name: 'FabricaGallery',
            formats: ['iife'],
            fileName: () => 'gallery.js',
            cssFileName: 'gallery',
          },
        },
      });
    },
  }],
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: {
    port: 5173,
    host: '127.0.0.1',
    fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
    proxy: {
      '/api': { target: 'http://127.0.0.1:4777' },
      '/ws': { target: 'ws://127.0.0.1:4777', ws: true },
    },
  },
});
