import { expect, test, type Page } from '@playwright/test';

test.setTimeout(180_000);

declare global { interface Window { enginePolishStore: { getState: () => any } } }

async function bindStore(page: Page) {
  await page.evaluate(async () => {
    const resource = performance.getEntriesByType('resource').find((entry) => new URL(entry.name).pathname === '/src/store/studioStore.ts');
    if (!resource) throw new Error('Studio store did not load.');
    window.enginePolishStore = (await import(resource.name)).useStudioStore;
  });
}

async function openFixture(page: Page) {
  await page.goto('/projects');
  await bindStore(page);
  const id = await page.evaluate(async () => {
    const state = window.enginePolishStore.getState();
    const record = await state.createBlankProject();
    const doc = structuredClone(record.doc);
    doc.title = 'Engine polish visual fixture';
    doc.renderMode = '3dTactileClay';
    doc.format.aspectRatio = '16:9';
    doc.background = { ...doc.background, family: 'solid', preset: 'solidColor', customBgColor: '#F5F5F5', stageMood: 'studioCycloramaWhite', floorMode: 'none', envPreset: 'highContrastChrome' };
    const beat = doc.beats[0];
    beat.durationSec = 4;
    beat.camera = { ...beat.camera, move: 'static', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, focalLengthMm: 35 };
    beat.layers = [
      { id: 'polish-model-a', kind: 'model3d', name: 'Chrome A', x: 50, y: 48, z: 10, widthPct: 28, assembly3d: 'Primitive3D', primitiveShape: 'sphere', primitiveColor: '#FFFFFF', material3d: 'brushedMetal', pbr: { roughness: 0.08, metalness: 1, envMapIntensity: 1.8 }, envBounceColor: '#FF0000', envBounceIntensity: 1.4, renderPlane: 'above2d', shadow: { x: 0, y: 14, blur: 8, color: '#FF00FF', opacity: 0.8 }, castShadow3d: false, entrance: 'none' },
      { id: 'polish-model-b', kind: 'model3d', name: 'Chrome B', x: 75, y: 52, z: 11, widthPct: 12, assembly3d: 'Primitive3D', primitiveShape: 'sphere', primitiveColor: '#FFFFFF', material3d: 'brushedMetal', pbr: { roughness: 0.08, metalness: 1, envMapIntensity: 1.8 }, envBounceColor: '#0000FF', envBounceIntensity: 1.4, renderPlane: 'above2d', shadow: 'none', castShadow3d: false, entrance: 'none' },
      { id: 'polish-tight', kind: 'text', name: 'Tight', text: 'Tight / Lines', x: 19, y: 28, z: 1, widthPct: 25, fontSizeMu: 6, fontWeight: 700, lineHeight: 0.8, colorTone: 'custom', customColor: '#111111', entrance: 'none' },
      { id: 'polish-loose', kind: 'text', name: 'Loose', text: 'Loose / Spacing', x: 19, y: 76, z: 2, widthPct: 25, fontSizeMu: 6, fontWeight: 700, lineHeight: 1.8, colorTone: 'custom', customColor: '#111111', entrance: 'none' },
      { id: 'polish-confetti', kind: 'shape', name: 'Brand confetti', shapeKind: 'particleBurst', x: 82, y: 18, z: 3, widthPct: 20, entrance: 'none', particleConfig: { preset: 'confettiPop', count: 12, seed: 7, triggerAtPct: 0, colors: ['#00FF00', '#0000FF'], sizeScale: 1.6 } },
      { id: 'polish-spark', kind: 'shape', name: 'Brand ticks', shapeKind: 'particleBurst', x: 82, y: 80, z: 4, widthPct: 20, entrance: 'none', particleConfig: { preset: 'sparkRing', count: 8, seed: 11, triggerAtPct: 0, colors: ['#FF8800'], sizeScale: 0.7 } },
    ];
    await state.importProjectRecord({ ...record, doc });
    return record.id as string;
  });
  await page.goto(`/studio/${id}`);
  await page.getByRole('tab', { name: /^Editor/ }).click();
  await expect(page.locator('[data-m2m-stage-canvas]')).toBeVisible();
  await bindStore(page);
  await page.evaluate(() => window.enginePolishStore.getState().seekTo(0.5));
  return id;
}

async function stageText(page: Page, id: string) {
  return page.locator(`[data-m2m-stage-canvas] [data-m2m-layer-id="${id}"] > div`).first().evaluate((el) => {
    const style = getComputedStyle(el);
    return { font: parseFloat(style.fontSize), leading: parseFloat(style.lineHeight), br: el.querySelectorAll('br').length };
  });
}

type ExportVariant = 'base' | 'no-shadow' | 'no-bounce' | 'blue-bounce';

async function renderExports(page: Page, variants: ExportVariant[]) {
  return page.evaluate(async (variants) => {
    const mod = await import('/src/export/videoExportEngine.ts');
    const original = structuredClone(window.enginePolishStore.getState().activeProject.doc);
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
    const ctx = canvas.getContext('2d')!;
    // Reuse the renderer: export normally keeps one rig across frames, and a fresh
    // WebGL context/PMREM shader compile for every fixture variant is costly in CI.
    const rig = new mod.OffscreenThreeExportRig(canvas.width, canvas.height);
    const proto = CanvasRenderingContext2D.prototype;
    const fillText = proto.fillText; const fill = proto.fill; const stroke = proto.stroke;
    const result = [];
    try {
      if (!rig.available) throw new Error('Offscreen export WebGL unavailable.');
      for (const variant of variants) {
        const doc = structuredClone(original);
        const a = doc.beats[0].layers.find((layer: any) => layer.id === 'polish-model-a');
        if (variant === 'no-shadow') a.shadow = 'none';
        if (variant === 'no-bounce') { delete a.envBounceColor; delete a.envBounceIntensity; }
        if (variant === 'blue-bounce') a.envBounceColor = '#0000FF';
        const calls: Array<{ text: string; y: number }> = [];
        const fills: Record<string, number> = {};
        const strokes: Record<string, number> = {};
        const caps = new Set<string>();
        proto.fillText = function (...args: any[]) { if (['Tight', 'Lines', 'Loose', 'Spacing'].includes(args[0])) calls.push({ text: args[0], y: args[2] }); return (fillText as any).apply(this, args); };
        proto.fill = function (...args: any[]) { const color = String(this.fillStyle).toLowerCase(); if (color === '#00ff00' || color === '#0000ff') fills[color] = (fills[color] ?? 0) + 1; return (fill as any).apply(this, args); };
        proto.stroke = function (...args: any[]) { const color = String(this.strokeStyle).toLowerCase(); if (color === '#ff8800') { strokes[color] = (strokes[color] ?? 0) + 1; caps.add(this.lineCap); } return (stroke as any).apply(this, args); };
        mod.renderMotionDocSubframeToCtx({ ctx, doc, timeSec: 0.5, width: canvas.width, height: canvas.height, threeRig: rig, skipBackground: true });
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let magenta = 0, red = 0, blue = 0, core = 0, alpha = 0, sumR = 0, sumG = 0, sumB = 0;
        for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          if (x > canvas.width * 0.40 && x < canvas.width * 0.60 && y > canvas.height * 0.55 && y < canvas.height * 0.78 && a > 15 && r > g * 1.4 && b > g * 1.4 && r > 70 && b > 70) magenta++;
          if (x > canvas.width * 0.40 && x < canvas.width * 0.60 && y > canvas.height * 0.30 && y < canvas.height * 0.62 && a > 230) { core++; sumR += r; sumG += g; sumB += b; if (r > b + 12) red++; if (b > r + 12) blue++; }
          if (a > 0) alpha++;
        }
        result.push({ magenta, red, blue, core, alpha, rgb: [sumR / Math.max(core, 1), sumG / Math.max(core, 1), sumB / Math.max(core, 1)], calls, fills, strokes, caps: [...caps] });
      }
    } finally {
      proto.fillText = fillText; proto.fill = fill; proto.stroke = stroke; rig.dispose();
    }
    return result;
  }, variants);
}

async function stageShadow(page: Page) {
  return page.locator('[data-m2m-stage-above3d]').evaluate((el) => {
    const canvas = el as HTMLCanvasElement; const ctx = canvas.getContext('2d'); if (!ctx || !canvas.width) return { magenta: 0, core: 0, alpha: 0 };
    const x0 = Math.floor(canvas.width * 0.40), x1 = Math.ceil(canvas.width * 0.60);
    const y0 = Math.floor(canvas.height * 0.30), y1 = Math.ceil(canvas.height * 0.78);
    const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let magenta = 0, core = 0, alpha = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = ((y - y0) * (x1 - x0) + x - x0) * 4, r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      if (x > canvas.width * 0.40 && x < canvas.width * 0.60 && y > canvas.height * 0.55 && y < canvas.height * 0.78 && a > 15 && r > g * 1.4 && b > g * 1.4 && r > 70 && b > 70) magenta++;
      if (x > canvas.width * 0.40 && x < canvas.width * 0.60 && y > canvas.height * 0.30 && y < canvas.height * 0.62 && a > 230) core++;
      if (a > 0) alpha++;
    }
    return { magenta, core, alpha };
  });
}

test('explicit text leading and brand confetti geometry agree in Stage and Canvas export', async ({ page }) => {
  await openFixture(page);
  const tight = await stageText(page, 'polish-tight'); const loose = await stageText(page, 'polish-loose');
  expect(tight.br).toBe(1); expect(loose.br).toBe(1);
  expect(tight.leading / tight.font).toBeCloseTo(0.8, 2); expect(loose.leading / loose.font).toBeCloseTo(1.8, 2);
  const confetti = page.locator('[data-m2m-layer-id="polish-confetti"] svg rect');
  await expect(confetti).toHaveCount(12);
  expect(await confetti.evaluateAll((nodes) => nodes.map((node) => [node.getAttribute('fill'), node.getAttribute('rx')]))).toEqual(Array.from({ length: 12 }, (_, i) => [i % 2 ? '#0000FF' : '#00FF00', '0']));
  const spark = page.locator('[data-m2m-layer-id="polish-spark"] svg line');
  await expect(spark).toHaveCount(8);
  expect(await spark.evaluateAll((nodes) => nodes.every((node) => node.getAttribute('stroke') === '#FF8800' && node.getAttribute('stroke-linecap') === 'butt'))).toBe(true);
  const [output] = await renderExports(page, ['base']);
  const y = (text: string) => output.calls.find((call) => call.text === text)?.y;
  expect(y('Tight')).toBeDefined(); expect(y('Lines')).toBeDefined(); expect(y('Loose')).toBeDefined(); expect(y('Spacing')).toBeDefined();
  const tightGap = y('Lines')! - y('Tight')!; const looseGap = y('Spacing')! - y('Loose')!;
  expect(looseGap / tightGap).toBeCloseTo(1.8 / 0.8, 2);
  expect(output.fills['#00ff00']).toBe(6); expect(output.fills['#0000ff']).toBe(6); expect(output.strokes['#ff8800']).toBe(8); expect(output.caps).toEqual(['butt']);
});

test('above-2D shadow is alpha-derived and layer bounce remains isolated in Stage and export', async ({ page }) => {
  await openFixture(page);
  await expect.poll(async () => { const sample = await stageShadow(page); return sample.magenta > 20 && sample.core > 100; }, { timeout: 60000, message: 'Stage shadow and model alpha should render' }).toBe(true);
  const [base, noShadow, noBounce, blueBounce] = await renderExports(page, ['base', 'no-shadow', 'no-bounce', 'blue-bounce']);
  expect(base.magenta).toBeGreaterThan(20); expect(noShadow.magenta).toBeLessThan(base.magenta / 4);
  expect(base.core).toBeGreaterThan(100); expect(Math.abs(base.core - noShadow.core)).toBeLessThan(Math.max(10, base.core * 0.05));
  expect(Math.abs(base.rgb[0] - noBounce.rgb[0]) + Math.abs(base.rgb[2] - noBounce.rgb[2])).toBeGreaterThan(1);
  expect(Math.abs(base.rgb[0] - blueBounce.rgb[0]) + Math.abs(base.rgb[2] - blueBounce.rgb[2])).toBeGreaterThan(1);
  await page.evaluate(() => { const state = window.enginePolishStore.getState(); state.selectLayer('polish-model-a'); state.updateSelectedLayer('Remove test shadow', { shadow: 'none' }); });
  await expect.poll(async () => (await stageShadow(page)).magenta, { timeout: 60000, message: 'Removing the Stage shadow should clear its alpha' }).toBeLessThan(20);
});
