import { expect, test, type Page } from '@playwright/test';

test.setTimeout(90_000);

interface CanvasTestStore { getState: () => any }

declare global { interface Window { canvasParityStore: CanvasTestStore } }

async function bindStore(page: Page) {
  await page.evaluate(async () => {
    const resource = performance.getEntriesByType('resource').find((entry) => new URL(entry.name).pathname === '/src/store/studioStore.ts');
    if (!resource) throw new Error('The application store module did not load.');
    window.canvasParityStore = (await import(resource.name)).useStudioStore;
  });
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
  const id = await openFixture(page, true);
  const canvas = page.locator('[data-m2m-stage-canvas]');
  await expect(layerLocator(page, 'parity-procedural')).toBeVisible();
  await expect(layerLocator(page, 'parity-model').getByText('UPLOAD A GLB MODEL')).toBeVisible();
  await expect(layerLocator(page, 'parity-procedural').locator('[data-m2m-model-placeholder]')).toHaveCount(0);
  await expect.poll(() => canvas.locator('canvas').count()).toBeGreaterThan(0);
  await expect.poll(() => canvas.locator('canvas').evaluateAll((nodes) => nodes.some((node) => (node as HTMLCanvasElement).width > 0 && (node as HTMLCanvasElement).height > 0))).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('editor-with-webgl.png') });
  await page.goto('/projects');
  await expect(page.getByText('Canvas parity fixture', { exact: true })).toBeVisible();
  const card = page.locator('.m2m-card').filter({ hasText: 'Canvas parity fixture' });
  await expect(card.getByText('UPLOAD A GLB MODEL')).toHaveCount(2);
  expect(await card.locator('canvas').evaluateAll((nodes) => nodes.some((node) => (node as HTMLCanvasElement).style.zIndex === '2'))).toBe(false);
  await expect(card.getByRole('button', { name: 'Open', exact: true })).toBeVisible();
  await page.goto(`/studio/${id}`);
  await page.getByRole('tab', { name: /^Editor/ }).click();
  await expect(page.locator('[data-m2m-stage-canvas]')).toBeVisible();
});
