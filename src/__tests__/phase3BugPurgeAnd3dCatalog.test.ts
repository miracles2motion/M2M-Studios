import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  STARTER_THING_CATALOG,
  instantiateStarterThing,
} from '../data/starterThingsCatalog';
import {
  collectPlaceholderSlots,
  isSmartReplaceableSlot,
} from '../inspector/PlaceholdersPanel';
import {
  beatNodeSchema,
  motionDocSchema,
  stageLayerSchema,
  thingDefinitionSchema,
} from '../types/motionDoc';

describe('Phase 3 Bug Purge & 3D Studio Catalog (Slice A3-2)', () => {
  it('MotionWidgets.tsx has zero duplicate PromptSearchBar, CodeCollabWindow, or BrowserFrame render cases', () => {
    const widgetFile = readFileSync(
      join(process.cwd(), 'src', 'stage', 'widgets', 'MotionWidgets.tsx'),
      'utf8',
    );
    // v0.14.0 (G1): getDefaultWidgetData moved to widgetDefaults.tsx (entry
    // slimming). Render cases stay in MotionWidgets; default-data cases live in
    // widgetDefaults — uniqueness is asserted across both files.
    const defaultsFile = readFileSync(
      join(process.cwd(), 'src', 'stage', 'widgets', 'widgetDefaults.ts'),
      'utf8',
    );

    const renderCases = ['PromptSearchBar', 'CodeCollabWindow', 'BrowserFrame'] as const;
    for (const kind of renderCases) {
      const renderSwitchMatches = widgetFile.match(new RegExp(`case '${kind}':\\s*\\{`, 'g')) ?? [];
      expect(renderSwitchMatches.length, `Expected exactly 1 render switch case for ${kind}`).toBe(1);

      const defaultDataMatches = (widgetFile.match(new RegExp(`case '${kind}':\\s*\\r?\\n`, 'g')) ?? [])
        .length + (defaultsFile.match(new RegExp(`case '${kind}':\\s*\\r?\\n`, 'g')) ?? []).length;
      expect(defaultDataMatches, `Expected exactly 1 default-data switch case for ${kind}`).toBe(1);
    }
  });

  it('all 7 STARTER_THING_CATALOG recipes parse cleanly against thingDefinitionSchema and instantiate valid layers', () => {
    const expectedIds = [
      'glass-device',
      'articulated-butterfly',
      'bioluminescent-jellyfish',
      'architectural-monolith',
      'kinetic-ribbon-sculpture',
      'precision-chrono-dial',
      'botanical-stem',
    ];
    expect(STARTER_THING_CATALOG).toHaveLength(7);
    expect(STARTER_THING_CATALOG.map((item) => item.id)).toEqual(expectedIds);

    for (const recipe of STARTER_THING_CATALOG) {
      const defParsed = thingDefinitionSchema.safeParse(recipe);
      expect(defParsed.success, `thingDefinitionSchema failed for ${recipe.id}`).toBe(true);

      const { thingDef, layer } = instantiateStarterThing(recipe.id, 'beat-1');
      expect(thingDefinitionSchema.safeParse(thingDef).success).toBe(true);

      const layerParsed = stageLayerSchema.safeParse(layer);
      expect(layerParsed.success, `stageLayerSchema failed for ${recipe.id}`).toBe(true);
      expect(layer.kind).toBe('model3d');
      expect(layer.assembly3d).toBe('Group3D');
      expect(layer.thingInstance?.thingId).toBe(recipe.id);
      expect(layer.parts3d?.length).toBeGreaterThan(0);

      const beatParsed = beatNodeSchema.safeParse({
        id: 'beat-1',
        durationSec: 4,
        layers: [layer],
      });
      expect(beatParsed.success, `beatNodeSchema failed for ${recipe.id}`).toBe(true);
    }
  });

  it('PlaceholdersPanel keeps a filled media layer with isReplaceableSlot: true and mediaDataUrl listed and replaceable', () => {
    const sampleDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    const baseLayer = stageLayerSchema.parse({
      id: 'hero-media-slot',
      kind: 'media',
      name: 'Hero Product Shot',
      mediaKind: 'image',
      mediaUrl: undefined,
      placeholderLabel: '',
      isReplaceableSlot: true,
    });

    const layerWithLegacyDataUrl = {
      ...baseLayer,
      mediaDataUrl: sampleDataUrl,
    };

    const doc = motionDocSchema.parse({
      title: 'Slots Test',
      beats: [
        {
          id: 'beat-1',
          durationSec: 3.5,
          layers: [
            layerWithLegacyDataUrl,
            stageLayerSchema.parse({
              id: 'filled-url-slot',
              kind: 'media',
              name: 'Demo Preview',
              mediaKind: 'image',
              mediaUrl: sampleDataUrl,
              placeholderLabel: 'Product UI Screenshot',
              isReplaceableSlot: true,
            }),
            stageLayerSchema.parse({
              id: 'unmarked-media',
              kind: 'media',
              name: 'Static Background Image',
              mediaKind: 'image',
              mediaUrl: sampleDataUrl,
              placeholderLabel: 'Static',
              isReplaceableSlot: false,
            }),
          ],
        },
      ],
    });

    // Attach mediaDataUrl on the first beat layer to simulate legacy/preview hydration payloads
    (doc.beats[0].layers[0] as typeof layerWithLegacyDataUrl).mediaDataUrl = sampleDataUrl;

    expect(isSmartReplaceableSlot(doc.beats[0].layers[0])).toBe(true);
    expect(isSmartReplaceableSlot(doc.beats[0].layers[1])).toBe(true);
    expect(isSmartReplaceableSlot(doc.beats[0].layers[2])).toBe(false);

    const slots = collectPlaceholderSlots(doc);
    expect(slots.map((s) => s.layerId)).toEqual(['hero-media-slot', 'filled-url-slot']);

    const firstSlot = slots[0];
    expect(firstSlot.isFilled).toBe(true);
    expect(firstSlot.isReplaceableSlot).toBe(true);
    expect(firstSlot.mediaSrc).toBe(sampleDataUrl);
    expect(firstSlot.statusLabel).toBe('Filled · Replaceable');

    const secondSlot = slots[1];
    expect(secondSlot.isFilled).toBe(true);
    expect(secondSlot.isReplaceableSlot).toBe(true);
    expect(secondSlot.statusLabel).toBe('Filled · Replaceable');
  });
});
