# Phases 8–10 Proposal — Rigged Characters & Objects, Prop Cinema, Reliable Builds

> **Status:** Phases 8–10 implementation records through v0.08.00 are historical and code-present; in-product owner acceptance of the rig, prop-cinema and autonomy scenarios is R0.6. The sections below preserve their original proposal scope and are not active implementation instructions. Shipped scope includes 2D/3D rigs and mascots, five hero-prop rigs, 3D transform channels, Camera 2.1 rack focus, component save/stamp/replace, media/rig preflight and the autonomy-loop core. Residual nested compositions/override slots map to R1; separately scoped procedural illustration kits beyond current rigs may map to R3; verified autonomy gaps map to R4; future approved 3D extensions map to R5; measured render/export gaps map to R6; project-level asset library/version history maps to R7. Phase assignment is not implementation approval or a new runtime claim. See [`REMAINING-WORK.md`](REMAINING-WORK.md) for current scope.

Historical owner direction (2026-12-02, after v0.07.97 shipped) required a
**dedicated Characters & Props experience**, a data-driven skeleton fitting both
2D and 3D, movable-object rigs as well as characters, and deliberate mascot
casting. That scope was implemented and recorded below: both 2D and 3D rigs are supported. The deliberate-casting rule remains active—do not add mascots unless the owner asks or the story is unmistakably character-led. The original instruction to build Phases 8–10 in sequence was fulfilled; it is not current authorization to reopen the phases. Current acceptance and residual scope are R0.6 and R1/R3–R7.

---

## 0. Prerequisite — Export/Build Reliability Fixes (from the v0.07.97 export diagnosis)

See `EXPORT FAILURE DIAGNOSIS - v0.07.97 Wisp Build Attempts.md`. Before any
mascot work can be accepted in-product, the agent build path must survive a
12-beat film against a 16K-token provider cap:

- **F1 Duration salvage:** a complete film that misses the requested total
  duration is deterministically rescaled (proportional, beat bounds respected,
  largest-remainder to 0.1s) and committed with receipt disclosure — never
  rejected wholesale.
- **F2 Truncation salvage:** complete beats recovered from a truncated stream
  are committed and the existing bounded auto-continue finishes the film,
  instead of discarding everything and restarting.
- **F3 Numeric near-miss normalization + human-readable rejections:** no raw
  Zod JSON ever reaches the owner; near-bound values are normalized in the
  dialect layer (already partially present — audited and regression-tested).

Gate: the Wisp replication prompt completes end-to-end through the real rail
path in tests (simulated provider), and trait-scores ≥70 via `launchTraits`.

## 1. Phase 8 — RIGGED CHARACTERS & OBJECTS (2D + 3D mascots)

### 1.1 Core idea

A **rig** is data, not code: a named skeleton of joints, parts attached to
joints, named poses, and animation clips. One rig definition drives **both** a
2D vector incarnation and a 3D procedural incarnation, so "mascot" authoring,
posing and agent control are identical across dimensions.

```ts
RigDefinition {
  id, name, kind: 'character' | 'object',
  joints: [{ id, parentId?, rest: {x,y,rotDeg}, limits?: {minDeg,maxDeg} }],
  parts:  [{ id, jointId, shape2d?: {primitive|pathData, fill}, shape3d?: {primitive3d, material} , offset }],
  poses:  [{ id, name, jointAngles: {jointId: deg}, partScales? }],
  clips:  [{ id, name, durationSec, tracks: {jointId: [{timeSec, deg, easing}]} }],
  proportions: { ...fittable scalars per rig family },
}
RigInstance (per layer) {
  rigId, dimension: '2d' | '3d',
  poseId?, clipId?, jointAngles (overrides), colors/materials, proportion overrides
}
```

### 1.2 Technology decision (from the codebase)

- **Native 3D = procedural Three.js.** The repo already ships a deterministic
  Three.js stage (`ThreeVolumetricStage`), an export-side twin rig in
  `videoExportEngine`, procedural materials (`materials3d.ts`), SDF/text
  geometry, and GLB loading (`dioramaAssemblies.ts`). Procedural rigs are
  *data the agent can author and pose deterministically* — identical frames in
  Stage and export, tiny footprint, no asset pipeline.
- **GLB = import-only.** Already supported for owner uploads. A GLB's skeleton
  (if any) has unpredictable bone names — agents cannot reliably pose what they
  cannot name. GLB rigs may be *fitted* later via named-node mapping, but the
  authoring system is procedural. Verdict recorded here per owner instruction
  ("the decision is not on me but in the code base").
- **2D = the existing vector layer system + the parent-rig motion evaluator.**
  `evaluateMotionLayer` already resolves parent transforms (`parentLayerId`,
  `parentFollow`); a 2D rig compiles to grouped layers whose parts are
  parented to joint-anchor layers. The hardcoded Phase 7 blob becomes **one
  rig definition among many** (`soft-blob` family), not the only mascot.

### 1.3 Rig families at launch

| Family | Kind | Joints (skeleton) | Proof purpose |
|---|---|---|---|
| `soft-character` | character | root, body, head, armL, armR, footL, footR (+ prop anchor) | The Wisp-class mascot, now data-defined in 2D **and** 3D |
| `desk-lamp` | object | base, armLower, elbow, armUpper, head (+ shade) | Owner's articulated-object case (titanium lamp class) |
| `robot-arm` | object | base, shoulder, elbow, wrist, gripper | Mechanical posing, product demos |
| `quadruped` | character | root, neck, head, leg×4 (upper/lower) | Proves non-humanoid skeletons |
| `custom` | either | agent/user-authored joints+parts | "Build new skeletons" requirement |

Poses/clips per family (wave, celebrate, point, hold, look-at, reach, idle
breathing/sway as clips). Idle life is clips + modifiers, deterministic and
seek-safe via the existing evaluator.

### 1.4 Dedicated Mascot & Props tab

- New left-rail tab **"Characters"** (desktop) + mobile tab, next to Add/AI
  Director.
- A **pose stage**: 2D rigs render through the real Stage renderer; 3D rigs
  render through `ThreeVolumetricStage` (turntable/orbit). What you pose is
  what ships — same evaluators as canvas and export, no preview-only fork.
- **Skeleton tree**: select a joint → rotation/position sliders; pick pose;
  pick clip; scrub clip time.
- **Fitting panel**: proportions (height, limb length, head size…), part
  colors/materials, dimension toggle 2D/3D where the rig defines both.
- **Library**: built-in families + project rigs; "Stamp on beat" inserts a
  rig instance layer; the same rig can be re-posed per beat without redrawing.

### 1.5 Agent surface

- StudioEdit ops: `setRig` (create/replace a rig instance on a beat:
  `{rig: {rigId|definition, dimension, pose, clip, jointAngles, proportions,
  colors}}`), `setRigPose` (pose/clip/joint overrides on an existing instance
  layer), `defineRig` (author a new `custom` rig definition into the project).
- OpenUI contract updated in `motionStageLibrary.ts` (single-string discipline
  respected); brain prompt documents rigs as *casting*: **a mascot/object hero
  is introduced only when the owner asks for one (explicitly, or a named
  character/object in the brief) or the story is unmistakably character-led** —
  never as a default garnish.
- **Trigger tightening:** `dealBriefMascot` no longer fires on
  `assistant|agent` alone; it requires an explicit mascot/character cue or a
  character-led subject. The Phase 7 `setMascot` op remains for legacy/2D
  compatibility but delegates to the `soft-character` rig.
- Receipts disclose dealt rigs/poses/clips exactly like dealt sound/motion.

### 1.6 Acceptance

- Tests: rig schema validation; pose/clip evaluation determinism (same time →
  same joint transforms, 2D + 3D part placement); stamp → re-pose replaces,
  never duplicates; agent ops round-trip; trigger tightening (no mascot dealt
  for "AI pocket assistant" copy alone); legacy Phase 7 films still parse and
  render (blob compounds untouched).
- Trait gate: Wisp-class build via rigs scores ≥70 (`launchTraits` extended
  to count rig layers); a lamp beat poses "look-at" via joint keyframes in
  both dimensions.
- Full gates: `npm test`, `check:motion-qa`, `check:tokens`, build. Owner
  in-product acceptance closes the phase.

## 2. Phase 9 — PROP CINEMA (Gamdom stretch, made honest)

Builds on Phase 8 rigs + the existing 3D stage:

1. **Unrigged hero props**: parametric glossy 3D primitives (rounded tiles,
   coins, cards, phone shell) with the studio material system (gloss/clearcoat
   via existing `MeshPhysicalMaterial` presets), staged as `model3d` layers.
2. **Transform-3D keyframes**: extend motion keyframe channels to 3D rotation/
   position for `model3d` layers (the evaluator gains `rot3dX/rot3dY/z3d`
   channels), evaluated identically by Stage and export rigs.
3. **Camera 2.1**: per-layer focus — rack focus between two layer anchors
   (focus distance keyframed; DOF already exists at beat level via
   focal/aperture; per-object blur stays approximated by depth pass — limits
   disclosed, no fake claims).
4. **Physics-lite**: deterministic stack-settle and topple clips (seeded,
   keyframe-baked at author time — no runtime physics engine, export parity
   preserved).
5. **Benchmark**: Gamdom-class scenes (tile fan, coin stack, phone hero)
   rebuilt as fixtures; trait rubric extended (prop beats, 3D motion,
   rack-focus beats). Honest target: perceived-fidelity parity on composition/
   choreography, not photoreal materials.

Acceptance: fixtures render identically in Stage/export (frame-hash tests on
the 3D pose evaluator level), trait gate, full test/QA/build gates, owner
acceptance.

## 3. Phase 10 — COMPOSITION & ASSET INTELLIGENCE + AUTONOMY HARDENING

(The roadmap's renumbered Phase 7 scope, plus the autonomy consumer work the
earlier phases keep deferring to it.)

1. **Nested compositions & reusable components**: a beat/group can be saved as
   a component and instanced across beats/projects with override slots.
2. **Asset library & versioning**: project-level rig/GLB/image/font registry
   with versions; non-destructive replacement propagates to instances.
3. **Media preflight**: font/media/rig validation on import and before export
   (missing asset = explicit repair path, never silent substitution).
4. **Co-Director autonomy loop**: plan → execute → observe (canonical frame
   snapshots) → revise, with transactional rollback; fulfillment tests per op
   (the resize-verification pattern generalized); truthful receipts. Multi-beat
   reliability targets the failure classes in the v0.07.97 diagnosis
   (chunked builds, salvage, self-correction) as first-class loop behaviour.
5. **User/agent capability parity audit**: every tab control (including the
   Phase 8 Characters tab and Phase 9 camera focus) is agent-writable via
   schema-derived ops, or explicitly owner-only (binary uploads, project
   management, export dialog choices).

Acceptance: parity audit tests, autonomy-loop fixtures (including a simulated
truncating provider completing a 12-beat film), full gates, owner acceptance.

## 4. Standing rules carried into all three phases

- Deterministic evaluators only; Stage/export parity is proven, never assumed.
- Receipts disclose everything dealt (rigs, poses, salvage, normalization).
- Mascots/hero objects are cast deliberately (explicit or unmistakably
  character-led), never dealt by default.
- Estimated word timing is always labelled estimated.
- Legacy documents (Phase 7 blob compounds, diorama assemblies, GLB uploads)
  keep parsing and rendering unchanged.
- Phase gates: full automated verification per phase; owner in-product
  acceptance closes each phase. Gamdom remains a benchmark, not a promise of
  photoreal 3D.

---

## Implementation Record — Phases 8–10 Built (v0.08.00)

- **Prerequisite build-salvage (v0.07.98, commit 64b37f7):** F1 duration
  rescale, F2 truncation salvage into bounded auto-continue, F3 humanized
  rejections. See `EXPORT FAILURE DIAGNOSIS - v0.07.97 Wisp Build Attempts.md`.
- **Phase 8 (v0.07.99, commit cfccfa0):** `src/ai/rigLibrary.ts` (9 built-in
  rigs incl. Phase 9 props), rig schemas + `rig_anchor/rig_joint/rig_part`
  layer kinds, `src/stage/three/rigStage3d.ts` shared by live Three stage and
  export rig, Characters & Props tab (desktop + mobile), agent ops
  `defineRig/setRig/setRigPose`, casting-rule trigger tightening.
  37 files / 306 tests at the phase gate.
- **Phase 9 (v0.08.00 train):** prop rigs (gloss-tile/coin/card, phone-hero,
  jelly-stack) after the initial catalog-assembly approach was reverted to
  respect the codebase's retired-assemblies authoring policy; motion channels
  `rot3dX/rot3dY/zDepth` with both Three stages evaluating layer motion;
  Camera 2.1 rack focus (`focusAnchorA/B`, `evaluateFocusDistance`, consumed
  by Stage + export DOF); `scorePropCinemaTraits` benchmark. 38 files / 312.
- **Phase 10 (v0.08.00):** components (`src/ai/components.ts`:
  define/stamp/replace with live links), media/rig `preflightDoc`, autonomy
  loop core (`src/ai/autonomyLoop.ts`), agent-contract wiring. 39 files / 317.
- **Version note:** the patch train hit 100, which the `vX.XX.XX` scheme
  cannot represent; the arc ships as milestone **v0.08.00**.

Current owner-gated items: Phase 4–10 acceptance maps to R0.1–R0.6; the Wisp replication prompt is R0.5. Production-platform proposals map to R7, and any remaining Gamdom/PROP CINEMA work maps to R5/R6. The v0.08.00 build path is historical implementation evidence; the current 3D boundary and disclosed limits remain in force. Gamdom is a benchmark, not a photorealism promise.
