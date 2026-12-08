import { describe, expect, it } from 'vitest';
import {
  CONTACT_SHEET_THUMB_WIDTH,
  MIN_SHOT_CUT_SEC,
  buildContactSheetSampleTimes,
  buildReferenceCloneDecompositionPrompt,
  buildStoryboardFromReferenceAnalysis,
  segmentShotsFromLumaSamples,
  type ReferenceVideoAnalysis,
  type VideoFrameSample,
} from '../ai/referenceVideoCloner';
import {
  applyMotionDnaToBeat,
  extractMotionDnaFromBeat,
  extractMotionDnaFromDoc,
  generateOrthogonalBeatVariations,
} from '../ai/motionDna';
import {
  buildVerificationTelemetryReport,
  renderVerificationContactSheetDataUrl,
} from '../ops/verificationContactSheet';
import { createBlankProjectRecord, createStarterProjectRecord } from '../data/starterProjects';
import { stageLayerSchema } from '../types/motionDoc';

describe('Slice A3-1: Clone .mp4 Vision Decomposer, Verification Contact Sheet & Unified Motion DNA', () => {
  describe('referenceVideoCloner', () => {
    it('preserves fast 0.45s–1.2s cuts using adaptive luma + color-histogram + edge-flux deltas', () => {
      expect(MIN_SHOT_CUT_SEC).toBe(0.45);
      expect(CONTACT_SHEET_THUMB_WIDTH).toBe(480);

      // Rapid 4-cut reel: cuts at 0.0s, 0.9s, 1.5s, 2.7s (total 4.0s)
      const samples: VideoFrameSample[] = [
        { timeSec: 0.1, lumaGrid: [18, 20, 22, 19], colorHist: [90, 5, 3, 2, 90, 5, 3, 2, 90, 5, 3, 2], edgeFlux: 4 },
        { timeSec: 0.5, lumaGrid: [20, 21, 21, 20], colorHist: [88, 6, 4, 2, 88, 6, 4, 2, 88, 6, 4, 2], edgeFlux: 5 },
        // Cut 2 at 0.9s (fast 0.9s hook!)
        { timeSec: 0.9, lumaGrid: [215, 210, 220, 218], colorHist: [2, 3, 5, 90, 2, 3, 5, 90, 2, 3, 5, 90], edgeFlux: 28 },
        { timeSec: 1.2, lumaGrid: [212, 214, 218, 216], colorHist: [2, 4, 5, 89, 2, 4, 5, 89, 2, 4, 5, 89], edgeFlux: 27 },
        // Cut 3 at 1.5s (0.6s rapid cut — above 0.45s floor!)
        { timeSec: 1.5, lumaGrid: [40, 42, 38, 41], colorHist: [70, 20, 5, 5, 10, 10, 40, 40, 5, 5, 10, 80], edgeFlux: 12 },
        { timeSec: 2.1, lumaGrid: [42, 40, 39, 43], colorHist: [68, 22, 5, 5, 12, 10, 38, 40, 6, 5, 10, 79], edgeFlux: 11 },
        // Cut 4 at 2.7s (1.2s beat)
        { timeSec: 2.7, lumaGrid: [185, 190, 180, 188], colorHist: [5, 15, 40, 40, 5, 15, 40, 40, 5, 15, 40, 40], edgeFlux: 32 },
        { timeSec: 3.4, lumaGrid: [184, 189, 182, 187], colorHist: [5, 16, 39, 40, 5, 16, 39, 40, 5, 16, 39, 40], edgeFlux: 31 },
      ];

      const shots = segmentShotsFromLumaSamples(samples, 4.0);
      expect(shots.length).toBe(4);
      expect(shots[0].durationSec).toBeCloseTo(0.9, 1);
      expect(shots[1].durationSec).toBeCloseTo(0.6, 1);
      expect(shots[2].durationSec).toBeCloseTo(1.2, 1);
      expect(shots[3].durationSec).toBeCloseTo(1.3, 1);
      expect(shots[0].mood).toBe('dark');
      expect(shots[1].mood).toBe('light');

      // High-DPI contact sheet samples start/mid/end on fast action beats
      const tileTimes = buildContactSheetSampleTimes(shots, 4.0, 12);
      expect(tileTimes.length).toBe(12);
      const fastShot1Tiles = tileTimes.filter((t) => t.shotNumber === 1);
      expect(fastShot1Tiles.map((t) => t.positionLabel)).toEqual(['start', 'mid', 'end']);
    });

    it('replaces hardcoded nonsense fallback copy with honest editable placeholders and builds Vision Decomposition prompt', () => {
      const analysis: ReferenceVideoAnalysis = {
        fileName: 'launch-reel.mp4',
        durationSec: 6.2,
        width: 1080,
        height: 1920,
        inferredAspect: '9:16',
        isDarkMood: true,
        contactSheetDataUrl: 'data:image/jpeg;base64,fake',
        contactSheetThumbWidth: CONTACT_SHEET_THUMB_WIDTH,
        detectedShots: [
          { shotNumber: 1, startSec: 0, endSec: 1.1, durationSec: 1.1, avgLuma: 32, mood: 'dark' },
          { shotNumber: 2, startSec: 1.1, endSec: 3.4, durationSec: 2.3, avgLuma: 210, mood: 'light' },
          { shotNumber: 3, startSec: 3.4, endSec: 6.2, durationSec: 2.8, avgLuma: 48, mood: 'dark' },
        ],
      };

      const storyboard = buildStoryboardFromReferenceAnalysis(analysis);
      expect(storyboard).toContain('Shot 1 — Opening Hook');
      expect(storyboard).toContain('Shot 2 — Feature Beat');
      expect(storyboard).toContain('Shot 3 — Closing Beat');
      expect(storyboard).toContain('Vision AI');
      expect(storyboard).not.toContain('Hook locked at');
      expect(storyboard).not.toContain('builds *momentum*');
      expect(storyboard).not.toContain('Apply this *');

      const prompt = buildReferenceCloneDecompositionPrompt(analysis, { visionEnabled: true });
      expect(prompt).toContain('backgroundOverride');
      expect(prompt).toContain('480px');
      expect(prompt).toContain('isReplaceableSlot: true');
      expect(prompt).toContain('widthPct');
      expect(prompt).toContain('rack-blur');
      expect(prompt).toContain('Taste Skill');
      expect(prompt).toContain('Shot 1: 0s–1.1s (1.1s · DARK mood');
      expect(prompt).toContain('Shot 2: 1.1s–3.4s (2.3s · LIGHT mood');
    });
  });

  describe('verificationContactSheet', () => {
    it('builds a telemetry & lint diff report across all beats and renders a labeled contact sheet data URL', () => {
      const doc = createStarterProjectRecord('editorial-pacing-9x16').doc;
      // Inject a replaceable media slot and a low-contrast layer to confirm detection
      doc.beats[0].layers.push(
        stageLayerSchema.parse({
          id: 'slot-hero-media',
          kind: 'media',
          name: 'Product Demo Slot',
          isReplaceableSlot: true,
          x: 50,
          y: 68,
          widthPct: 76,
        })
      );

      const report = buildVerificationTelemetryReport(doc);
      expect(report.qaScore).toBeGreaterThanOrEqual(0);
      expect(report.qaScore).toBeLessThanOrEqual(100);
      expect(report.beatSummaries).toHaveLength(doc.beats.length);
      expect(report.summaryMarkdown).toContain('Verification Telemetry & Lint Diff Prompt');
      expect(report.summaryMarkdown).toContain(`Beat 1 (\`${doc.beats[0].id}\``);
      expect(report.summaryMarkdown).toContain('Self-Correction Instruction');

      const dataUrl = renderVerificationContactSheetDataUrl(doc);
      expect(dataUrl).toMatch(/^data:image\/(png;base64,|svg\+xml;charset=utf-8,)/);
      if (dataUrl.startsWith('data:image/svg+xml')) {
        const decoded = decodeURIComponent(dataUrl.replace('data:image/svg+xml;charset=utf-8,', ''));
        expect(decoded).toContain('Verification Contact Sheet');
        expect(decoded).toContain('Beat 1');
        expect(decoded).toContain('[Media Slot] Product Demo Slot');
        expect(decoded).toMatch(/PASS|WARN|ERR/);
      }
    });
  });

  describe('motionDna & 4 orthogonal variations', () => {
    it('extracts MotionDna from beat & doc and applies it non-destructively without mutating copy, media, or coordinates', () => {
      const doc = createBlankProjectRecord().doc;
      const beat = doc.beats[0];
      beat.staggerMode = 'staggerCascade';
      beat.staggerStepSec = 0.12;
      beat.layers = [
        stageLayerSchema.parse({
          id: 'l-title',
          kind: 'text',
          name: 'Hero Headline',
          text: 'Ship faster with *Motion DNA*.',
          x: 48,
          y: 32,
          widthPct: 78,
          scale: 1.1,
          easing: 'overshootSnap',
          entrance: 'popSpring',
          entranceDurationSec: 0.4,
          delaySec: 0,
        }),
        stageLayerSchema.parse({
          id: 'l-slot',
          kind: 'media',
          name: 'App Capture',
          isReplaceableSlot: true,
          mediaUrl: 'https://example.com/demo.png',
          x: 52,
          y: 66,
          widthPct: 80,
          scale: 0.95,
          easing: 'overshootSnap',
          entrance: 'slideUp',
          entranceDurationSec: 0.4,
          delaySec: 0.12,
        }),
      ];

      const beatDna = extractMotionDnaFromBeat(beat);
      expect(beatDna.easingFamily).toBe('overshootSnap');
      expect(beatDna.staggerCadenceMs).toBe(120);
      expect(beatDna.overshootRatio).toBeGreaterThan(0.1);
      expect(beatDna.velocityPeak).toBeGreaterThan(1.1);
      expect(beatDna.spatialAxes.length).toBeGreaterThan(0);

      const docDna = extractMotionDnaFromDoc(doc);
      expect(docDna.easingFamily).toBe('overshootSnap');

      const targetDna = {
        easingFamily: 'easeInOut',
        staggerCadenceMs: 220,
        overshootRatio: 0.02,
        velocityPeak: 0.65,
        spatialAxes: ['y', 'z'],
      };
      const applied = applyMotionDnaToBeat(beat, targetDna);

      // Non-destructive: original beat untouched
      expect(beat.layers[0].easing).toBe('overshootSnap');
      expect(applied.layers[0].easing).toBe('easeInOut');
      expect(applied.staggerStepSec).toBe(0.22);
      expect(applied.layers[1].delaySec).toBeCloseTo(0.22, 2);

      // Copy, media, and coordinates preserved identically
      expect(applied.layers[0].text).toBe('Ship faster with *Motion DNA*.');
      expect(applied.layers[0].x).toBe(48);
      expect(applied.layers[0].y).toBe(32);
      expect(applied.layers[0].widthPct).toBe(78);
      expect(applied.layers[0].scale).toBe(1.1);
      expect(applied.layers[1].mediaUrl).toBe('https://example.com/demo.png');
      expect(applied.layers[1].isReplaceableSlot).toBe(true);
      expect(applied.layers[1].x).toBe(52);
      expect(applied.layers[1].y).toBe(66);
    });

    it('generates 4 distinct orthogonal beat variations preserving copy and layout', () => {
      const beat = createStarterProjectRecord('editorial-pacing-9x16').doc.beats[0];
      const variations = generateOrthogonalBeatVariations(beat);

      expect(variations.map((v) => v.id)).toEqual([
        'snappy-tactile',
        'editorial-glide',
        'dramatic-reveal',
        'minimal-still',
      ]);
      expect(variations.map((v) => v.label)).toEqual([
        'Snappy Tactile',
        'Editorial Glide',
        'Dramatic Reveal',
        'Minimal Still',
      ]);

      // Distinct motion signatures across all 4 takes
      const entrances = new Set(variations.map((v) => v.beat.childEntrance));
      expect(entrances.size).toBe(4);

      const easings = new Set(
        variations.map((v) => v.beat.layers.find((l) => l.layerRole !== 'background')?.easing)
      );
      expect(easings.size).toBe(4);

      // Copy and coordinates preserved across every variation
      const origContentLayers = beat.layers.filter((l) => l.layerRole !== 'background');
      for (const variation of variations) {
        const varContentLayers = variation.beat.layers.filter((l) => l.layerRole !== 'background');
        expect(varContentLayers).toHaveLength(origContentLayers.length);
        varContentLayers.forEach((layer, idx) => {
          expect(layer.text).toBe(origContentLayers[idx].text);
          expect(layer.x).toBe(origContentLayers[idx].x);
          expect(layer.y).toBe(origContentLayers[idx].y);
          expect(layer.widthPct).toBe(origContentLayers[idx].widthPct);
        });
      }
    });
  });
});
