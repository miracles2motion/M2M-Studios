/**
 * Shared headless-browser bootstrap for the CLI tools (Phase A / A2 + A3).
 *
 * Both `render.mjs` and `fidelity.mjs` need the real app running in a real
 * Chromium: the export engine is Canvas 2D + WebCodecs + THREE, so there is no
 * Node-only path and there must not be one. Driving the same build the browser
 * ships is the whole point — a CLI pass has to predict an export pass.
 *
 * Vite is started programmatically rather than through `npm run dev` so the
 * tools work from any cwd and never collide with a dev server the user already
 * has open (port 0 = let the OS pick).
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';

/** Start a throwaway Vite dev server and return its origin plus a stop handle. */
export async function startVite(root) {
  // Load the project's own vite.config.ts: the React plugin lives there, and
  // without it the app never compiles and the page hangs on a blank root.
  const server = await createServer({
    root,
    server: { port: 0, host: '127.0.0.1', strictPort: false },
    logLevel: 'error',
  });
  await server.listen();
  const urls = server.resolvedUrls?.local ?? [];
  const origin = urls[0]?.replace(/\/$/, '');
  if (!origin) {
    await server.close();
    throw new Error('Vite started but reported no local URL.');
  }
  return {
    origin,
    stop: async () => {
      await server.close();
    },
  };
}

/**
 * Run `fn(page)` against a fresh Chromium page pointed at the app, then tear
 * everything down. `fn` receives the Playwright page; its return value is passed
 * through.
 */
export async function withAppPage(root, fn, { timeoutMs = 15 * 60 * 1000 } = {}) {
  const vite = await startVite(root);
  const browser = await chromium.launch({
    ...(process.env.M2M_CHROMIUM_EXE
      ? {
          executablePath: process.env.M2M_CHROMIUM_EXE,
          env: { ...process.env, LD_LIBRARY_PATH: process.env.M2M_CHROMIUM_LIBS || process.env.LD_LIBRARY_PATH || '' },
        }
      : {}),
    args: [
      // Software GL so 3D layers render without a physical GPU on a CI box.
      '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required',
      // A long film allocates a lot of frame buffers; give the renderer room
      // instead of letting Chromium OOM the tab mid-render.
      '--js-flags=--max-old-space-size=4096',
    ],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(timeoutMs);
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));
    await page.goto(vite.origin, { waitUntil: 'domcontentloaded' });
    // The app mounts asynchronously; wait for the root to have children so the
    // module graph (fonts, workers) is live before we import the engine.
    await page.waitForFunction(() => document.querySelector('#root')?.children.length > 0, null, {
      timeout: 60_000,
    });
    const result = await fn(page, { origin: vite.origin, consoleErrors });
    return result;
  } finally {
    await browser.close();
    await vite.stop();
  }
}

/** Minimal argv parser: `--flag value`, `--flag=value`, and bare positionals. */
export function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq > -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[token.slice(2)] = next;
          i++;
        } else {
          flags[token.slice(2)] = true;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { flags, positional };
}

/** Print a usage block and exit non-zero. */
export function fail(message, usage) {
  process.stderr.write(`\n${message}\n`);
  if (usage) process.stderr.write(`\n${usage}\n`);
  process.exit(1);
}
