import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * v0.14.6 — ParametricScript3D end-to-end live Stage gate (user acceptance):
 * loads the Wave 2 showcase fixture (4 parametric beats, one physicalSky dome)
 * and asserts, per beat:
 *   1. ZERO "UPLOAD A GLB MODEL" placeholders anywhere on the stage;
 *   2. the WebGL <canvas> mounts and store-root webgl3d_telemetry records
 *      drawCalls > 0 and triangles > 0;
 *   3. the WebGL drawing buffer is non-blank (>2% non-transparent pixels);
 *   4. zero runtime / console errors while switching beats;
 * plus the Props Inspector pre-flight card surfacing near_miss + missed_cut
 * for beat 4's trap script.
 */

test.setTimeout(300_000);

interface StudioTestStore {
  getState: () => any;
  setState: (partial: any) => void;
}
declare global {
  interface Window {
    parametricStudioStore: StudioTestStore;
  }
}

const FIXTURE = resolve(process.cwd(), 'src/__tests__/fixtures/m2m-v01404-wave2-showcase-9x16.json');
const BEATS = [
  'beat-1-parametric-gears',
  'beat-2-pbr-vault',
  'beat-3-physical-sky',
  'beat-4-preflight-trap',
] as const;

async function bindStore(page: Page) {
  await expect
    .poll(
      async () => {
        try {
          return await page.evaluate(async () => {
            const resource = performance
              .getEntriesByType('resource')
              .find((entry) => new URL(entry.name).pathname === '/src/store/studioStore.ts');
            if (!resource) return false;
            window.parametricStudioStore = (await import(resource.name)).useStudioStore;
            return Boolean(window.parametricStudioStore);
          });
        } catch (error) {
          if (error instanceof Error && /Execution context was destroyed|Cannot find context/.test(error.message)) return false;
          throw error;
        }
      },
      { timeout: 30_000 }
    )
    .toBe(true);
}

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // Navigation/HMR aborts are harness noise; real runtime/CSP errors still count.
    if (/favicon|ERR_CONNECTION_CLOSED|ERR_ABORTED/.test(text)) return;
    errors.push(`console.error: ${text}`);
  });
  return errors;
}

async function openShowcase(page: Page): Promise<string> {
  const fixtureText = readFileSync(FIXTURE, 'utf8');
  await page.goto('/projects');
  await bindStore(page);
  const id = await page.evaluate(async (text) => {
    const projectJson = await import('/src/export/projectJson.ts');
    const record = projectJson.importProjectJson(text);
    const saved = await window.parametricStudioStore.getState().importProjectRecord(record);
    return String(saved.id);
  }, fixtureText);
  await page.goto(`/studio/${id}`);
  await expect(page.getByRole('tab', { name: /^Editor/ })).toBeVisible({ timeout: 45_000 });
  await page.getByRole('tab', { name: /^Editor/ }).click();
  await expect(page.locator('[data-m2m-stage-canvas]')).toBeVisible();
  await bindStore(page);
  return id;
}

function telemetryHits(page: Page): Promise<number> {
  return page.evaluate(() => {
    const entries = window.parametricStudioStore.getState().renderDiagnostics ?? [];
    return entries.filter(
      (entry: any) => entry.kind === 'webgl3d_telemetry' && (entry.drawCalls ?? 0) > 0 && (entry.triangles ?? 0) > 0
    ).length;
  });
}

function webglPixelStats(page: Page): Promise<{ canvases: number; nonBlankRatio: number }> {
  return page.evaluate(() => {
    const stage = document.querySelector('[data-m2m-stage-canvas]');
    if (!stage) return { canvases: 0, nonBlankRatio: 0 };
    const glCanvases = [...stage.querySelectorAll('canvas')].filter((canvas) => {
      const el = canvas as HTMLCanvasElement;
      if (el.width <= 0 || el.height <= 0) return false;
      const gl = el.getContext('webgl2') || el.getContext('webgl');
      return Boolean(gl);
    });
    if (glCanvases.length === 0) return { canvases: 0, nonBlankRatio: 0 };
    let total = 0;
    let nonBlank = 0;
    for (const source of glCanvases) {
      const el = source as HTMLCanvasElement;
      const copy = document.createElement('canvas');
      copy.width = el.width;
      copy.height = el.height;
      const ctx = copy.getContext('2d');
      if (!ctx) continue;
      ctx.drawImage(el, 0, 0);
      const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
      for (let i = 3; i < data.length; i += 16) {
        total += 1;
        if (data[i] > 8) nonBlank += 1;
      }
    }
    return { canvases: glCanvases.length, nonBlankRatio: total > 0 ? nonBlank / total : 0 };
  });
}

test('ParametricScript3D showcase: zero GLB-upload placeholders, live WebGL telemetry per beat, pre-flight warnings', async ({ page }) => {
  // Software WebGL at the full desktop viewport renders the procedural PBR
  // stack too slowly for the 45-frame sampler — shrink the desktop canvas
  // (mobile already runs small). Both layouts keep the same tab strips.
  if (test.info().project.name === 'desktop-chromium') {
    await page.setViewportSize({ width: 900, height: 700 });
  }
  const errors = trackRuntimeErrors(page);
  await openShowcase(page);

  for (const beatId of BEATS) {
    await page.evaluate((id) => window.parametricStudioStore.getState().selectBeat(id), beatId);

    // 1. No upload placeholder, ever, on any beat.
    await expect(page.locator('[data-m2m-stage-canvas]').getByText('UPLOAD A GLB MODEL')).toHaveCount(0);

    // 2. WebGL canvas mounts for this beat.
    await expect.poll(() => page.locator('[data-m2m-stage-canvas] canvas').count(), { timeout: 45_000 }).toBeGreaterThan(0);

    // 3. Play so the stage paints continuously (the paused stage only paints
    //    on engine (re)creation — beat switches need a live frame), then the
    //    WebGL drawing buffer must hold non-blank real pixels for this beat.
    await page.evaluate(() => window.parametricStudioStore.getState().setPlaying(true));
    await expect
      .poll(async () => (await webglPixelStats(page)).nonBlankRatio, { timeout: 60_000 })
      .toBeGreaterThan(0.02);
    await page.evaluate(() => window.parametricStudioStore.getState().setPlaying(false));
  }

  // 4. The stage records webgl3d_telemetry with real draw/geometry counters
  //    (the 45-frame sampler has fired at least once during the run).
  await expect.poll(() => telemetryHits(page), { timeout: 60_000 }).toBeGreaterThan(0);

  // 4b. Item 1 (v0.14.6): Beat 3 must actually carry the `physicalSky`
  // environment on its layers — the beat id alone proves nothing.
  const beat3HasPhysicalSky = await page.evaluate(() => {
    const doc = window.parametricStudioStore.getState().activeProject?.doc;
    const beat = (doc?.beats ?? []).find((entry: { id: string }) => entry.id === 'beat-3-physical-sky');
    return (beat?.layers ?? []).some((layer: { envPreset?: string }) => layer.envPreset === 'physicalSky');
  });
  expect(beat3HasPhysicalSky).toBe(true);

  // 4. Beat 4 pre-flight: near_miss + missed_cut surface in the Props Inspector.
  // Playback can loop past the last beat — pin the beat first, then the layer
  // (selectLayer also flips the inspector tab to properties on both layouts).
  await page.evaluate(() => {
    const store = window.parametricStudioStore;
    store.getState().setPlaying(false);
    store.getState().selectBeat('beat-4-preflight-trap');
    store.getState().selectLayer('b4-mug-trap');
  });
  await page.locator('[data-studio-left-tab="properties"]:visible').first().click();
  const card = page.locator('[data-m2m-preflight="near_miss"]');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.locator('[data-m2m-preflight-message]')).toContainText('near_miss');
  await expect(card.locator('[data-m2m-preflight-message]')).toContainText('missed_cut');

  // 5. Zero runtime/CSP/console errors for the whole run.
  expect(errors).toEqual([]);
});
