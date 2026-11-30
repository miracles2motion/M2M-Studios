import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error — plain ESM Vercel serverless handler shared with dev server
import { handleAiProxy } from './api/ai/[...path].js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveBuildVersionInfo() {
  const pkgPath = path.resolve(__dirname, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
  const [rawMajor = '0', rawMinor = '5', rawPatch = '15'] = String(pkg.version || '0.5.15').split('.');
  const major = Number.parseInt(rawMajor, 10) || 0;
  const minor = Number.parseInt(rawMinor, 10) || 5;
  let patch = Number.parseInt(rawPatch, 10) || 15;

  let gitSha = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || '';
  try {
    if (!gitSha) {
      gitSha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
    }
    const gitCount =
      Number.parseInt(
        execSync('git rev-list --count HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
          .toString()
          .trim(),
        10
      ) || 0;
    patch = Math.max(patch, gitCount);
  } catch {
    if (!gitSha) gitSha = 'local';
  }

  return {
    rawVersion: `${major}.${minor}.${patch}`,
    gitSha,
    buildIso: new Date().toISOString(),
  };
}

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

const versionInfo = resolveBuildVersionInfo();

export default defineConfig({
  plugins: [react(), m2mLocalAiProxyPlugin()],
  define: {
    __M2M_RAW_VERSION__: JSON.stringify(versionInfo.rawVersion),
    __M2M_GIT_SHA__: JSON.stringify(versionInfo.gitSha),
    __M2M_BUILD_ISO__: JSON.stringify(versionInfo.buildIso),
  },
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
