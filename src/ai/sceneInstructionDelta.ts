import type { BeatNode, MotionDoc } from '../types/motionDoc';

export type DimensionProfile = '2d' | '2d+3d' | '3d';

export interface SceneInstructionDeltaOptions {
  activeBeatId?: string;
  dimensionProfile?: DimensionProfile;
}

export interface SceneInstructionDeltaResult {
  isInitial: boolean;
  stablePrefix: string;
  turnDelta: string;
  changedKeys: string[];
}

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function summarizeFormatBlock(doc: MotionDoc): string {
  return JSON.stringify({
    title: doc.title,
    aspectRatio: doc.format.aspectRatio,
    resolutionTier: doc.format.resolutionTier,
    fps: doc.format.fps,
    renderMode: doc.renderMode,
    stageMood: doc.background.stageMood,
    backgroundFamily: doc.background.family,
    backgroundPreset: doc.background.preset,
    typography: doc.typography,
    brandKit: {
      accent: doc.brandKit.accent,
      secondary: doc.brandKit.secondary,
      inkDark: doc.brandKit.inkDark,
      inkLight: doc.brandKit.inkLight,
      paperWarm: doc.brandKit.paperWarm,
    },
    bpm: doc.audio.bpm,
    musicBed: doc.audio.musicBed,
  });
}

function summarizeTasteSkillBlock(profile: DimensionProfile): string {
  const rules: Record<DimensionProfile, string> = {
    '2d': '2D precision editorial: strong typographic hierarchy, stage-bound discipline, crisp motion curves, WCAG AA >= 4.5:1 text contrast.',
    '2d+3d': 'Hybrid 2D+3D cinema: cohesive camera depth, clean foreground typography over 3D focal hero, stage-bound discipline, WCAG AA >= 4.5:1.',
    '3d': 'Spatial 3D tactile cinema: unified lighting rig, physically grounded silhouettes, clean focal separation, WCAG AA >= 4.5:1.',
  };
  return `profile=${profile} | ${rules[profile]}`;
}

function summarizeAssetsBlock(doc: MotionDoc): string {
  const rigs = (doc.rigDefinitions ?? []).map((r) => r.id).sort();
  const components = (doc.componentDefinitions ?? []).map((c) => c.id).sort();
  const globals = (doc.globalLayers ?? []).map((g) => `${g.id}:${g.kind}`).sort();
  return JSON.stringify({ rigs, components, globals });
}

function summarizeBeatBlock(beat: BeatNode, isActive: boolean): string {
  const layers = beat.layers.map((l) => ({
    id: l.id,
    kind: l.kind,
    name: l.name,
    x: l.x,
    y: l.y,
    z: l.z,
    w: l.widthPct,
    s: l.scale,
    r: l.rotationDeg,
    inSec: l.inSec ?? l.delaySec ?? 0,
    outSec: l.outSec ?? beat.durationSec,
    text: l.text,
    metricValue: l.metricValue,
    widgetKind: l.widgetKind,
    colorTone: l.colorTone,
    customColor: l.customColor,
  }));
  return JSON.stringify({
    id: beat.id,
    active: isActive || undefined,
    role: beat.role,
    displayName: beat.displayName,
    durationSec: beat.durationSec,
    layout: beat.layout,
    camera: beat.camera?.preset,
    transitionOut: beat.transitionOut,
    backgroundOverride: beat.backgroundOverride?.enabled
      ? {
          stageMood: beat.backgroundOverride.stageMood,
          preset: beat.backgroundOverride.preset,
        }
      : undefined,
    layers,
  });
}

const STATIC_STABLE_PREFIX = [
  'M2M STUDIO SCENE CONTRACT (CACHE-LOCKED PREFIX):',
  '- Coordinates are stage percentage (0..100), center (50, 50). Full-bleed layers may extend past the frame by design; keep reading content legible.',
  '- Prefer deterministic layout macros (layoutRing, layoutFan, layoutBentoGrid) and measureBeatTelemetry over mental trigonometry.',
  '- Maintain WCAG AA contrast (>= 4.5:1) for all text/metric layers against their local surface or stage background.',
  '- Preserve persistent beat and layer IDs across edits; emit only minimal, schema-valid studio operations.',
].join('\n');

export class SceneInstructionDeltaTracker {
  private initialized = false;
  private readonly hashes = new Map<string, string>();
  private readonly stablePrefix = STATIC_STABLE_PREFIX;

  buildDelta(
    doc: MotionDoc,
    opts: SceneInstructionDeltaOptions = {}
  ): SceneInstructionDeltaResult {
    const dimensionProfile: DimensionProfile = opts.dimensionProfile ?? '2d+3d';
    const activeBeatId = opts.activeBeatId;

    const currentBlocks = new Map<string, string>();
    currentBlocks.set('m2m/format', summarizeFormatBlock(doc));
    currentBlocks.set('m2m/taste-skill', summarizeTasteSkillBlock(dimensionProfile));
    currentBlocks.set('m2m/assets', summarizeAssetsBlock(doc));

    const currentBeatKeys = new Set<string>();
    for (const beat of doc.beats) {
      const key = `m2m/beat:${beat.id}`;
      currentBeatKeys.add(key);
      // Hash beat content independently of activeBeatId selection so focusing doesn't spuriously dirty beats
      currentBlocks.set(key, summarizeBeatBlock(beat, false));
    }

    if (!this.initialized) {
      this.initialized = true;
      const changedKeys: string[] = [];
      const lines: string[] = ['[INITIAL SCENE STATE]'];

      for (const [key, payload] of currentBlocks.entries()) {
        this.hashes.set(key, fnv1aHash(payload));
        changedKeys.push(key);
        if (key === 'm2m/format') {
          lines.push(`+format ${payload}`);
        } else if (key === 'm2m/taste-skill') {
          lines.push(`+taste-skill ${payload}`);
        } else if (key === 'm2m/assets') {
          lines.push(`+assets ${payload}`);
        } else if (key.startsWith('m2m/beat:')) {
          const beatId = key.slice('m2m/beat:'.length);
          const beat = doc.beats.find((b) => b.id === beatId)!;
          lines.push(`+beat ${beatId} ${summarizeBeatBlock(beat, beatId === activeBeatId)}`);
        }
      }

      return {
        isInitial: true,
        stablePrefix: this.stablePrefix,
        turnDelta: lines.join('\n'),
        changedKeys,
      };
    }

    const changedKeys: string[] = [];
    const diffLines: string[] = [];

    // Check added or modified keys
    for (const [key, payload] of currentBlocks.entries()) {
      const nextHash = fnv1aHash(payload);
      const prevHash = this.hashes.get(key);

      if (prevHash === undefined) {
        this.hashes.set(key, nextHash);
        changedKeys.push(key);
        if (key.startsWith('m2m/beat:')) {
          const beatId = key.slice('m2m/beat:'.length);
          const beat = doc.beats.find((b) => b.id === beatId)!;
          diffLines.push(`+beat ${beatId} ${summarizeBeatBlock(beat, beatId === activeBeatId)}`);
        } else {
          diffLines.push(`+${key.slice(4)} ${payload}`);
        }
      } else if (prevHash !== nextHash) {
        this.hashes.set(key, nextHash);
        changedKeys.push(key);
        if (key === 'm2m/format') {
          diffLines.push(`~format ${payload}`);
        } else if (key === 'm2m/taste-skill') {
          diffLines.push(`~taste-skill ${payload}`);
        } else if (key === 'm2m/assets') {
          diffLines.push(`~assets ${payload}`);
        } else if (key.startsWith('m2m/beat:')) {
          const beatId = key.slice('m2m/beat:'.length);
          const beat = doc.beats.find((b) => b.id === beatId)!;
          diffLines.push(`~beat ${beatId} ${summarizeBeatBlock(beat, beatId === activeBeatId)}`);
        }
      }
    }

    // Check removed beats
    for (const prevKey of Array.from(this.hashes.keys())) {
      if (prevKey.startsWith('m2m/beat:') && !currentBeatKeys.has(prevKey)) {
        this.hashes.delete(prevKey);
        changedKeys.push(prevKey);
        const beatId = prevKey.slice('m2m/beat:'.length);
        diffLines.push(`-beat ${beatId}`);
      }
    }

    const turnDelta =
      diffLines.length > 0 ? ['[SCENE DELTA]', ...diffLines].join('\n') : '';

    return {
      isInitial: false,
      stablePrefix: this.stablePrefix,
      turnDelta,
      changedKeys,
    };
  }

  reset(): void {
    this.initialized = false;
    this.hashes.clear();
  }
}
