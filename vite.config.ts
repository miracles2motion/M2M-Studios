import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error — plain ESM Vercel serverless handler shared with dev server
import { handleAiProxy } from './api/ai/[...path].js';

function m2mLocalAiProxyPlugin(): Plugin {
  return {
    name: 'm2m-local-ai-proxy',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith('/api/ai')) {
          void handleAiProxy(req, res);
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), m2mLocalAiProxyPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks: {
          'three-vendor': ['three', 'three/examples/jsm/loaders/GLTFLoader.js', 'opentype.js'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
