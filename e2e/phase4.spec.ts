import { expect, test, type Page } from '@playwright/test';

async function openDirector(page: Page) {
  await openLab(page);
  await page.evaluate(() => {
    const state = window.phase4TestStore.getState();
    state.updateByok({ providerId: 'meta-ai', model: 'fixture-model', baseUrl: 'https://api.meta.ai/v1', apiKey: 'fixture-only-not-a-real-secret', rememberKeyLocally: false });
    state.setDesktopLeftTab('director');
    state.setMobileTab('director');
    state.setMobileSheetSnap('full');
  });
}

function directorResponse(code: string) {
  const text = `Prepared a precise edit.\n\`\`\`openui-stage\n${code}\n\`\`\``;
  return `data: ${JSON.stringify({ type: 'delta', text })}\n\ndata: ${JSON.stringify({ type: 'done', completed: true, finishReason: 'stop' })}\n\n`;
}

test('director commits validated edits and rejects invalid actions without false success', async ({ page }) => {
  await openDirector(page);
  const options = JSON.stringify(JSON.stringify({ patch: { text: 'Verified creative edit' } }));
  let code = `edit = StudioEdit("patchLayer", ["p4-construction-title"], ${options})\nroot = EditBatch([edit])`;
  await page.route('**/api/ai/stream', (route) => route.fulfill({ contentType: 'text/event-stream', body: directorResponse(code) }));
  const input = page.locator('.m2m-agent-input textarea');
  await input.fill('Change only the construction title.');
  await page.getByRole('button', { name: 'Send direction', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.phase4TestStore.getState().activeProject.doc.beats[0].layers.find((layer: { id: string }) => layer.id === 'p4-construction-title').text)).toBe('Verified creative edit');
  await expect(page.getByTestId('director-thinking-bubble')).toHaveCount(0);
  expect(await page.evaluate(() => window.phase4TestStore.getState().agentLastReceipt.status)).toBe('committed');
  code = 'root = MotionVideo("Invalid action", missingConfig, [])';
  await input.fill('Prepare a second precise edit.');
  await page.getByRole('button', { name: 'Send direction', exact: true }).click();
  await expect(page.locator('.m2m-agent-message').last()).toContainText('Edit rejected');
  await expect(page.getByTestId('director-thinking-bubble')).toHaveCount(0);
  expect(await page.evaluate(() => window.phase4TestStore.getState().activeProject.doc.beats[0].layers.find((layer: { id: string }) => layer.id === 'p4-construction-title').text)).toBe('Verified creative edit');
  await expect(page.locator('.m2m-agent-message').last()).not.toContainText('Applied to stage');
});

test('director preserves technical examples and interrupted conversation without changing the film', async ({ page }) => {
  await openDirector(page);
  const before = await page.evaluate(() => JSON.stringify(window.phase4TestStore.getState().activeProject.doc));
  let body = `data: ${JSON.stringify({ type: 'delta', text: 'Here is the exact property.\n\n```json\n{"vectorPoints":5}\n```' })}\n\ndata: ${JSON.stringify({ type: 'done', completed: true, finishReason: 'stop' })}\n\n`;
  await page.route('**/api/ai/stream', (route) => route.fulfill({ contentType: 'text/event-stream', body }));
  const input = page.locator('.m2m-agent-input textarea');
  await input.fill('What exact props did the API reject?');
  await page.getByRole('button', { name: 'Send direction', exact: true }).click();
  await expect(page.locator('.m2m-agent-message pre code').last()).toContainText('vectorPoints');
  await expect(page.getByTestId('director-thinking-bubble')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify(window.phase4TestStore.getState().activeProject.doc))).toBe(before);

  body = `data: ${JSON.stringify({ type: 'delta', text: 'The provider sent a partial explanation before disconnecting.' })}\n\n`;
  await input.fill('What went wrong?');
  await page.getByRole('button', { name: 'Send direction', exact: true }).click();
  await expect(page.locator('.m2m-agent-message').last()).toContainText('The provider sent a partial explanation before disconnecting.');
  await expect(page.locator('.m2m-agent-message').last()).toContainText('The reply was interrupted. No document changes were applied');
  expect(await page.evaluate(() => JSON.stringify(window.phase4TestStore.getState().activeProject.doc))).toBe(before);

  body = `data: ${JSON.stringify({ type: 'delta', text: 'I will adjust the title once I have the complete edit.' })}\n\n`;
  await input.fill('Change only the construction title.');
  await page.getByRole('button', { name: 'Send direction', exact: true }).click();
  await expect(page.locator('.m2m-agent-message').last()).toContainText('I will adjust the title once I have the complete edit.');
  await expect(page.locator('.m2m-agent-message').last()).toContainText('The reply was interrupted. No document changes were applied');
  expect(await page.evaluate(() => JSON.stringify(window.phase4TestStore.getState().activeProject.doc))).toBe(before);

  body = `data: ${JSON.stringify({ type: 'delta', text: 'The provider sent a partial response before an upstream failure.' })}\n\ndata: ${JSON.stringify({ type: 'error', code: '503', message: 'Service unavailable' })}\n\n`;
  await input.fill('What happened?');
  await page.getByRole('button', { name: 'Send direction', exact: true }).click();
  await expect(page.locator('.m2m-agent-message').last()).toContainText('The provider sent a partial response before an upstream failure.');
  await expect(page.locator('.m2m-agent-message').last()).toContainText('Provider upstream error (HTTP 503)');
  expect(await page.evaluate(() => JSON.stringify(window.phase4TestStore.getState().activeProject.doc))).toBe(before);
});

test('director Stop discards a delayed provider action', async ({ page }) => {
  await openDirector(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const options = JSON.stringify(JSON.stringify({ patch: { text: 'Must not be applied' } }));
  await page.route('**/api/ai/stream', async (route) => {
    await held;
    await route.fulfill({ contentType: 'text/event-stream', body: directorResponse(`edit = StudioEdit("patchLayer", ["p4-construction-title"], ${options})\nroot = EditBatch([edit])`) }).catch(() => undefined);
  });
  const before = await page.evaluate(() => JSON.stringify(window.phase4TestStore.getState().activeProject.doc));
  const request = page.waitForRequest('**/api/ai/stream');
  await page.locator('.m2m-agent-input textarea').fill('Prepare a title edit.');
  await page.getByRole('button', { name: 'Send direction', exact: true }).click();
  await request;
  await page.getByRole('button', { name: 'Stop response', exact: true }).click();
  release();
  await expect(page.getByTestId('director-thinking-bubble')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify(window.phase4TestStore.getState().activeProject.doc))).toBe(before);
  expect(await page.evaluate(() => window.phase4TestStore.getState().agentStageTransaction)).toBeNull();
});

declare global {
  interface Window {
    phase4TestStore: { getState: () => any };
  }
}

async function bindStore(page: Page) {
  await page.evaluate(async () => {
    const resource = performance
      .getEntriesByType('resource')
      .find((entry) => new URL(entry.name).pathname === '/src/store/studioStore.ts');
    if (!resource) throw new Error('The application store module did not load.');
    window.phase4TestStore = (await import(resource.name)).useStudioStore;
  });
}

async function openLab(page: Page) {
  await page.goto('/projects');
  await bindStore(page);
  const id = await page.evaluate(async () => {
    const record = await window.phase4TestStore.getState().createNewProject('phase4-workbench-lab');
    return record.id as string;
  });
  await page.goto(`/studio/${id}`);
  // Template projects deliberately open in Plan; the workbench needs the manual Editor canvas.
  await expect(page.getByRole('tab', { name: /^Plan/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: /^Editor/ }).click();
  await expect(page.locator('[data-m2m-stage-canvas]')).toBeVisible();
  await bindStore(page);
}

async function select(page: Page, beat: string, layer: string, props = false) {
  await page.evaluate(
    async ({ beat, layer, props }) => {
      const s = window.phase4TestStore.getState();
      s.selectBeat(beat);
      s.selectLayer(layer);
      s.setInspectorTab('properties');
      if (props) {
        // Desktop mounts the inspector in the left column gated by desktopLeftTab;
        // mobile mounts it in the sheet gated by mobileActiveTab. Set both.
        s.setDesktopLeftTab('properties');
        s.setMobileTab('properties');
        s.setMobileSheetSnap('half');
      }
    },
    { beat, layer, props }
  );
}

test('pen, pencil, persistent undo and redo work with real pointer input', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openLab(page);
  await page.getByRole('button', { name: 'Vector Studio', exact: true }).click();
  await page.getByRole('button', { name: 'Pen', exact: true }).click();
  const canvas = page.getByLabel('pen drawing canvas');
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.35);
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.5, { steps: 8 });
  await page.mouse.up();
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.65);
  await page.keyboard.press('Enter');
  await expect(canvas).toHaveCount(0);
  const created = await page.evaluate(() => {
    const s = window.phase4TestStore.getState();
    return {
      id: s.selectedLayerId,
      count: s.activeProject.doc.beats[0].layers.length,
      path: s.activeProject.doc.beats[0].layers.find(
        (l: { id: string }) => l.id === s.selectedLayerId
      ).vectorPathData,
    };
  });
  expect(created.path).toContain('C');
  await page.keyboard.press('Control+z');
  await expect
    .poll(() =>
      page.evaluate(
        () => window.phase4TestStore.getState().activeProject.doc.beats[0].layers.length
      )
    )
    .toBe(created.count - 1);
  await page.keyboard.press('Control+Shift+z');
  await expect
    .poll(() =>
      page.evaluate(
        () => window.phase4TestStore.getState().activeProject.doc.beats[0].layers.length
      )
    )
    .toBe(created.count);
  await page.getByRole('button', { name: 'Pencil', exact: true }).click();
  const pencil = (await page.getByLabel('pencil drawing canvas').boundingBox())!;
  await page.mouse.move(pencil.x + pencil.width * 0.2, pencil.y + pencil.height * 0.7);
  await page.mouse.down();
  for (let i = 1; i <= 16; i++)
    await page.mouse.move(
      pencil.x + pencil.width * (0.2 + i * 0.035),
      pencil.y + pencil.height * (0.65 + Math.sin(i / 3) * 0.12)
    );
  await page.mouse.up();
  await expect(page.getByLabel('pencil drawing canvas')).toHaveCount(0);
  const name = await page.evaluate(() => {
    const s = window.phase4TestStore.getState();
    return s.activeProject.doc.beats[0].layers.find(
      (l: { id: string }) => l.id === s.selectedLayerId
    ).name;
  });
  expect(name).toBe('Pencil Drawing');
  expect(errors).toEqual([]);
});

test('node drags, Escape rollback and gradient handles work on the stage', async ({ page }) => {
  await openLab(page);
  await select(page, 'p4-nodes', 'p4-curve');
  await page.getByRole('button', { name: 'Vector Studio', exact: true }).click();
  await page.getByRole('button', { name: 'Node', exact: true }).click();
  const original = await page.evaluate(
    () => window.phase4TestStore.getState().activeProject.doc.beats[1].layers[0].vectorPathData
  );
  const anchor = (await page.getByRole('button', { name: 'Anchor 0', exact: true }).boundingBox())!;
  await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2);
  await page.mouse.down();
  await page.mouse.move(anchor.x + anchor.width / 2 + 12, anchor.y + anchor.height / 2 + 8, {
    steps: 5,
  });
  expect(
    await page.evaluate(
      () =>
        window.phase4TestStore.getState().dragStartDocSnapshot?.beats[1].layers[0].vectorPathData
    )
  ).toBe(original);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  const rolledBack = await page.evaluate(
    () => window.phase4TestStore.getState().activeProject.doc.beats[1].layers[0].vectorPathData
  );
  expect(rolledBack).toBe(original);
  await select(page, 'p4-gradients', 'p4-gradient-fill');
  await page.getByRole('button', { name: 'Gradient', exact: true }).click();
  const handle = (await page
    .getByRole('button', { name: 'Gradient start', exact: true })
    .boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 14, handle.y + handle.height / 2 + 8, {
    steps: 5,
  });
  await page.mouse.up();
  const changed = await page.evaluate(
    () => window.phase4TestStore.getState().activeProject.doc.beats[4].layers[0].vectorFill.startX
  );
  expect(changed).not.toBeCloseTo(0.1, 3);
});

test('inspector symbol edits propagate and detach without horizontal layout overflow', async ({
  page,
}, testInfo) => {
  await openLab(page);
  await select(page, 'p4-symbols', 'p4-instance-a', true);
  const points = page.getByRole('spinbutton', { name: 'Points', exact: true });
  await points.fill('9');
  await points.press('Tab');
  const values = await page.evaluate(() =>
    window.phase4TestStore
      .getState()
      .activeProject.doc.beats[5].layers.filter((l: { kind: string }) => l.kind === 'vector')
      .map((l: { vectorPoints: number }) => l.vectorPoints)
  );
  expect(values).toEqual([9, 9, 9]);
  await page.getByRole('button', { name: 'Detach Symbol', exact: true }).click();
  await points.fill('7');
  await points.press('Tab');
  const detached = await page.evaluate(() =>
    window.phase4TestStore
      .getState()
      .activeProject.doc.beats[5].layers.filter((l: { kind: string }) => l.kind === 'vector')
      .map((l: { vectorPoints: number }) => l.vectorPoints)
  );
  expect(detached).toEqual([9, 7, 9]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
  ).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('phase4-workbench.png'), fullPage: true });
});

test('SVG upload, editable download, re-import and unsafe-file rejection work through the toolbar', async ({
  page,
}) => {
  await openLab(page);
  await page.getByRole('button', { name: 'Vector Studio', exact: true }).click();
  const input = page.locator('[aria-label="Vector tools"] input[type="file"]');
  const before = await page.evaluate(
    () => window.phase4TestStore.getState().activeProject.doc.beats[0].layers.length
  );
  await input.setInputFiles({
    name: 'shape.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#55C1B5" d="M10 10H90V90H10Z"/></svg>'
    ),
  });
  await expect
    .poll(() =>
      page.evaluate(
        () => window.phase4TestStore.getState().activeProject.doc.beats[0].layers.length
      )
    )
    .toBe(before + 1);
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export SVG', exact: true }).click();
  const download = await downloadEvent;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const svg = Buffer.concat(chunks);
  expect(svg.toString()).toContain('data-m2m-vector="true"');
  await input.setInputFiles({ name: 'round-trip.svg', mimeType: 'image/svg+xml', buffer: svg });
  await expect
    .poll(() =>
      page.evaluate(
        () => window.phase4TestStore.getState().activeProject.doc.beats[0].layers.length
      )
    )
    .toBe(before + 2);
  await input.setInputFiles({
    name: 'rejected.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg><script>void 0</script></svg>'),
  });
  await expect(page.locator('.m2m-vector-error')).toContainText('Unsupported SVG element');
  expect(
    await page.evaluate(
      () => window.phase4TestStore.getState().activeProject.doc.beats[0].layers.length
    )
  ).toBe(before + 2);
});

test('native SVG and Canvas export agree for gradients, all mask modes, curves and repeaters', async ({
  page,
}) => {
  await page.goto('/projects');
  const results = await page.evaluate(async () => {
    const fixturePath = '/src/vector/phase4Fixture.ts';
    const renderPath = '/src/vector/vectorRendering.ts';
    const scenePath = '/src/vector/vectorScene.ts';
    const { createPhase4WorkbenchFixture } = await import(fixturePath);
    const { paintVectorCanvas, vectorSvgMarkup } = await import(renderPath);
    const { resolveVectorSymbol } = await import(scenePath);
    const doc = createPhase4WorkbenchFixture();
    const layers = doc.beats
      .flatMap((b: { layers: Array<{ kind: string }> }) => b.layers)
      .filter((l: { kind: string }) => l.kind === 'vector')
      .map((layer: unknown) => resolveVectorSymbol(doc, layer));
    layers.push({
      ...layers[0],
      id: 'repeat-proof',
      vectorRepeaterCopies: 3,
      vectorRepeaterScale: 0.8,
      vectorRepeaterRotation: 25,
      vectorRepeaterOpacityEnd: 0.4,
      vectorMaskMode: 'inverted',
      vectorClipPathData: 'M0 0H50V100H0Z',
    });
    layers.push({
      ...layers[0],
      id: 'stretch-proof',
      heightScale: 1.7,
      vectorPrimitive: 'path',
      vectorViewBox: '10 20 100 50',
      vectorPathData: 'M 10 20 H 110 V 70 H 10 Z',
    });
    const results: Array<{ id: string; meanError: number; largeDifferenceFraction: number }> = [];
    for (const layer of layers) {
      const size = 240;
      const native = document.createElement('canvas');
      const exported = document.createElement('canvas');
      native.width = exported.width = size;
      native.height = exported.height = size;
      const n = native.getContext('2d')!;
      const e = exported.getContext('2d')!;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" preserveAspectRatio="none" viewBox="${layer.vectorViewBox}">${vectorSvgMarkup(layer, 0.6, 'pixel-proof')}</svg>`;
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      const image = new Image();
      image.src = url;
      await image.decode();
      n.drawImage(image, 0, (size - size * layer.heightScale) / 2, size, size * layer.heightScale);
      URL.revokeObjectURL(url);
      e.translate(size / 2, size / 2);
      paintVectorCanvas(e, layer, size, size * layer.heightScale, 0.6);
      const a = n.getImageData(0, 0, size, size).data;
      const b = e.getImageData(0, 0, size, size).data;
      let total = 0;
      let large = 0;
      for (let i = 0; i < a.length; i += 4) {
        let difference = 0;
        for (let channel = 0; channel < 4; channel++)
          difference += Math.abs(a[i + channel] - b[i + channel]);
        total += difference;
        if (difference > 100) large++;
      }
      results.push({
        id: layer.id,
        meanError: total / a.length,
        largeDifferenceFraction: large / (size * size),
      });
    }
    return results;
  });
  for (const result of results) {
    expect(result.meanError, JSON.stringify(result)).toBeLessThan(2.5);
    expect(result.largeDifferenceFraction, JSON.stringify(result)).toBeLessThan(0.02);
  }
});
