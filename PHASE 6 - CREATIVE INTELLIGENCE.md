# Phase 6 - Creative Intelligence & Design Quality

> **Status:** The deterministic core is implemented. Reference grounding and dedicated brief/re-deal UI are assigned to R4; live weak-model acceptance is R0.4. See [`REMAINING-WORK.md`](REMAINING-WORK.md). Automated/mock tests do not close the owner acceptance gate.

## Original Scope Agreement (historical numbering)

Owner-agreed 2026-12-02 (see `CREATIVITY RESEARCH - Model-Independent Design Intelligence.md`):
Phase 6 was inserted after Phase 5; the then-current Phases 6–10 were renumbered to 7–11. That historical numbering is superseded by unified R0–R7 ownership in `REMAINING-WORK.md`. Phase 6 owns
**model-independent creative quality**: good design, backgrounds, illustration, typography
and copy, faithful to brand, regardless of which provider/model the owner configures.
The engine teaches and constrains; the model art-directs inside a dealt system.

The original sequencing rule was written before this phase's implementation record.
The deterministic Phase 6 core has since been delivered; its remaining owner-gated work
is listed below. This does not imply Phase 5 or Phase 6 has received final owner
acceptance. Any additional Phase 6 expansion still requires an explicit scope decision
and the Phase Gate Rule: complete scope, automated tests/parity/fixture, full verification
suite + production build, then one final acceptance handoff. No incremental "test this
foundation" releases.

It does not absorb nested composition/cloud asset systems, audio intelligence, or the full
autonomy loop; those are assigned to Phases R1/R7, R4 and R4/R7 respectively in the unified
roadmap. Arbitrary/generated 3D mesh work, including the TRELLIS research, is assigned to
Phase R5 for safety and product evaluation. Phase 6 does not expand the current bounded 3D
runtime.

## What Already Exists (build on, don't rebuild)

- Layout Guard + design-richness audit (v0.07.86): collision facts, artwork-only repair,
  richness facts fed back to the model.
- Brand-origin distinction (v0.07.82, audit F15): unset vs authored brand.
- Banned-slop copy patterns in the starter-template QA gate (`scripts/check-motion-qa.mjs`).
- Curated background families/presets, typography archetypes, template composition grammar.
- Phase 4 vector engine (paths, booleans, masks, gradients, symbols) and Phase 5 motion
  vocabulary (delivered by the preceding phase).

## Engineering Checklist

- [x] **Creative Brief artifact** — `creativeBriefSchema` persisted per project (`src/types/motionDoc.ts`), drafted deterministically on plan approval (`draftCreativeBrief`), injected into every turn (`formatCreativeBrief`), carried in the handover packet and export/import; owner-editable via store action. Dedicated visual brief editor UI is assigned to R4. (v0.07.91) (per project): subject-kind/audience classification,
      visual thesis, locked token system (palette/type/spacing roles) honoring brand origin,
      ban list + positive rules. Drafted before beats are built; persisted with the project;
      owner-editable; every agent edit validated against it.
- [x] **Token enforcement at the executor boundary** — `enforceBriefTokens` maps off-brief paints to the nearest locked token at commit time; every mapping disclosed in the receipt. Authored brands preserved exactly. (v0.07.91): agent spends Brief tokens (color/type/
      spacing roles); off-brief values are mapped to the nearest token or rejected with a
      readable reason fed back to the model (same pattern as the dialect boundary).
- [x] **Design dealers (deterministic, seeded)** — composition shells, background families with variation rule, and Phase-5-vocabulary moment dealers in `src/ai/designDealers.ts`; same seed + brief = same deal (tested). Re-deal = new seed on the brief (store-level; the dedicated R4 re-deal control remains open). (v0.07.91): composition shells per beat role × aspect
      ratio × subject kind with protected text fields; palette dealers; background dealers
      over the preset families with per-beat variation rules; "moment" dealers dealing one
      crafted highlight per beat from the Phase 5 motion vocabulary. Same seed + brief =
      same deal; owner can re-deal.
- [x] **Illustration construction kits** — `dealIllustration` emits grouped, label-bound compound illustration in named styles (flat-spot, ink-sketch, halftone-line, isometric-mono) on the Phase 4 layer model. Persistent scenes/illustration library storage maps to R7; 2D kit authoring and reusable motion scenes map to R3. (v0.07.91) on the Phase 4 engine: named illustration style
      systems (e.g. flat-spot, halftone-line, isometric-mono, ink-sketch), semantic icon/path
      recipe library, and compound-illustration operations that emit grouped multi-part
      artwork with bound labels in one validated transaction (extending the Layout Guard's
      label/group rules). Motion-scenes library format for original reusable scenes.
- [x] **Background & typography richness** — background dealer over preset families with anti-repetition; type pairing dealt as roles in the brief and measured by Design Verification (type-hierarchy metric). (v0.07.91): scene-aware background selection with guaranteed
      text-zone clarity; typographic pairing and scale enforced as roles, not raw sizes;
      cross-beat variation without identity loss.
- [x] **Copy intelligence** — `src/ai/copyLint.ts` (banned slop mirroring the QA gate + vagueness checks) reported truthfully in receipts; ban list + positive rules carried in the brief. (v0.07.91): headline/voiceover writing rules (specificity, subject
      vocabulary, one idea per beat) and a copy-lint in the agent loop (banned slop phrases,
      vague claims), reported truthfully in receipts.
- [x] **Design Verification 2.0** — deterministic creative score (composition variety, token conformance, illustration, grouping, type hierarchy, background, copy) reported beside the technical lint in receipts; blind-judge harness (`src/ai/designJudge.ts`: builder≠judge, subject-recognition required, ≤2 fix rounds then ask owner) with mocked-transport tests. Live weak-model judging requires the owner's providers and remains the in-product acceptance step. (v0.07.91): scored creative QA (composition variety, brand/token
      conformance, illustration presence & grouping, type hierarchy, background richness,
      copy-lint) alongside — never replacing — the technical lint score; plus rendered-frame
      blind judging (canonical snapshots, rubric + anchor frames, builder ≠ judge, bounded
      fix rounds) before "completed" may be claimed. This closes audit F20.
- [ ] **Reference grounding (R4)** — partial: template/imported brand tokens are preserved exactly into the brief; extracting principles/tokens from an arbitrary owner-selected film look remains open: owner-selected template/film look → editable Creative Brief rules (principles, not copies).
- [x] **Creative Skills packaging** — `CREATIVE_SKILLS` catalog (clinic-calm, ceramics-handmade, agri-field, memorial-quiet, finance-clarity, music-expressive + general) selected by deterministic subject classification. (v0.07.91): the above encoded as named, selectable skill packs
      (rules + dealers + references + checks), catalog-style, so capability is addressable
      per project/kind rather than one monolithic prompt (agentskills pattern).
- [x] **Creative Intelligence Lab fixture** — `phase6-creative-lab` (dealt ceramics film, brief seeded, QA 100/100); `phase6Creative.test.ts` covers the six audit briefs' distinctness, determinism, token enforcement, scoring, copy-lint and blind-judge policy. Live ≥2-provider weak-model runs remain owner acceptance. (v0.07.91) + regression/browser coverage, incl. the
      weak-model acceptance set below.
- [x] Full release verification, incremented version and GitHub push. (v0.07.91; 31 files / 251 tests, 13/13 templates QA 100/100, production build.)

## Acceptance Criteria (the weak-model test)

Fixed diverse briefs (from the repo creativity audit): accessible community clinic,
hand-built ceramics, agricultural education, quiet memorial, financial explainer,
expressive music announcement — each built with at least two providers, one deliberately
weak/cheap. Pass bar, per film:

- Zero reading-area collisions (Layout Guard) and safe-zone clean.
- Every beat carries grouped illustration in a named style; no loose primitive soup.
- Palette/typography match the Creative Brief tokens; authored brand preserved exactly.
- No two unrelated briefs share the same layout shell + palette + background family.
- Blind-judge average ≥ 8/10 **and** human recognition of the intended subject
  (a score never substitutes for recognition, per F20).
- Truthful receipts: what was dealt, what the judges scored, what was fixed in fix rounds.

## Sequencing Notes

- Phase 5 motion vocabulary/evaluator is already implemented; its owner gate is R0.2.
- R4 owns the remaining Phase 6 brief/reference/weak-model work; R3 consumes the motion and illustration vocabulary.
- R5 owns TRELLIS and procedural-3D evaluation; R7 owns longer-term platform/autonomy and shared-asset infrastructure.
- The historical Phase 7/10 numbering in the original proposal is superseded by R0–R7 in `REMAINING-WORK.md`.

## Engineering Completion Record (v0.07.91)

Deterministic creative core implemented and verified per the checklist above. Remaining engineering work—reference grounding from arbitrary film looks and dedicated brief/re-deal UI—is assigned to R4. The live multi-provider weak-model run is the R0.4 owner gate (needs owner API providers; harness + mocked tests shipped). Phase Gate Rule: owner acceptance closes the phase.

## Post-Release Fix (v0.07.92) — Owner Export Diagnosis

Owner export `what-s-an-api-a-newbie-s-guide` (built 2026-12-02 on v0.07.91, meta-ai/muse-ember-1.0) proved the brief only engaged on the storyboard path: the free-form build had no brief, no dealers, no Creative QA (Design Verification measured the committed film at 52/100 — zero vector illustration, one repeated shell, no motion), and the owner's delete-and-recreate died on `output_truncated` with no recovery. Fixes shipped in v0.07.92:
- **Lazy brief**: every agent turn drafts + persists a Creative Brief first when none exists, so prompt/enforcement/Creative QA engage on all paths. Late-drafted briefs derive palette from the existing film (never recolor committed work); tech explainers classify to the new `explainer-diagram` skill pack.
- **Truncation recovery**: `output_truncated` retries once with a scoped first-part instruction; the receipt marks remaining beats in-progress and tells the owner to say "continue"; a second truncation fails with explicit beat-by-beat guidance. No partial work is ever applied.
- **Ledger backfill on open** (Phase 5.5): pre-ledger projects reconstruct beat progress from the committed op log on first reopen.

## Post-Release Fix (v0.07.93) — Silent Film, Creation Versioning, Full System By Default

Owner export `untitled-motion-film (5)` (still on v0.07.91 per its own header) had good narration lines and vector art but **no sound at all**: `voiceoverEnabled` stayed at the blank-canvas default, so auto-synthesis never fired, and the receipt never disclosed the silence. Fixes:
- **Sound-plan guarantee** (`src/ai/soundPlan.ts`): narration lines + voice off (not deliberately turned off this turn) → voice enabled at commit with disclosure; deliberate off respected; truly silent films disclosed in every committed receipt (`Sound: …` line).
- **Creation versioning**: project records carry `createdWith {appVersion, gitSha, buildIso}` stamped at creation; exports include it plus `projectCreatedAt`; imports preserve the original creator build (or record it as unknown for pre-versioning exports).
- **Full system by default**: dealt per-beat guidance (shell, illustration recipe, Phase-5 moment, sound plan) is injected into every build prompt when a brief exists; Design Verification 2.0 now also scores **motion** per beat.

## Post-Release Fix (v0.07.95) — Access Audit, Completeness, Sound Rotation

Owner audit questions verified against export `untitled-motion-film (6)` (v0.07.94): beat-level Props (transition/camera/stagger/backgroundOverride/hero/metric/beatVoice) are fully agent-writable via `patchBeat` (executor-proven by test) and background/style catalogs (12 moods × 33 presets × 6 type archetypes, custom gradient grounds, per-beat overrides) via `patchProject`/`patchBeat` — but the model could not SEE beat props in its snapshot and weak models chose habitual defaults (`swissHairlineGrid`, `minimalPluck`). The chunked-rebuild safety also stopped at 1 beat and waited for the owner. Fixes:
- **Chunked builds auto-continue** (bounded: ≤4 extra chunks, growth-gated, ~5-beat target, owner-stoppable); receipts annotate Creative QA as partial while building.
- **Snapshot shows beat props** (transitionOut, camera, stagger, bg override, layout, voiceover) for detailed beats; prompt contract lists beat props + custom-background recipe.
- **Music dealer**: newly-set preset beds are dealt from the subject-kind rotation (usage-history aware); owner picks and searched CC0 tracks are never overridden.
- **Background floor**: fresh builds left on the blank-canvas background get the brief's dealt world (mood + curated ground), disclosed.

## Post-Release Fix (v0.07.96) — Screenshot Diagnosis, Camera 2.0, Tab Access Audit

Owner screenshots of the export (6) film (studio canvas + final export frame) asked three things: what is wrong in the picture, does the agent have a real camera, and does the AI reach every setting in every tab.

**Screenshot diagnosis (verified in layer data + both renderers):** the `highlightSweep` entrance painted a pale accent band behind text in BOTH Stage and export; the beat's small label used a custom near-white `#FFF8EC` on the pale band over an ivory ground — three light layers stacked, so the label washed out and the body text carried a permanent "selected text" bar in the final frame. Fixes: the marker band is now a deep ink blend (accent mixed toward the theme's primary ink, 36% height) in Stage + export with matching geometry, and a deterministic render-time contrast guard (`ensureMinContrast`, min 3.1:1 vs the stage ground) now protects every custom text color in Stage, thumbnails and the export engine — a model-chosen color can no longer render illegibly on any surface.

**Camera audit:** the agent could set the old rig (preset/pitch/yaw/roll/zoom/dof) via `patchBeat`, but the rig was not a professional camera: pitch was visually clamped to ±8°, there was no focal length, focus distance or aperture, `dof` was stored but never rendered, and no within-beat move existed. **Camera 2.0** reaches the After Effects / Blender class model: `focalLengthMm` 16–200 (drives real CSS/canvas perspective and the 3D FOV), 11 within-beat moves (`pushIn/pullOut/panLeft/panRight/tiltUp/tiltDown/orbitLeft/orbitRight/handheld/dollyZoom`) with amount + easing, and rendered depth of field from `dof × aperture × focusDistance`. One deterministic evaluator (`src/stage/cameraEvaluator.ts`) feeds Stage, the showcase player and the export engine identically; legacy camera objects parse with defaults (35mm, static, f/8) so old films render unchanged. The motion floor now also deals one camera move per beat (by role) when a whole film is static, disclosed in the receipt. Found and fixed en route: the v0.07.83 dialect normalizer silently DELETED canonical `camera.move` values and invented a zoom — canonical moves now pass through, dialect strings ("slowPushIn") translate to real moves with `intensity → moveAmount`.

**Tab-by-tab access audit (each Inspector/palette surface vs the agent):**
- Properties (beat + layer fields): full coverage — `patchBeat`/`patchLayer` are schema-derived from the same types the Inspector edits.
- Look (typography archetype, stage mood/family/preset): `patchProject` covers all; custom-font upload is an owner asset action by design.
- Camera: preset/angles/zoom covered; `dof` previously had NO control in any UI (schema-only) — Inspector now exposes focal length, move, move amount, DOF, focus distance and aperture; the agent contract (`CameraShot`), the OpenUI compiler, `patchBeat` and the scene snapshot all carry the full rig.
- Format & Audio (aspect, fps, music bed/volume/search, voice casting/rate/pitch/volume, SFX toggles, per-layer cues): covered via `patchProject.format`, the AudioStudio contract and `patchLayer` sound cues.
- Component palette (7 layer kinds), layers drawer (reorder/group/duplicate/delete), Projects and Export dialogs: creation/reorder/grouping are agent-writable; binary uploads (logo/GLB), project management and export-time choices remain owner actions by design (exports auto-stamp the creating build).
