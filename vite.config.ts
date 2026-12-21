import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { pwaOptions } from './src/pwa/pwaConfig';// @ts-expect-error — plain ESM Vercel serverless handler shared with dev server
import handleAiProxy from './api/ai/[...path].js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveBuildVersionInfo() {
  const pkgPath = path.resolve(__dirname, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
  const [rawMajor = '0', rawMinor = '5', rawPatch = '15'] = String(pkg.version || '0.5.15').split('.');
  const major = Number.parseInt(rawMajor, 10) || 0;
  const minor = Number.parseInt(rawMinor, 10);
  const patch = Number.parseInt(rawPatch, 10);

  let gitSha = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || '';
  try {
    if (!gitSha) {
      gitSha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
    }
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

function m2mSndSpritesPlugin(): Plugin {
  const copySprites = () => {
    const srcRoot = path.resolve(__dirname, 'node_modules/snd-lib/assets/sounds/sprite');
    const dstRoot = path.resolve(__dirname, 'public/sounds/snd');
    if (!fs.existsSync(srcRoot)) return;
    for (const kit of ['01', '02', '03']) {
      const kitSrc = path.join(srcRoot, kit);
      const kitDst = path.join(dstRoot, kit);
      if (!fs.existsSync(kitSrc)) continue;
      fs.mkdirSync(kitDst, { recursive: true });
      for (const file of ['audioSprite.ogg', 'audioSprite.m4a', 'audioSprite.json']) {
        const s = path.join(kitSrc, file);
        const d = path.join(kitDst, file);
        if (fs.existsSync(s) && !fs.existsSync(d)) {
          fs.copyFileSync(s, d);
        }
      }
    }
  };
  return {
    name: 'm2m-snd-sprites',
    buildStart() {
      copySprites();
    },
    configureServer() {
      copySprites();
    },
  };
}

const versionInfo = resolveBuildVersionInfo();

export default defineConfig({
  plugins: [
    react(),
    m2mLocalAiProxyPlugin(),
    m2mSndSpritesPlugin(),
    VitePWA({
      registerType: pwaOptions.registerType,
      injectRegister: pwaOptions.injectRegister,
      manifest: { ...pwaOptions.manifest },
      workbox: {
        skipWaiting: pwaOptions.workbox.skipWaiting,
        clientsClaim: pwaOptions.workbox.clientsClaim,
        // Build assets are precached by default (generateSW).
        navigateFallback: pwaOptions.workbox.navigateFallback,
        navigateFallbackDenylist: pwaOptions.workbox.navigateFallbackDenylist.map(
          (source) => new RegExp(source),
        ),
        // ~5MB spark-splats chunk must precache for offline use (default 2MiB).
        maximumFileSizeToCacheInBytes:
          pwaOptions.workbox.maximumFileSizeToCacheInBytes,
        runtimeCaching: pwaOptions.workbox.runtimeCaching.map((rule) => ({
          urlPattern: new RegExp(rule.urlPattern),
          handler: rule.handler,
          options:
            rule.handler === 'NetworkOnly'
              ? undefined
              : {
                  cacheName:
                    rule.handler === 'NetworkFirst' ? 'm2m-guide' : 'm2m-static',
                  ...(rule.handler === 'NetworkFirst'
                    ? { networkTimeoutSeconds: 4 }
                    : {}),
                  expiration: { maxEntries: 64, maxAgeSeconds: 30 * 24 * 3600 },
                },
        })),
      },
      includeAssets: pwaOptions.includeAssets,
    }),
  ],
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
          'three-vendor': ['three', 'three/examples/jsm/loaders/GLTFLoader.js'],
          // v0.14.0 (G1): svgpath splits out — the /projects entry graph may
          // import it (schema path validation) without preloading paper/trace.
          'svgpath-lib': ['svgpath'],
          'paper-vector': ['paper', 'imagetracerjs'],
          'spark-splats': ['@sparkjsdev/spark'],
          'rapier-physics': ['@dimforge/rapier3d-compat'],
          'csg-bvh': ['three-bvh-csg', 'three-mesh-bvh'],
          'export-codecs': ['mp4-muxer', 'jszip', 'gifenc'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/__tests__/setup.ts'],
  },
});
