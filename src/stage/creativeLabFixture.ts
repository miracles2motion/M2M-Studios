import { applyModelBrief, draftCreativeBrief } from '../ai/creativeBrief';
import { dealIllustration, dealMoment } from '../ai/designDealers';
import { motionDocSchema, type CreativeBrief, type MotionDoc } from '../types/motionDoc';

/**
 * Phase 6 Creative Intelligence Lab: a hand-built ceramics film whose design
 * was DEALT, not improvised — brief drafted by classification, illustration
 * compounded by the dealer in the brief's named style, one dealt moment per
 * beat from the Phase 5 motion vocabulary. Deterministic: rebuilding this
 * fixture from the same brief yields the identical document.
 */

const BEATS: { id: string; role: MotionDoc['beats'][number]['role']; name: string; title: string; caption: string; label: string; voice: string }[] = [
  { id: 'x-beat-1', role: 'hook', name: 'Clay Hook', title: 'Hands, Clay, Fire', caption: 'SMALL-BATCH CERAMICS · MADE SLOWLY', label: 'the wheel', voice: 'Every bowl begins as a lump of river clay, centered by hand on a humming wheel.' },
  { id: 'x-beat-2', role: 'premise', name: 'The Promise', title: 'No Two Alike', caption: 'FINGERPRINTS STAY IN THE GLAZE', label: 'fingerprints', voice: 'No two pieces leave the studio alike. The maker\'s fingerprints stay in the glaze.' },
  { id: 'x-beat-3', role: 'mechanism', name: 'The Making', title: 'Wedged, Thrown, Trimmed', caption: 'THREE DAYS FROM LUMP TO FORM', label: 'the process', voice: 'Clay is wedged to remove air, thrown into form, then trimmed when leather-hard.' },
  { id: 'x-beat-4', role: 'rule', name: 'The Firing Rule', title: 'Fire Decides', caption: '1,260 DEGREES · THE KILN HAS THE LAST WORD', label: 'the kiln', voice: 'At twelve hundred and sixty degrees, the kiln decides what the glaze becomes.' },
  { id: 'x-beat-5', role: 'consequence', name: 'The Table', title: 'Made To Be Used', caption: 'DISHWASHER BRAVE · TABLE READY', label: 'the table', voice: 'These are not shelf ornaments. They are made to be used, washed, and used again.' },
  { id: 'x-beat-6', role: 'cta', name: 'Visit', title: 'Visit The Studio', caption: 'SATURDAY OPEN STUDIO · RIVER ROAD', label: 'the studio', voice: 'Visit the studio on River Road any Saturday. Watch a bowl being born.' },
];

export function createCreativeLabFixture(): { doc: MotionDoc; brief: CreativeBrief } {
  const skeleton = motionDocSchema.parse({
    title: 'Hand-Built Ceramics — Studio Film',
    format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30 },
    renderMode: '2dMinimal',
    beats: BEATS.map((beat) => ({ id: beat.id, role: beat.role, displayName: beat.name, durationSec: 5, voiceoverLine: beat.voice, layers: [] })),
  });
  // The fixture states its brief the way the model does (setBrief), instead of relying on keyword routing.
  const brief = applyModelBrief(draftCreativeBrief(skeleton), skeleton, { subject: 'Hand-built ceramics studio film: pottery, kiln, glaze', skillPack: 'ceramics-handmade', visualPlan: 'Warm studio light, tactile clay, one idea per beat.' }, []);
  const doc = motionDocSchema.parse({
    ...skeleton,
    brandKit: { ...skeleton.brandKit, origin: 'agent', accent: brief.palette.accent, secondary: brief.palette.secondary },
    background: { ...skeleton.background, stageMood: 'warmPaper' },
    beats: BEATS.map((beat, index) => {
      const illustration = dealIllustration(brief, beat.id, beat.label, index) as Record<string, unknown>[];
      const moment = dealMoment(brief, beat.role, index);
      const main = illustration.find((layer) => layer.id === `${beat.id}-art-main`) as Record<string, unknown> | undefined;
      if (main) {
        if (moment.kind === 'morph') main.motionKeyframes = [{ id: `${beat.id}-m1`, timeSec: 0.4, channel: 'morphProgress', value: 0, easing: 'easeInOut' }, { id: `${beat.id}-m2`, timeSec: 3.6, channel: 'morphProgress', value: 1, easing: 'easeInOut' }];
        else if (moment.modifier) main.motionModifiers = [{ id: `${beat.id}-mod`, kind: moment.modifier === 'pulse' ? 'pulse' : 'oscillate', channel: moment.channel ?? 'scale', amplitude: 0.16, frequencyHz: 0.35, phaseDeg: 0, seed: brief.seed + index }];
        else if (moment.channel) main.motionKeyframes = [{ id: `${beat.id}-m1`, timeSec: 0.4, channel: moment.channel, value: moment.channel === 'vectorTrimEnd' ? 0 : 0.7, easing: moment.easing ?? 'easeOut' }, { id: `${beat.id}-m2`, timeSec: 3.4, channel: moment.channel, value: 1, easing: moment.easing ?? 'easeOut' }];
      }
      return {
        id: beat.id, role: beat.role, displayName: beat.name, durationSec: 5, voiceoverLine: beat.voice,
        layers: [
          { id: `${beat.id}-title`, kind: 'text', name: beat.title, text: beat.title, x: 50, y: 15, z: 20, widthPct: 76, fontSizeMu: 4.8, fontWeight: 700, colorTone: 'primary', align: 'center', entrance: 'none' },
          ...illustration,
          { id: `${beat.id}-caption`, kind: 'text', name: beat.caption, text: beat.caption, x: 50, y: 84, z: 20, widthPct: 78, fontSizeMu: 2.3, fontWeight: 500, colorTone: 'secondary', align: 'center', entrance: 'none' },
        ],
      };
    }),
  });
  return { doc, brief };
}
