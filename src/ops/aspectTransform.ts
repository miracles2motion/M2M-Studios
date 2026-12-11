import type { AspectRatio, BeatNode, MotionDoc, StageLayer } from '../types/motionDoc';

/**
 * Aspect-ratio reflow (Phase D: extracted from the retired safe-zone engine).
 * The old platform envelopes survive ONLY as a renormalization frame for
 * cross-aspect reflow math (mapping normalized positions between frames).
 * They no longer clamp, shrink, audit, or gate any layer - full-bleed
 * artwork at any position/size passes through untouched.
 */

export interface ReflowFrame {
  aspectRatio: AspectRatio;
  /** Left safe boundary in stage width % (0..100) */
  left: number;
  /** Right safe boundary in stage width % (0..100) */
  right: number;
  /** Top safe boundary in stage height % (0..100) */
  top: number;
  /** Bottom safe boundary in stage height % (0..100) */
  bottom: number;
  /** Usable safe width in % (`right - left`) */
  widthPct: number;
  /** Usable safe height in % (`bottom - top`) */
  heightPct: number;
  label: string;
  platformHint: string;
}

/**
 * Canonical platform-accurate reflow frame envelopes for all 6 Studio orientations.
 * Used identically by:
 *  - StageViewport visual reflow frame guide overlay & 1-click "Fit Safe" toolbar
 *  - Cross-orientation reflow (`9:16` <-> `16:9` <-> `1:1` <-> `4:5` <-> `5:4` <-> `4:3`)
 *  - Spatial Linter (`lintMotionDoc` & `lintAndHealMotionDoc`)
 *  - AI Co-Director (`ReflowFit` OpenUI tool + prompt telemetry)
 */
export function getReflowFrame(aspectRatio: AspectRatio): ReflowFrame {
  switch (aspectRatio) {
    case '9:16':
      return {
        aspectRatio,
        left: 7,
        right: 93,
        top: 11,
        bottom: 82,
        widthPct: 86,
        heightPct: 71,
        label: 'Reels / TikTok / Shorts Safe',
        platformHint: 'Clears top status bar (11%) & bottom caption/scrubber UI (18%)',
      };
    case '4:5':
      return {
        aspectRatio,
        left: 7,
        right: 93,
        top: 9,
        bottom: 87,
        widthPct: 86,
        heightPct: 78,
        label: 'Portrait Social Feed Safe',
        platformHint: 'Clears feed header (9%) & lower action strip (13%)',
      };
    case '1:1':
      return {
        aspectRatio,
        left: 8,
        right: 92,
        top: 9,
        bottom: 89,
        widthPct: 84,
        heightPct: 80,
        label: 'Square Carousel Safe',
        platformHint: 'Balanced 8–11% square title-safe margin',
      };
    case '16:9':
      return {
        aspectRatio,
        left: 7,
        right: 93,
        top: 10,
        bottom: 88,
        widthPct: 86,
        heightPct: 78,
        label: 'Widescreen Title-Safe',
        platformHint: 'YouTube / Broadcast 16:9 title-safe & player scrubber margin',
      };
    case '5:4':
      return {
        aspectRatio,
        left: 7,
        right: 93,
        top: 9,
        bottom: 89,
        widthPct: 86,
        heightPct: 80,
        label: 'Editorial 5:4 Safe',
        platformHint: 'Editorial horizontal title-safe frame',
      };
    case '4:3':
      return {
        aspectRatio,
        left: 7,
        right: 93,
        top: 9,
        bottom: 89,
        widthPct: 86,
        heightPct: 80,
        label: 'Classic 4:3 Safe',
        platformHint: 'Classic 4:3 broadcast title-safe frame',
      };
  }
}

export function transformBeatForAspectRatio(
  beat: BeatNode,
  fromAspect: AspectRatio,
  toAspect: AspectRatio,
  isFinalCta = false
): BeatNode {
  if (fromAspect === toAspect) {
    // Phase D: same-aspect is now identity - no safe-zone fit/shrink on creation.
    return beat;
  }

  const fromEnv = getReflowFrame(fromAspect);
  const toEnv = getReflowFrame(toAspect);

  const isWideTarget =
    toAspect === '16:9' || toAspect === '4:3' || toAspect === '5:4';
  const isPortraitTarget = toAspect === '9:16' || toAspect === '4:5';
  const isSquareTarget = toAspect === '1:1';

  // Helper: map normalized position within `fromEnv` into `toEnv`
  const mapReflowCoord = (x: number, y: number): { x: number; y: number } => {
    const ux = (x - fromEnv.left) / Math.max(1, fromEnv.widthPct);
    const uy = (y - fromEnv.top) / Math.max(1, fromEnv.heightPct);
    return {
      x: Number((toEnv.left + Math.max(0.05, Math.min(0.95, ux)) * toEnv.widthPct).toFixed(1)),
      y: Number((toEnv.top + Math.max(0.05, Math.min(0.95, uy)) * toEnv.heightPct).toFixed(1)),
    };
  };

  let candidateBeat: BeatNode = beat;

  if (isFinalCta || beat.layers.length <= 1) {
    candidateBeat = {
      ...beat,
      layers: beat.layers.map((l) => {
        const mapped = mapReflowCoord(l.x, l.y);
        const nextWidth = isPortraitTarget
          ? Math.min(82, Math.max(l.widthPct, l.kind === 'text' ? 76 : l.widthPct))
          : isWideTarget
          ? Math.min(72, l.widthPct)
          : Math.min(78, l.widthPct);
        return {
          ...l,
          x: Math.abs(l.x - 50) <= 4 ? 50 : mapped.x,
          y: Math.abs(l.y - 50) <= 4 ? 50 : mapped.y,
          widthPct: nextWidth,
        };
      }),
    };
  } else {
    const indexed = beat.layers.map((l, idx) => ({ l, idx }));
    const textItems = indexed
      .filter(({ l }) => l.kind === 'text')
      .sort((a, c) => a.l.y - c.l.y || a.idx - c.idx);
    const visualItems = indexed
      .filter(({ l }) => l.kind !== 'text' && l.kind !== 'shape')
      .sort((a, c) => a.l.y - c.l.y || a.l.x - c.l.x || a.idx - c.idx);
    const shapeItems = indexed.filter(({ l }) => l.kind === 'shape');

    if (isWideTarget) {
      const patchedById = new Map<string, StageLayer>();

      if (textItems.length >= 1 && textItems.length <= 2 && visualItems.length === 1) {
        if (textItems.length === 1) {
          const t0 = textItems[0].l;
          patchedById.set(t0.id, {
            ...t0,
            x: 30,
            y: 48,
            widthPct: 40,
            align: 'left',
            fontSizeMu: Math.min(t0.fontSizeMu, 6.0),
          });
        } else {
          const head = textItems[0].l;
          const sub = textItems[1].l;
          patchedById.set(head.id, {
            ...head,
            x: 28,
            y: 35,
            widthPct: 40,
            align: 'left',
            fontSizeMu: Math.min(head.fontSizeMu, 5.6),
          });
          patchedById.set(sub.id, {
            ...sub,
            x: 28,
            y: 62,
            widthPct: 40,
            align: 'left',
            fontSizeMu: Math.min(sub.fontSizeMu, 2.4),
          });
        }
        const vis = visualItems[0].l;
        patchedById.set(vis.id, {
          ...vis,
          x: 74,
          y: 49,
          widthPct: 38,
          heightScale:
            vis.kind === 'widget' ? Math.min(vis.heightScale || 1, 0.92) : vis.heightScale,
        });
        shapeItems.forEach(({ l }) =>
          patchedById.set(l.id, {
            ...l,
            x: 28,
            y: 77,
            widthPct: Math.min(32, l.widthPct),
          })
        );
        candidateBeat = {
          ...beat,
          layers: beat.layers.map((l) => patchedById.get(l.id) ?? l),
        };
      } else if (textItems.length <= 2 && visualItems.length === 2) {
        if (textItems.length === 1) {
          const t0 = textItems[0].l;
          patchedById.set(t0.id, {
            ...t0,
            x: 50,
            y: 22,
            widthPct: 80,
            align: 'center',
            fontSizeMu: Math.min(t0.fontSizeMu, 5.0),
          });
        } else if (textItems.length === 2) {
          const head = textItems[0].l;
          const sub = textItems[1].l;
          patchedById.set(head.id, {
            ...head,
            x: 50,
            y: 20,
            widthPct: 80,
            align: 'center',
            fontSizeMu: Math.min(head.fontSizeMu, 4.7),
          });
          patchedById.set(sub.id, {
            ...sub,
            x: 50,
            y: 35,
            widthPct: 74,
            align: 'center',
            fontSizeMu: Math.min(sub.fontSizeMu, 2.2),
          });
        }
        const cardY = textItems.length === 0 ? 49 : textItems.length === 1 ? 60 : 65;
        patchedById.set(visualItems[0].l.id, {
          ...visualItems[0].l,
          x: 27,
          y: cardY,
          widthPct: 40,
          heightScale:
            visualItems[0].l.kind === 'widget'
              ? Math.min(visualItems[0].l.heightScale || 1, 0.85)
              : visualItems[0].l.heightScale,
        });
        patchedById.set(visualItems[1].l.id, {
          ...visualItems[1].l,
          x: 73,
          y: cardY,
          widthPct: 40,
          heightScale:
            visualItems[1].l.kind === 'widget'
              ? Math.min(visualItems[1].l.heightScale || 1, 0.85)
              : visualItems[1].l.heightScale,
        });
        shapeItems.forEach(({ l }) => {
          const m = mapReflowCoord(l.x, l.y);
          patchedById.set(l.id, { ...l, x: m.x, y: m.y, widthPct: Math.min(36, l.widthPct) });
        });
        candidateBeat = {
          ...beat,
          layers: beat.layers.map((l) => patchedById.get(l.id) ?? l),
        };
      } else if (visualItems.length >= 3) {
        const hasText = textItems.length > 0;
        if (hasText) {
          const head = textItems[0].l;
          patchedById.set(head.id, {
            ...head,
            x: 50,
            y: 18,
            widthPct: 80,
            align: 'center',
            fontSizeMu: Math.min(head.fontSizeMu, 4.3),
          });
          textItems.slice(1).forEach(({ l }, ti) => {
            patchedById.set(l.id, {
              ...l,
              x: 50,
              y: 29 + ti * 8,
              widthPct: 74,
              align: 'center',
              fontSizeMu: Math.min(l.fontSizeMu, 2.1),
            });
          });
        }
        if (visualItems.length === 3) {
          const rowY = hasText ? 62 : 49;
          const xs = [21, 50, 79];
          visualItems.forEach(({ l }, vi) => {
            patchedById.set(l.id, {
              ...l,
              x: xs[vi],
              y: rowY,
              widthPct: 26,
              heightScale:
                l.kind === 'widget' ? Math.min(l.heightScale || 1, 0.82) : l.heightScale,
            });
          });
        } else {
          const topRowY = hasText ? 46 : 33;
          const botRowY = hasText ? 73 : 69;
          visualItems.forEach(({ l }, vi) => {
            const col = vi % 2;
            const row = Math.floor(vi / 2);
            patchedById.set(l.id, {
              ...l,
              x: col === 0 ? 29 : 71,
              y: row === 0 ? topRowY : botRowY,
              widthPct: 37,
              heightScale:
                l.kind === 'widget' ? Math.min(l.heightScale || 1, 0.76) : l.heightScale,
            });
          });
        }
        shapeItems.forEach(({ l }) => {
          const m = mapReflowCoord(l.x, l.y);
          patchedById.set(l.id, { ...l, x: m.x, y: m.y, widthPct: Math.min(34, l.widthPct) });
        });
        candidateBeat = {
          ...beat,
          layers: beat.layers.map((l) => patchedById.get(l.id) ?? l),
        };
      } else {
        // Custom freeform / multi-text composition -> map proportionally into widescreen safe zone
        candidateBeat = {
          ...beat,
          layers: beat.layers.map((l) => {
            const m = mapReflowCoord(l.x, l.y);
            return {
              ...l,
              x: Math.abs(l.x - 50) <= 4 ? 50 : m.x,
              y: m.y,
              widthPct: Math.min(76, l.widthPct),
            };
          }),
        };
      }
    } else if (isSquareTarget && visualItems.length === 2 && textItems.length <= 2) {
      const patchedById = new Map<string, StageLayer>();
      if (textItems[0]) {
        patchedById.set(textItems[0].l.id, {
          ...textItems[0].l,
          x: 50,
          y: 22,
          widthPct: 80,
          align: 'center',
          fontSizeMu: Math.min(textItems[0].l.fontSizeMu, 5.2),
        });
      }
      if (textItems[1]) {
        patchedById.set(textItems[1].l.id, {
          ...textItems[1].l,
          x: 50,
          y: 37,
          widthPct: 76,
          align: 'center',
          fontSizeMu: Math.min(textItems[1].l.fontSizeMu, 2.3),
        });
      }
      const rowY = textItems.length >= 2 ? 65 : 58;
      patchedById.set(visualItems[0].l.id, {
        ...visualItems[0].l,
        x: 29,
        y: rowY,
        widthPct: 38,
      });
      patchedById.set(visualItems[1].l.id, {
        ...visualItems[1].l,
        x: 71,
        y: rowY,
        widthPct: 38,
      });
      shapeItems.forEach(({ l }) => {
        const m = mapReflowCoord(l.x, l.y);
        patchedById.set(l.id, { ...l, x: m.x, y: m.y, widthPct: Math.min(38, l.widthPct) });
      });
      candidateBeat = {
        ...beat,
        layers: beat.layers.map((l) => patchedById.get(l.id) ?? l),
      };
    } else if (isPortraitTarget) {
      // Reflowing into 9:16 or 4:5 portrait -> clean centered vertical stack inside safe envelope
      const ordered = [...textItems, ...visualItems, ...shapeItems].map(({ l }) => ({
        ...l,
        x: 50,
        widthPct:
          l.kind === 'model3d'
            ? 56
            : l.kind === 'shape'
            ? Math.min(44, l.widthPct)
            : Math.min(82, Math.max(l.widthPct, l.kind === 'text' ? 78 : 74)),
        ...(l.kind === 'text' || l.kind === 'metric' ? { align: 'center' as const } : {}),
      }));

      const step = toEnv.heightPct / Math.max(1, ordered.length);
      const byId = new Map<string, StageLayer>();
      ordered.forEach((l, k) => {
        const cy = toEnv.top + step * (k + 0.5);
        byId.set(l.id, { ...l, y: Number(cy.toFixed(1)) });
      });
      candidateBeat = {
        ...beat,
        layers: beat.layers.map((l) => byId.get(l.id) ?? l),
      };
    } else {
      candidateBeat = {
        ...beat,
        layers: beat.layers.map((l) => {
          const m = mapReflowCoord(l.x, l.y);
          return {
            ...l,
            x: Math.abs(l.x - 50) <= 4 ? 50 : m.x,
            y: m.y,
            widthPct: Math.min(toEnv.widthPct - 4, l.widthPct),
          };
        }),
      };
    }
  }

  // Priority 6: Smart autoLayout reflow across orientation flips (row <-> column)
  const fromVertical = fromAspect === '9:16' || fromAspect === '4:5';
  const toVertical = toAspect === '9:16' || toAspect === '4:5';
  if (fromVertical !== toVertical) {
    candidateBeat = {
      ...candidateBeat,
      layers: candidateBeat.layers.map((l) =>
        l.autoLayout
          ? {
              ...l,
              autoLayout: {
                ...l.autoLayout,
                mode:
                  toVertical && l.autoLayout.mode === 'row'
                    ? 'column'
                    : !toVertical && l.autoLayout.mode === 'column'
                    ? 'row'
                    : l.autoLayout.mode,
              },
            }
          : l
      ),
    };
  }

  // Phase D: cross-aspect reflow only renormalizes positions/sizes above.
  // No final safe-zone fit - layers keep their authored/full-bleed extent.
  return candidateBeat;
}

export function transformDocAspectRatio(doc: MotionDoc, toAspect: AspectRatio): MotionDoc {
  const fromAspect = doc.format.aspectRatio;
  return {
    ...doc,
    format: { ...doc.format, aspectRatio: toAspect },
    beats: doc.beats.map((b, idx) => {
      const isFinalCta = idx === doc.beats.length - 1 && b.role === 'cta';
      return transformBeatForAspectRatio(b, fromAspect, toAspect, isFinalCta);
    }),
  };
}
