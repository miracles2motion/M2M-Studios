# Phase 7 Proposal — LAUNCH FILM (Reference Gap Analysis)

> **Status:** The Wisp implementation was recorded in v0.07.97 and regression-tested; owner acceptance by running the Wisp replication prompt is R0.5. The import fixture is not a substitute for end-to-end product acceptance. The proposal's core prop rigs, 3D transform channels and Camera 2.1 rack focus were later implemented under Phases 8–9; their owner gate is R0.6. Only separately approved prop/settle extensions map to R5, and only measured render/export gaps map to R6. These assignments do not change current runtime support. See [`REMAINING-WORK.md`](REMAINING-WORK.md).
>
> The technique-gap table and imperative build-order sections below preserve the **pre-v0.07.97 proposal snapshot**. They are historical context, not a present-day claim that the listed features are missing or an active Phase 7 task list; the Implementation Record below and the unified roadmap supersede them.

Owner direction (2026-12-02): two reference films uploaded. The **working target**
is the second — the "Wisp" product-launch film. The Gamdom "35 Days" promo is
retained as a stretch benchmark (Phase 8 sketch at the end). This document records
the frame-level evidence, the honest verdict against M2M Studio today, and the
phase required to beat the target class.

## Primary Reference — "Wisp" Launch Film (32s, 1280×720, 16:9)

A SaaS product-launch film for an AI-assistant app. Analyzed from the owner's
upload (byte-identical to the Drive original): 1 fps frame strip + full-res key
frames. Audio present, music/VO-forward (mean −17.0 dB; semantics not judged).

Scene log:

1. Peach/lavender gradient world; calendar notification cards drift with parallax; narration type builds word by word: "Your week is full,"
2. "Gran's birthday's *3 days* away." (keyword highlighted violet)
3. Violet iris wipe → "Meet Wisp," — mascot Pom peeks in on full-bleed violet
4. Persona quick-cuts: navy "Call yours **Captain**" (sailor hat), warm yellow "Call yours **Chef**" (chef hat); kinetic type still mid-flight between cuts
5. "Pom lives in your messages" — flat phone mock with chat UI
6. "…and books the" — restaurant booking card (Osteria Nina) as UI compound
7. "Mention once that Gran loves tulips," — voice-note waveform pill animates with the spoken caption; tulip glyph
8. "Pom asks first." / "Never spends a cent without your *yes*." — phone lock screen (Thursday 8:02, Pom notification) + floating approval card ("Allow Pom to order tulips for Gran? $38.00 — Allow / Deny")
9. "Order placed." — violet scene, mascot confetti celebration
10. "And the next call you get is from Gran" — mascot holding tulips + incoming-call screen
11. End card: Wisp logotype, "Get Wisp on the App Store and Google Play," store badges, mascot waving

Craft signatures: word-timed kinetic type (words blur/rise in locked to narration,
one keyword highlighted); full-bleed color worlds; a soft **clay-shaded mascot**
with pose/prop swaps (hats, bouquet) and idle life; flat device mocks carrying
live UI states; soft shadows under everything; confetti particles; clean
grotesque type system.

## Technique Inventory at Proposal Snapshot (pre-v0.07.97)

| Reference technique | M2M current state | Verdict |
|---|---|---|
| Gradient color worlds, per-scene color cuts | Background catalog + custom grounds + per-beat overrides | **Parity** |
| Floating UI cards, gentle parallax drift | Layers + drift modifiers + Camera 2.0 | **Parity** |
| Kinetic narration type | Word entrances exist, but not locked to measured narration timing; keyword highlight via rich spans | Partial — sync gap |
| Soft clay mascot, poses/props, idle life | No character system; a flat mascot can be hand-built per beat from grouped vectors | **Gap — the film's soul** |
| Flat phone with live UI (lock screen, notifications, approval card, call screen) | Widgets + hand-composed vectors; no device frame / UI-slot kit | Partial — kit gap |
| Voice-note waveform pill | Buildable from bars; no dealt widget | Partial |
| Confetti celebration | No particle system | **Gap** |
| Soft-shadow design language | Layer styling exists; no dealt soft-shadow token set for this language | Partial |
| End card with logotype + store badges | Text/logo composition | Parity |
| Pacing (11 scenes / 32s), VO-led edit | Beats, transitions, voice pipeline, sound dealers | Parity |

## Verdict

**Yes — this class was a valid target.** At the time of this pre-v0.07.97 proposal,
M2M could only approximate ~75–85% of it: the agent would hand-build every beat,
the mascot would sit still and change costume by redrawing, the type would not sit
on the voice, and the celebration would have no confetti. Phase 7 then implemented
the proposed mascot, word-timing, device/UI and particle systems, as recorded below;
this historical verdict is not the current feature inventory.

## Original Phase 7 — LAUNCH FILM proposal scope (implementation recorded below)

1. **Mascot rig (character dealer).** Parameterized character compound on the
   existing vector/group machinery: body, face (eye/blink states), arms, feet;
   named poses and expressions; prop slots (hats, held items); idle life via
   modifiers (breathe, blink, bob) and squash-stretch keyframe helpers; a
   soft-gradient paint recipe + contact shadow so flat reads as soft. The brief
   deals mascot identity (shape language, palette, props) per film; poses are
   agent ops, never redraws.
2. **Word-timed type.** Narration timing captured at synthesis (provider word
   timestamps when offered; otherwise syllable-weighted estimates inside the
   *measured* beat duration — receipts/labels must say estimated, never claim
   measured). A `wordSync` entrance family in the single motion evaluator drives
   word reveals + keyword highlight in Stage and export identically.
3. **Device & UI dealer.** Phone/tablet frame compounds with named UI slots —
   status bar, lock screen, notification stack, chat thread, approval card,
   booking card, call screen, voice-note waveform — as dealt vector/widget
   compounds with soft-shadow design tokens. The brief deals the UI story;
   agents fill slots, not pixels.
4. **Particles.** Deterministic seeded confetti/sparkle bursts in the motion
   evaluator (spawn at a layer anchor; gravity, drag, flutter, rotation),
   Stage/export parity; dealt on celebration/CTA beats by the floor.
5. **Benchmark & QA.** This film becomes the Creative Lab north-star: trait
   rubric via `referenceVideoCloner` extension (world count, type builds,
   mascot presence/life, device scenes, particles, end card). "Beat the
   reference" = scored gate each release, mechanics + traits, never QA-100
   theater.

Acceptance: the Wisp script rebuilt end-to-end in M2M and trait-scored against
the reference; Stage/export parity; legacy films unaffected; full test +
motion-QA gates green; receipts disclose dealt mascot/props/particles like dealt
sound and motion today. Owner in-product acceptance closes the phase.

Risks: word-timing honesty (label estimates); mascot taste — the dealer must
art-direct one character per film, not stamp a house blob; softness is paint +
shadow discipline, enforced by the design scorer.

## Historical Stretch Benchmark — Gamdom "35 Days" (proposal-era PROP CINEMA scope)

Glossy 3D advent tiles, a spinning photoreal phone, per-object depth of field,
mega-type occluded by props and jelly-stack physics were the original stretch
target. The Phase 8–9 implementation later delivered five glossy hero-prop rigs,
3D transform keyframes and Camera 2.1 rack focus. The product still does not
claim photoreal fidelity, true per-object depth of field or a general physics
solver; the existing `jelly-stack` has authored settle/wobble clips. Further
typed props or generated settles are R5 only if separately approved, and any
measured rendering gap maps to R6. The historical scene-by-scene breakdown
(14 scenes: sky title, phone fly-in, navy tile fan, jelly stack with stickers,
carousel, hero speed-line push, coin end card) remains a benchmark, not a shipped
feature list or current implementation task.

## Evidence Limits

Frame strips + key frames from the owner's files; motion between frames and
audio content assessed conservatively. The mascot's production method (clay 3D
vs. soft illustration) cannot be proven from frames — Phase 7 targets its
*perceived* qualities (soft paint, life, poses), which is what an audience sees.

## Implementation Record (v0.07.97) — Phase 7 Built

Shipped against the Wisp benchmark above:

- **Mascot rig** (`src/ai/compounds.ts`): `setMascot` stamps a soft-gradient character
  compound (body/belly/arms/feet/eyes-with-blink-keyframes/blush/mouth) with poses
  (idle|wave|celebrate|hold|point), expressions (happy|wow|calm) and props
  (sailorHat|chefHat|bouquet|giftBox); idle life = breathe + bob modifiers; re-stamping
  replaces the `mascot` group. Briefs deal a mascot identity (name/colors) for
  character-led subjects (`dealBriefMascot`), disclosed in the brief prompt.
- **Word-timed type** (`src/ai/wordTiming.ts`, `src/ai/launchFloor.ts`): syllable-weighted
  estimated word timings stamped at commit on narration-carrying text
  (`wordTimingsSec`, `wordTimingSource: 'estimated'` — never claimed measured), driving
  the existing wordStagger reveal identically in Stage and export.
- **Device & UI dealer** (`buildDeviceSceneLayers`): `setDeviceScene` with scenes
  approval|lockScreen|chat|call|booking|waveform — phone frame, live UI slots,
  Allow/Deny actions, pulsing waveform bars — as steerable grouped layers.
- **Particles** (`src/stage/particleEvaluator.ts`): deterministic seeded confetti/sparkle
  bursts (`particleBurst` on any layer), one evaluator for Stage + export; the launch
  floor deals one CTA celebration when a film has none.
- **Benchmark** (`src/ai/launchTraits.ts`): trait scoring (mascot coverage, word-sync
  coverage, device scenes, particles, world variety, end card, scene count).
  `phase7LaunchFilm.test.ts` proves a Wisp-class build scores >= 70 vs <= 25 plain.

Verification: 35 test files / 286 tests green, motion QA 13/13, production build OK.
Owner acceptance (replication prompt issued with this release) closes the phase.
Gamdom/PROP CINEMA was the Phase 8 stretch in this historical proposal; its remaining roadmap scope is R5/R6.
