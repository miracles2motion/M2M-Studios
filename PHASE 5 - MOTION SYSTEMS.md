# Phase 5 - Motion Systems

## Scope and Delivery Rule

Owner authorized the lamp-project audit and full Phase 5 implementation in the same engineering pass. Preserve the supplied final lamp artwork and raw private export. Record actionable findings separately, push that review checkpoint, then implement and verify the complete motion scope before one final acceptance handoff.

The Phase 5 scope is a property-keyframe timeline, editable easing/graph controls, path-following motion, parent/child rigs, constraints, compatible path-morph correspondence, animated repeaters/trim/effects, deterministic procedural modifiers, and agent/user editing parity. It does not include Phase 7 nested composition/cloud asset systems or arbitrary 3D mesh generation.

## Engineering Checklist

- [x] Lamp-project review and redacted evidence recorded; final design left unchanged. (`TITANIUM LAMP - Project Review.md`; raw export never committed.)
- [x] Validated, persisted keyframe/rig/path/morph/modifier model. (`motionKeyframeSchema` et al. in `src/types/motionDoc.ts`; self-parent, missing-reference and cycle rejection in schema refinements.)
- [x] One deterministic frame evaluator shared by Stage, thumbnails, showcase, snapshots and export. (`src/stage/motionEvaluator.ts`, consumed by StageViewport, LiveStageShowcasePlayer, MiniStageThumbnail, videoExportEngine.)
- [x] Timeline and graph editing with seek, frame snapping, undo/cancellation and property controls. (`src/inspector/MotionSystemsSection.tsx`: keyframe lanes, drag-retime at frame snap, click-to-seek, per-key time/value/easing editor with live easing-curve graph; all edits via undoable store actions.)
- [x] Parent binding, constraints and cycle/missing-reference rejection. (Evaluator rig resolution + constraints clamp; schema rejects cycles/missing/self references.)
- [x] Curve-preserving topology normalization and explicit morph correspondence controls. (`flattenPathPoints`/`resamplePathPoints`/`morphPathData` arc-length resampling; morph target/progress/sample-points controls; `morphProgress` keyframe channel.)
- [x] Animated repeaters, trims, paint/effect parameters and seeded procedural modifiers. (Keyframe channels include trim/repeater/stroke width; seeded oscillate/pulse/spin/drift/bounce modifiers.)
- [x] Explicit agent motion operations, identity/lock/property preservation and no-op/rejection receipts. (`setMotionKeyframes/setMotionParent/setPathMotion/setMotionModifiers/setPathMorph` in `src/ai/studioEdits.ts`, validated via stageLayerSchema; contract in StudioEdit description.)
- [x] Dedicated Motion Systems Lab fixture and regression coverage. (`phase5-motion-systems-lab` template, QA 100/100; `src/__tests__/phase5MotionSystems.test.ts` — determinism, all five lamp scenarios, agent parity, schema rejection.)
- [x] Full release verification, incremented version and GitHub push. (v0.07.89; 29 files / 231 tests, motion-QA 11/11 templates, production build.)

No checklist item is complete until implemented and verified. Raw lamp conversation, provider bodies and inline assets are not committed.

## Engineering Completion Record (v0.07.89)

Implemented and verified per the checklist above. Owner acceptance (trying the Motion Systems Lab + lamp scenarios in the product) remains the closing gate per the Phase Gate Rule; Phase 5.5 proceeds as the owner directed, in parallel with that acceptance.

## Post-Release Fix (v0.07.94) — The Agent Was Not Using Motion

Owner export audit: the agent's contract did contain the five motion ops, but a one-shot build left every layer on schema defaults (uniform `wordBlurRise`, `blurCrossfade`, zero keyframes) — motion was structurally out-of-band for single-response builds, defaults masqueraded as choices, and nothing applied a floor. Fix: `src/ai/motionFloor.ts` deals AND applies the brief's moment (keyframes/modifiers via the Phase 5 evaluator vocabulary), entrance variety with `delaySec` stagger, and transition variety at commit time whenever the model left a beat motionless — model-authored motion is never overwritten and every application is disclosed in the receipt. The prompt contract also gained a worked motion example. Verified through `evaluateMotionLayer` (dealt art actually moves) in `phase5MotionFloor.test.ts`.
