import { expect, test } from '@playwright/test';

test('projected canvas cards have no triangle seams for opaque or translucent artwork', async ({ page }) => {
  await page.goto('/projects');
  const result = await page.evaluate(async () => {
    const { warpProjectedCanvas } = await import('/src/stage/layerProjection.ts');
    const render = (alpha: number) => {
      const source = document.createElement('canvas'); source.width = 320; source.height = 240;
      const sourceCtx = source.getContext('2d')!;
      sourceCtx.fillStyle = `rgba(244,241,234,${alpha})`;
      sourceCtx.fillRect(60, 40, 200, 160);
      const target = document.createElement('canvas'); target.width = 320; target.height = 240;
      const targetCtx = target.getContext('2d')!;
      if (alpha === 1) { targetCtx.fillStyle = '#090A0D'; targetCtx.fillRect(0, 0, 320, 240); }
      warpProjectedCanvas(targetCtx, source, { x: 60, y: 40, width: 200, height: 160 }, { x: 160, y: 120 }, { rot3dX: 4, rot3dY: -20, rot3dZ: 0, zDepth: 0, perspectivePx: 1150 }, 8);
      const data = targetCtx.getImageData(85, 65, 150, 110).data;
      let bad = 0, minAlpha = 255, maxAlpha = 0, minRed = 255;
      for (let i = 0; i < data.length; i += 4) {
        minAlpha = Math.min(minAlpha, data[i + 3]); maxAlpha = Math.max(maxAlpha, data[i + 3]); minRed = Math.min(minRed, data[i]);
        if (alpha === 1 ? data[i] < 235 || data[i + 3] !== 255 : data[i + 3] < 125 || data[i + 3] > 131) bad++;
      }
      return { bad, minAlpha, maxAlpha, minRed };
    };
    return { opaque: render(1), translucent: render(0.5) };
  });
  expect(result.opaque.bad).toBeLessThanOrEqual(2);
  expect(result.opaque.minRed).toBeGreaterThanOrEqual(235);
  expect(result.translucent.bad).toBeLessThanOrEqual(2);
  expect(result.translucent.minAlpha).toBeGreaterThanOrEqual(125);
  expect(result.translucent.maxAlpha).toBeLessThanOrEqual(131);
});

test('scaled and rotated projected vectors retain their full ink bounds', async ({ page }) => {
  await page.goto('/projects');
  const result = await page.evaluate(async () => {
    const { motionDocSchema } = await import('/src/types/motionDoc.ts');
    const { renderMotionDocSubframeToCtx } = await import('/src/export/videoExportEngine.ts');
    const doc = motionDocSchema.parse({
      title: 'Projected vector bounds', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 60 },
      watermark: { enabled: false }, motionBlur: { enabled: false },
      background: { family: 'solid', preset: 'solidColor', customBgColor: '#090A0D', postFx: { vignette: 0, grain: 0, bloom: 0, ssao: 0 } },
      beats: [{ id: 'b1', role: 'hook', durationSec: 4, camera: { move: 'static', focalLengthMm: 35, pitchX: 0, yawY: 0, rollZ: 0, zoom: 1 }, layers: [
        { id: 'projected', kind: 'vector', x: 50, y: 50, widthPct: 16, z: 10, scale: 1.7, rotationDeg: 35, rot3dY: -18, perspectivePx: 900, vectorPrimitive: 'path', vectorPathData: 'M 0 0 H 100 V 100 H 0 Z', vectorViewBox: '0 0 100 100', vectorFill: { kind: 'solid', color: '#FF4D24' }, vectorStroke: { kind: 'none' }, entrance: 'none' },
      ] }],
    });
    const target = document.createElement('canvas'); target.width = 640; target.height = 360;
    const ctx = target.getContext('2d')!;
    renderMotionDocSubframeToCtx({ ctx, doc, timeSec: 2, width: 640, height: 360, skipBackground: true });
    const pixels = ctx.getImageData(0, 0, 640, 360).data;
    let minX = 640, maxX = 0, minY = 360, maxY = 0, count = 0;
    for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) {
      const i = (y * 640 + x) * 4;
      if (pixels[i + 3] > 240 && pixels[i] > 200) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); count++; }
    }
    return { minX, maxX, minY, maxY, count };
  });
  expect(result.minX).toBeLessThan(235);
  expect(result.maxX).toBeGreaterThan(405);
  expect(result.minY).toBeLessThan(85);
  expect(result.maxY).toBeGreaterThan(275);
  expect(result.count).toBeGreaterThan(20_000);
});

test('moving vector ghosts retain the velocity blur in flat and projected export', async ({ page }) => {
  await page.goto('/projects');
  const result = await page.evaluate(async () => {
    const { motionDocSchema } = await import('/src/types/motionDoc.ts');
    const { renderMotionDocSubframeToCtx } = await import('/src/export/videoExportEngine.ts');
    const stats = (blur: boolean, projected: boolean) => {
      const doc = motionDocSchema.parse({
        title: 'Moving vector blur', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 60 },
        watermark: { enabled: false }, motionBlur: { enabled: blur, shutterAngleDeg: 140, samples: 8 },
        background: { family: 'solid', preset: 'solidColor', customBgColor: '#090A0D', postFx: { vignette: 0, grain: 0, bloom: 0, ssao: 0 } },
        beats: [{ id: 'b1', role: 'hook', durationSec: 4, camera: { move: 'static', focalLengthMm: 35, pitchX: 0, yawY: 0, rollZ: 0, zoom: 1 }, layers: [
          { id: 'moving', kind: 'vector', x: 50, y: 50, widthPct: 18, z: 10, entrance: 'none', rot3dY: projected ? -18 : 0, perspectivePx: projected ? 900 : 960, vectorPrimitive: 'path', vectorPathData: 'M 10 10 H 90 V 90 H 10 Z', vectorViewBox: '0 0 100 100', vectorFill: { kind: 'none' }, vectorStroke: { kind: 'solid', color: '#FF4D24' }, vectorStrokeWidth: 8, motionKeyframes: [{ id: 'r0', timeSec: 0, channel: 'rotationDeg', value: 0, easing: 'linear' }, { id: 'r1', timeSec: 4, channel: 'rotationDeg', value: 120, easing: 'linear' }] },
        ] }],
      });
      const target = document.createElement('canvas'); target.width = 640; target.height = 360;
      const ctx = target.getContext('2d')!;
      renderMotionDocSubframeToCtx({ ctx, doc, timeSec: 2, width: 640, height: 360, skipBackground: true });
      const pixels = ctx.getImageData(0, 0, 640, 360).data;
      let soft = 0, solid = 0;
      for (let i = 3; i < pixels.length; i += 4) { if (pixels[i] >= 8 && pixels[i] <= 170) soft++; if (pixels[i] > 220) solid++; }
      return { soft, solid };
    };
    return { flat: { crisp: stats(false, false), blurred: stats(true, false) }, projected: { crisp: stats(false, true), blurred: stats(true, true) } };
  });
  for (const variant of [result.flat, result.projected]) {
    expect(variant.crisp.solid).toBeGreaterThan(1000);
    expect(variant.blurred.solid).toBeLessThan(variant.crisp.solid * 0.95);
    expect(variant.blurred.soft).toBeGreaterThan(variant.crisp.soft * 1.25);
  }
});

test('native 9:16 pills repair split words and render the same padding and fill on Stage and Canvas', async ({ page }) => {
  await page.goto('/projects');
  const result = await page.evaluate(async () => {
    const { motionDocSchema } = await import('/src/types/motionDoc.ts');
    const { StageLayerVisual } = await import('/src/stage/StageViewport.tsx');
    const { resolveAccessibleStagePalette } = await import('/src/stage/stageContrast.ts');
    const { renderMotionDocSubframeToCtx } = await import('/src/export/videoExportEngine.ts');
    const doc = motionDocSchema.parse({ title: 'Native pill', renderMode: '2dMinimal', format: { aspectRatio: '9:16', fps: 30 }, watermark: { enabled: false }, motionBlur: { enabled: false }, background: { family: 'solid', preset: 'solidColor', customBgColor: '#090A0D' }, beats: [{ id: 'b1', role: 'hook', durationSec: 4, camera: { move: 'static' }, layers: [
      { id: 'empty', kind: 'text', text: '', x: 50, y: 20, widthPct: 60, z: 1, entrance: 'none', boxStyle: { fill: '#00FF00', borderWidthPx: 0 } },
      { id: 'pill', kind: 'text', text: 'EVERYWHE / RE', x: 50, y: 60, widthPct: 65, z: 2, entrance: 'none', align: 'center', fontSizeMu: 4, boxStyle: { fill: '#FF4D24', radiusPx: 999, paddingXMu: 2.2, paddingYMu: 1.1, borderWidthPx: 0 } },
    ] }] });
    const palette = resolveAccessibleStagePalette(doc, doc.beats[0]);
    const visual = (index: number) => StageLayerVisual({ layer: doc.beats[0].layers[index], doc, palette, mu: 3.6, localTimeSec: 2, localProgress: 0.5, isPlaying: false, isEditing: false, siblings: doc.beats[0].layers, beatDurationSec: 4 });
    const collect = (node: any): { text: string; br: number } => {
      if (node == null || typeof node === 'boolean') return { text: '', br: 0 };
      if (typeof node === 'string' || typeof node === 'number') return { text: String(node), br: 0 };
      if (Array.isArray(node)) return node.reduce((out, child) => { const next = collect(child); return { text: out.text + next.text, br: out.br + next.br }; }, { text: '', br: 0 });
      const child = collect(node.props?.children); return { text: child.text, br: child.br + (node.type === 'br' ? 1 : 0) };
    };
    const pill = visual(1) as any;
    const stage = collect(pill);
    const padding = String(pill.props.style.padding).match(/([\d.]+)px ([\d.]+)px/)!.slice(1).map(Number);
    const canvas = document.createElement('canvas'); canvas.width = 360; canvas.height = 640;
    const ctx = canvas.getContext('2d')!;
    renderMotionDocSubframeToCtx({ ctx, doc, timeSec: 2, width: 360, height: 640, skipBackground: true });
    const pixels = ctx.getImageData(0, 0, 360, 640).data;
    let orange = 0, green = 0;
    for (let y = 340; y < 430; y++) for (let x = 65; x < 295; x++) { const i = (y * 360 + x) * 4; if (pixels[i + 3] > 240 && pixels[i] > 220 && pixels[i + 1] > 40 && pixels[i + 1] < 110 && pixels[i + 2] < 90) orange++; }
    for (let y = 80; y < 180; y++) for (let x = 65; x < 295; x++) { const i = (y * 360 + x) * 4; if (pixels[i + 3] > 240 && pixels[i + 1] > 220 && pixels[i] < 90) green++; }
    return { stage, empty: visual(0) === null, padding, fill: pill.props.style.background, orange, green };
  });
  expect(result.stage).toEqual({ text: 'EVERYWHERE', br: 0 });
  expect(result.empty).toBe(true);
  expect(result.padding[0]).toBeCloseTo(3.96, 2);
  expect(result.padding[1]).toBeCloseTo(7.92, 2);
  expect(result.fill).toBe('#FF4D24');
  expect(result.orange).toBeGreaterThan(300);
  expect(result.green).toBe(0);
});
