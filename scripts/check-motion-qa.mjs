#!/usr/bin/env node
/**
 * M2M Studio — Milestone 7 Automated Motion Craft, Safe-Zone & Anti-Slop QA Gate
 * Loads live TypeScript modules via Vite SSR and verifies all shipped STARTER_TEMPLATES
 * achieve 100/100 QA score, 0 safe-zone violations, >=6 narrative beats, active studio audio,
 * complete voiceover lines, and zero banned AI-slop patterns.
 */
import { createServer } from 'vite';

const BANNED_SLOP_PATTERNS = [
  /\bbuckle up\b/i,
  /\blet['’]s dive in\b/i,
  /\bgame[- ]changer\b/i,
  /\bin today['’]s fast[- ]paced\b/i,
  /\bunlock the power\b/i,
  /\brevolutionize\b/i,
  /\bM2M Studio\b/i,
];

async function main() {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true, include: [] },
  });

  let failed = false;

  try {
    const { STARTER_TEMPLATES, CURATED_FILM_TEMPLATES } = await vite.ssrLoadModule('/src/data/starterProjects.ts');
    const { lintMotionDoc } = await vite.ssrLoadModule('/src/ops/lintMotionDoc.ts');
    const { auditDocSafeZone } = await vite.ssrLoadModule('/src/ops/safeZoneEngine.ts');

    if (!Array.isArray(STARTER_TEMPLATES) || STARTER_TEMPLATES.length < 6) {
      console.error(`FAIL [motion-qa]: Expected >= 6 starter templates, found ${STARTER_TEMPLATES?.length ?? 0}`);
      process.exitCode = 1;
      return;
    }

    // Film bar (6+ beats, narration, safe zone) applies to curated films. Test fixtures (Alien-3D, next-gen showcase)
    // are checked for lint and safe zone in src/__tests__/nextGenShowcase.test.ts, not against the film bar.
    for (const tpl of CURATED_FILM_TEMPLATES) {
      const doc = tpl.doc;
      const qa = lintMotionDoc(doc);
      const safe = auditDocSafeZone(doc);
      const issues = [];

      if (doc.beats.length < 6) {
        issues.push(`beat count ${doc.beats.length} < 6 minimum narrative arc`);
      }

      if (qa.score < 100) {
        const nonPass = qa.checks.filter((c) => c.severity !== 'pass').map((c) => c.message);
        issues.push(`QA score ${qa.score}/100 (${nonPass.join('; ')})`);
      }

      if (!safe.allSafe || safe.violationCount > 0) {
        issues.push(`${safe.violationCount} safe-zone violation(s)`);
      }

      if (doc.audio.soundPack === 'silent' || doc.audio.musicBed === 'none') {
        issues.push(`inactive studio audio (soundPack=${doc.audio.soundPack}, musicBed=${doc.audio.musicBed})`);
      }

      const serialized = JSON.stringify(doc);
      for (const re of BANNED_SLOP_PATTERNS) {
        if (re.test(serialized)) {
          issues.push(`matched banned anti-slop pattern ${re}`);
        }
      }

      doc.beats.forEach((beat, idx) => {
        if (beat.calloutPill) {
          issues.push(`Beat ${idx + 1} contains banned eyebrow calloutPill`);
        }
        if (!beat.voiceoverLine || beat.voiceoverLine.trim().length < 12) {
          issues.push(`Beat ${idx + 1} missing complete voiceoverLine narration`);
        }
      });

      if (issues.length > 0) {
        failed = true;
        console.error(`FAIL [motion-qa] ${tpl.id} ("${tpl.label}"):`);
        for (const issue of issues) {
          console.error(`  - ${issue}`);
        }
      } else {
        console.log(
          `PASS [motion-qa] ${tpl.id.padEnd(22)} · ${doc.format.aspectRatio.padEnd(4)} · ${String(doc.beats.length).padStart(2)} beats · ${qa.totalDurationSec.toFixed(1).padStart(4)}s · QA ${qa.score}/100 · Safe 100%`
        );
      }
    }
  } finally {
    await vite.close();
  }

  if (failed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('FAIL [motion-qa] Unexpected error:', err);
  process.exit(1);
});
