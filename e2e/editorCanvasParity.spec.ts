import { expect, test, type Page } from '@playwright/test';

test.setTimeout(90_000);

interface CanvasTestStore { getState: () => any }

declare global { interface Window { canvasParityStore: CanvasTestStore } }

async function bindStore(page: Page) {
  await expect.poll(async () => {
    try {
      return await page.evaluate(async () => {
        const resource = performance.getEntriesByType('resource').find((entry) => new URL(entry.name).pathname === '/src/store/studioStore.ts');
        if (!resource) return false;
        window.canvasParityStore = (await import(resource.name)).useStudioStore;
        return Boolean(window.canvasParityStore);
      });
    } catch (error) {
      if (error instanceof Error && /Execution context was destroyed|Cannot find context/.test(error.message)) return false;
      throw error;
    }
  }, { timeout: 30_000 }).toBe(true);
}

async function openFixture(page: Page, withProcedural = false) {
  await page.goto('/projects');
  await bindStore(page);
  const id = await page.evaluate(async (withProcedural) => {
    const state = window.canvasParityStore.getState();
    const record = await state.createBlankProject();
    const doc = structuredClone(record.doc);
    doc.title = 'Canvas parity fixture';
    doc.renderMode = '2dMinimal';
    doc.format.aspectRatio = '16:9';
    doc.background = { ...doc.background, family: 'solid', preset: 'solidColor', stageMood: 'warmPaper', customBgColor: '#F3E7C9' };
    const beat = doc.beats[0];
    beat.camera = { ...beat.camera, move: 'static', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1 };
    beat.layers = [
      { id: 'parity-group', kind: 'vector', name: 'Invisible card group', x: 50, y: 50, widthPct: 1, z: 0, vectorPrimitive: 'rectangle', vectorFill: { kind: 'none' }, vectorStroke: { kind: 'none' }, entrance: 'none' },
      { id: 'parity-orange', kind: 'vector', name: 'Orange card', parentLayerId: 'parity-group', x: 68, y: 50, widthPct: 25, z: 20, rotationDeg: -3, rot3dX: 6, rot3dY: -14, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 10, vectorFill: { kind: 'solid', color: '#F05A24' }, vectorStroke: { kind: 'none' }, heightScale: 1, entrance: 'none' },
      { id: 'parity-blue', kind: 'vector', name: 'Blue card', parentLayerId: 'parity-group', x: 58, y: 52, widthPct: 22, z: 10, rotationDeg: -12, rot3dX: 6, rot3dY: -14, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 10, vectorFill: { kind: 'solid', color: '#2E49FF' }, vectorStroke: { kind: 'none' }, heightScale: 1, entrance: 'none' },
      { id: 'parity-title', kind: 'text', name: 'Headline', text: 'Sell what\nyou make.', x: 27, y: 48, widthPct: 40, z: 25, rot3dX: 6, rot3dY: -14, fontSizeMu: 8, fontWeight: 800, entrance: 'none' },
      { id: 'parity-authored', kind: 'text', name: 'Authored perspective', text: 'Design', x: 74, y: 26, widthPct: 15, z: 30, rot3dX: 35, rot3dY: -20, perspectivePx: 420, fontSizeMu: 4, entrance: 'none' },
      { id: 'parity-model', kind: 'model3d', name: 'Missing upload', x: 68, y: 52, widthPct: 21, z: 40, rot3dX: 20, rot3dY: -30, zDepth: 15, assembly3d: 'CustomGlb', entrance: 'none' },
    ];
    if (withProcedural) beat.layers.push({ id: 'parity-procedural', kind: 'model3d', name: 'Authored procedural', x: 80, y: 65, widthPct: 13, z: 50, assembly3d: 'Primitive3D', primitiveShape: 'torusKnot', primitiveColor: '#B5BAC4', material3d: 'brushedMetal', renderPlane: 'above2d', rot3dX: 20, rot3dY: -30, entrance: 'none' });
    await state.importProjectRecord({ ...record, doc });
    return record.id as string;
  }, withProcedural);
  await page.goto(`/studio/${id}`);
  await expect(page.getByRole('tab', { name: /^Editor/ })).toBeVisible();
  await page.getByRole('tab', { name: /^Editor/ }).click();
  await expect(page.locator('[data-m2m-stage-canvas]')).toBeVisible();
  await bindStore(page);
  return id;
}

async function openWhopStyleFixture(page: Page) {
  await page.goto('/projects');
  await bindStore(page);
  const id = await page.evaluate(async () => {
    const state = window.canvasParityStore.getState();
    const record = await state.createBlankProject();
    const doc = structuredClone(record.doc);
    doc.title = 'Beat 1 wireframe fixture';
    doc.renderMode = '2.5dSpatial';
    doc.format.aspectRatio = '16:9';
    doc.background = { ...doc.background, family: 'solid', preset: 'solidColor', stageMood: 'studioCycloramaWhite', customBgColor: '#FAFAFA' };
    const beat = doc.beats[0];
    beat.durationSec = 2.2;
    beat.camera = { ...beat.camera, move: 'pushIn', moveAmount: 0.08, focalLengthMm: 45, pitchX: 0, yawY: 0, rollZ: 0, zoom: 1 };
    const cardPath = 'M 22 0 H 238 A 22 22 0 0 1 260 22 V 328 A 22 22 0 0 1 238 350 H 22 A 22 22 0 0 1 0 328 V 22 A 22 22 0 0 1 22 0 Z';
    const card = (id: string, x: number, z: number, rotationDeg: number, rot3dY: number, color: string) => ({ id, kind: 'vector', name: id, x, y: 53, widthPct: 22.5, z, rotationDeg, rot3dY, perspectivePx: 1100, vectorPrimitive: 'path', vectorPathData: cardPath, vectorViewBox: '0 0 260 350', vectorFill: { kind: 'solid', color }, vectorStroke: { kind: 'none' }, entrance: 'none' });
    beat.layers = [
      { ...card('whop-blue', 69, 4, -4, 14, '#3B5BFF'), motionKeyframes: [
        { id: 'x0', channel: 'x', timeSec: 0.15, value: 69, easing: 'easeOut' }, { id: 'x1', channel: 'x', timeSec: 0.72, value: 57.5, easing: 'springGentle' },
        { id: 'r0', channel: 'rotationDeg', timeSec: 0.15, value: -4, easing: 'easeOut' }, { id: 'r1', channel: 'rotationDeg', timeSec: 0.72, value: -16, easing: 'springGentle' },
      ] },
      { ...card('whop-lime', 80.5, 5, 16, -14, '#B8FF57'), y: 53 },
      { id: 'whop-blue-title', kind: 'text', name: 'Presets', text: 'Presets', parentLayerId: 'whop-blue', x: 69, y: 33, z: 6, widthPct: 19, fontSizeMu: 3.5, fontWeight: 800, align: 'left', colorTone: 'custom', customColor: '#FFFFFF', entrance: 'none' },
      { ...card('whop-orange', 69, 12, -3, -8, '#FF440A'), y: 50, widthPct: 26, rot3dX: -4, motionKeyframes: [
        { id: 'ry0', channel: 'rot3dY', timeSec: 0.04, value: -14, easing: 'easeOut' }, { id: 'ry1', channel: 'rot3dY', timeSec: 1.35, value: 4, easing: 'easeInOut' }, { id: 'ry2', channel: 'rot3dY', timeSec: 2.15, value: -4, easing: 'easeInOut' },
      ] },
      { id: 'whop-orange-title', kind: 'text', name: 'Motion', text: 'Motion', parentLayerId: 'whop-orange', x: 69, y: 28.5, z: 14, widthPct: 21.5, fontSizeMu: 4.6, fontWeight: 800, align: 'left', colorTone: 'custom', customColor: '#0F1115', entrance: 'none' },
      { id: 'whop-model', kind: 'model3d', name: 'Chrome knot', x: 69, y: 51, z: 30, widthPct: 48, scale: 1.45, assembly3d: 'Primitive3D', primitiveShape: 'torusKnot', primitiveColor: '#F8FAFC', material3d: 'brushedMetal', renderPlane: 'above2d', rot3dX: 14, rot3dY: -22, spinSpeed: 0.95, tubeRadius: 0.24, entrance: 'none' },
    ];
    await state.importProjectRecord({ ...record, doc });
    return record.id as string;
  });
  await page.goto(`/studio/${id}`);
  await page.getByRole('tab', { name: /^Editor/ }).click();
  await expect(page.locator('[data-m2m-stage-canvas]')).toBeVisible();
  await bindStore(page);
  return id;
}

const layerLocator = (page: Page, id: string) => page.locator(`[data-m2m-stage-canvas] [data-m2m-layer-id="${id}"]`);

async function getTransform(page: Page, id: string) {
  return layerLocator(page, id).evaluate((node) => (node as HTMLElement).style.transform);
}

test('editor keeps legacy flat cards flat at mobile size while preserving authored perspective', async ({ page }, testInfo) => {
  await openFixture(page);
  const canvas = page.locator('[data-m2m-stage-canvas]');
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width / box!.height).toBeCloseTo(16 / 9, 2);
  expect(await getTransform(page, 'parity-orange')).toMatch(/rotate\(-3(?:\.0)?deg\)/);
  expect(await getTransform(page, 'parity-orange')).not.toContain('rotateX');
  expect(await getTransform(page, 'parity-blue')).toMatch(/rotate\(-12(?:\.0)?deg\)/);
  expect(await getTransform(page, 'parity-blue')).not.toContain('translate3d');
  expect(await getTransform(page, 'parity-title')).not.toContain('perspective');
  expect(await getTransform(page, 'parity-authored')).toContain('perspective(420px)');
  expect(await getTransform(page, 'parity-authored')).toMatch(/rotateX\(35(?:\.0)?deg\) rotateY\(-20(?:\.0)?deg\)/);
  expect(await getTransform(page, 'parity-model')).not.toContain('rotateX');
  await expect(layerLocator(page, 'parity-model').getByText('UPLOAD A GLB MODEL')).toBeVisible();
  await expect(canvas.locator('[data-m2m-model-placeholder="missing"]')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('editor-flat-cards.png') });
});

test('editor keeps a missing model visible beside authored WebGL and leaves project thumbnail unchanged', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const id = await openFixture(page, true);
  const canvas = page.locator('[data-m2m-stage-canvas]');
  await expect(layerLocator(page, 'parity-procedural')).toBeVisible();
  await expect(layerLocator(page, 'parity-model').getByText('UPLOAD A GLB MODEL')).toBeVisible();
  await expect(layerLocator(page, 'parity-procedural').locator('[data-m2m-model-placeholder]')).toHaveCount(0);
  await expect.poll(() => canvas.locator('canvas').count()).toBeGreaterThan(0);
  await expect.poll(() => canvas.locator('canvas').evaluateAll((nodes) => nodes.some((node) => (node as HTMLCanvasElement).width > 0 && (node as HTMLCanvasElement).height > 0))).toBe(true);
  // The WebGL compositor can keep the Stage's bounding box changing between RAFs on CI.
  // This is an artifact, not a pixel assertion: capture the current viewport clip without
  // locator.screenshot's indefinite stability wait (the canvas readiness checks above still run).
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  const viewport = page.viewportSize()!;
  const x = Math.max(0, Math.floor(box!.x));
  const y = Math.max(0, Math.floor(box!.y));
  const width = Math.min(Math.ceil(box!.width), viewport.width - x);
  const height = Math.min(Math.ceil(box!.height), viewport.height - y);
  await page.screenshot({ path: testInfo.outputPath('editor-with-webgl.png'), ...(width > 0 && height > 0 ? { clip: { x, y, width, height } } : {}), animations: 'disabled', timeout: 60_000 });
  await page.goto('/projects');
  await expect(page.getByText('Canvas parity fixture', { exact: true })).toBeVisible();
  const card = page.locator('.m2m-card').filter({ hasText: 'Canvas parity fixture' });
  // v0.14.6: the upload slot is strictly CustomGlb — procedural thumbnails show
  // a plain slot instead of "UPLOAD A GLB MODEL" (was 2: CustomGlb + Primitive3D).
  await expect(card.getByText('UPLOAD A GLB MODEL')).toHaveCount(1);
  expect(await card.locator('canvas').evaluateAll((nodes) => nodes.some((node) => (node as HTMLCanvasElement).style.zIndex === '2'))).toBe(false);
  await expect(card.getByRole('button', { name: 'Open', exact: true })).toBeVisible();
  await page.goto(`/studio/${id}`);
  await page.getByRole('tab', { name: /^Editor/ }).click();
  await expect(page.locator('[data-m2m-stage-canvas]')).toBeVisible();
});

async function brightLabelPixels(page: Page, frame: { x: number; y: number; width: number; height: number }, label: { x: number; y: number; width: number; height: number }, screenshot: Buffer) {
  return page.evaluate(async ({ base64, frame, label }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const sx = image.width / frame.width, sy = image.height / frame.height;
    const x0 = Math.max(0, Math.floor((label.x - frame.x + label.width * 0.03) * sx));
    const x1 = Math.min(image.width, Math.ceil((label.x - frame.x + label.width * 0.47) * sx));
    const y0 = Math.max(0, Math.floor((label.y - frame.y + label.height * 0.25) * sy));
    const y1 = Math.min(image.height, Math.ceil((label.y - frame.y + label.height * 0.75) * sy));
    const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let bright = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 190 && data[i + 1] > 190 && data[i + 2] > 190) bright++;
    return { bright, area: (x1 - x0) * (y1 - y0) };
  }, { base64: screenshot.toString('base64'), frame, label });
}

test('Beat 1 tilted cards cannot occlude their own labels or move the WebGL canvas, and paused scrubbing follows the timeline', async ({ page }, testInfo) => {
  await openWhopStyleFixture(page);
  const canvas = page.locator('[data-m2m-stage-canvas]');
  const blue = layerLocator(page, 'whop-blue');
  const label = layerLocator(page, 'whop-blue-title');
  await expect.poll(() => blue.evaluate((el) => parseFloat((el as HTMLElement).style.left))).toBeCloseTo(57.5, 1);
  await expect(page.locator('[data-m2m-stage-layer-plane]')).toHaveCSS('transform-style', 'flat');
  await expect(page.locator('[data-m2m-stage-beat-plane]')).toHaveCSS('transform-style', 'flat');
  await expect(blue).toHaveCSS('transform', /matrix3d/);
  const above = page.locator('[data-m2m-stage-above3d]');
  await expect(above).toHaveCSS('z-index', '35');
  await expect.poll(() => above.evaluate((el) => { const c = el as HTMLCanvasElement; const ctx = c.getContext('2d'); if (!ctx || !c.width) return 0; const data = ctx.getImageData(Math.floor(c.width * 0.5), Math.floor(c.height * 0.25), Math.floor(c.width * 0.35), Math.floor(c.height * 0.55)).data; let count = 0; for (let i = 3; i < data.length; i += 16) if (data[i] > 0) count++; return count; }), { timeout: 30000 }).toBeGreaterThan(100);
  await expect(canvas.locator('[data-m2m-model-placeholder]')).toHaveCount(0);
  const frame = await canvas.boundingBox(); const labelBox = await label.boundingBox();
  expect(frame).not.toBeNull(); expect(labelBox).not.toBeNull();
  const screenshot = await canvas.screenshot({ path: testInfo.outputPath('whop-style-beat1.png') });
  const pixels = await brightLabelPixels(page, frame!, labelBox!, screenshot);
  expect(pixels.bright / pixels.area).toBeGreaterThan(0.008);
  await page.evaluate(() => window.canvasParityStore.getState().seekTo(0));
  await expect.poll(() => blue.evaluate((el) => parseFloat((el as HTMLElement).style.left))).toBeCloseTo(69, 1);
  await page.evaluate(() => window.canvasParityStore.getState().seekTo(1.1));
  await expect.poll(() => blue.evaluate((el) => parseFloat((el as HTMLElement).style.left))).toBeCloseTo(57.5, 1);
  await page.evaluate(() => { const store = window.canvasParityStore.getState(); store.setPlaying(true); store.seekTo(1.0); });
  await expect.poll(() => page.evaluate(() => window.canvasParityStore.getState().isPlaying)).toBe(true);
  await page.evaluate(() => window.canvasParityStore.getState().setPlaying(false));
  await expect.poll(() => page.evaluate(() => window.canvasParityStore.getState().stageTimeExplicit)).toBe(true);
  await page.evaluate(() => { const store = window.canvasParityStore.getState(); store.setPlaying(true); store.stepPlayback(3); });
  await expect.poll(() => page.evaluate(() => window.canvasParityStore.getState().isPlaying)).toBe(false);
  await expect.poll(() => page.evaluate(() => window.canvasParityStore.getState().stageTimeExplicit)).toBe(true);
});
