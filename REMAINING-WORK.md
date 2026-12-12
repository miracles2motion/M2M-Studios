# Remaining Work — v0.10.24 Baseline

> **Baseline:** app `0.10.24` (was `0.8.47`). Guide pack (`public/docs`, TXT/HTML mirrors + recipes) regenerated current — **guide pack version current**.
>
> **State:** Milestones A/B/C shipped, plus acceptance-fix releases v0.10.17–v0.10.24. What remains is owner acceptance (R0), a bounded DO backlog (R1–R7), and owner-only decisions. Nothing below reopens shipped code as "not started".
>
> **Test reality:** ~156 test files, 1371 tests at last full run. Last full run v0.10.22 tree: 1369 passed / 2 failed (guide needles), fixed v0.10.23. (No full-suite run is claimed at v0.10.24.)
>
> **Owner direction:** phase assignment records ownership and priority only — not implementation approval. R0 replays and OWNER-ONLY items need a human; the agent does not start DO-backlog builds without owner go-ahead.

## Status key

- **CODE COMPLETE — OWNER REPLAY PENDING:** code + automated checks are in; only the human in-product replay remains.
- **OPEN:** engineering or operational work remains.
- **CLOSED-OBSOLETE:** will not be built; reason given.
- **Strategic — owner decision required before build** (all L items): needs an explicit owner decision before any agent build.

---

## 1. SHIPPED / CLOSED — 36 done (Milestones A/B/C or earlier)

### R1 — Timeline / overlays / layout (7)

- R1.1 persistent global overlays (`globalLayers`, `beatRange`, `placement`) — shipped in Stage + export v0.08.3x.
- R1.2 autoLayout containers (row/column/stack/grid, padding/gap/justify/align, nesting) — shipped v0.08.3x (`resolveAutoLayoutDoc`).
- R1.3 hug-content / fill sizing — shipped v0.08.37 (safe-zone box model `src/types/layerBoxModel.ts`).
- R1.4 sub-beat layer states (`evaluateLayerStateValues`: scale/opacity/rotation/text/colour) — shipped v0.08.3x.
- R1.5 nested components + override slots — shipped Milestone C.
- R1 overlay `{{beat.*}}` tokens + in/out timing/locking — shipped v0.08.3x.
- R1 component stamp/replace propagation (stable IDs) — shipped Phase 8–10 baseline.

### R2 — Typography / text (3)

- R2.1 rich-text markup (`==highlight==` pills, `*accent*`/`~underline~`, `highlightSweep`) — shipped Stage + Canvas export parity v0.08.3x.
- R2 word-stagger / typewriter entrances + blinking caret — shipped.
- R2 shared text evaluator (`styledCharLines`, `scrambleDecodeLines`) — shipped Stage/export.

### R3 — Widgets / duplicators / connectors (5)

- R3.1 widget families (`DonutRingChart`, `CandlestickChart`, `TabIndicator`, `NotificationToast`, one data model `chartModel.ts`) — shipped v0.08.3x.
- R3.2 grid/radial duplicator (deterministic, bounded, max 60) — shipped v0.08.3x.
- R3.3 cursor + connector core (beat-scoped glide/click ripple, validated refs) — shipped v0.08.3x.
- R3 icon layer (`iconSlug`: `lucide:`/`ticker:`/`brand:`) — shipped v0.08.3x (`primitives.ts`).
- R3 repeater keyframeable copy count + seeded variation — shipped Phase 5 baseline.

### R4 — Agent reliability / timing / audio / audit (6)

- R4.1 agent-reliability baseline (atomic commits, stable-ID preservation, truthful receipts) — shipped v0.07.82 (`CREATIVITY FIXES`).
- R4.2 plan-first one-beat-at-a-time approval — shipped v0.08.10.
- R4.3 BPM musical timing (`durationBeats`/`delayBeats`, `resolveMusicalTiming`, seconds canonical) — shipped v0.08.3x.
- R4.4 audio-reactive WIRED (`src/audio/audioEnvelope.ts` envelope → bounded scale map in Stage/export) — shipped v0.10.x.
- R4.10 tab-by-tab capability audit — shipped v0.07.96 (parity record; new controls reviewed as regression in R0.6).
- R4 progress honesty (elapsed/remaining budget feedback, no silent provider switch) — shipped.

### R5 — 3D systems (11)

- R5.2 3D scenes partial (bounded `Primitive3D`, `VoxelSwarm3D`, rigs/`threeWorld`, `CustomGlb`) — shipped baseline.
- R5.5 bounded 3D duplicators (incl. sphere3D kept as 2D projection — owner decision) — shipped.
- R5.7 vector→3D (controlled extrusion/bevel/materials, editable source retained) — shipped.
- R5-P2 Bloom/SSAO (ordering settled: SSAO → bloom → vignette/grain; export fallback without canvas `filter`) — shipped.
- R5-P3 procedural geometry (`Extrude3D`/`Lathe3D`/`Tube3D`/`CSG3D`, 60k-vertex budget, parse-time rejection) — shipped (`proceduralGeometry3d.ts`).
- R5-P4 swarm cap decision (300-voxel cap stands until WebGPU) — closed by decision.
- R5-P5 spline cameras (`camera.splinePoints` 2–8 pts, film-wide `camera3dPath`) — shipped Stage/export.
- R5-P6 splats (Spark `@sparkjsdev/spark@2.1.0` installed; layer user-media-gated) — shipped as decided.
- R5-P7 Rapier pre-bake (`physicsSettle`, seeded 2.4 s/240 Hz bake, cached playback) — shipped (`@dimforge/rapier3d-compat@0.12.0`).
- R5-DEC validated six-face decals — shipped.
- R5 allow-listed `materialGraph` (emissive pulse + roughness swing on BPM grid, `.strict()`) — shipped (`materialGraph3d.ts`).

### R6 — Rendering / effects (2)

- R6.2 layer effects + postFx (shadow/blur/backdrop-blur/blend `layerEffects.ts`; vignette + seeded grain `postFx2d.ts`, Stage/export parity) — shipped.
- R6 cubic-bezier entrance easing (Stage/export/3D-entrance) — shipped.

### R7 — Platform / assets (2)

- R7.1 project asset library (pure model, persistence, save-time ingest, preflight `asset-unknown/trashed-in-use/unused`, Studio panel) — shipped v0.08.3x.
- R7.7 PWA shell (installable shell; IndexedDB persistence, trash/restore, local recovery exist) — shipped v0.10.x.

**Red-suite closure:** all 12 original red suites + creativitySafety FIXED and shipped across v0.10.17–v0.10.24: phase4Complete, styledTextMarkup x2, coreGuideCompact, llmGuideModal, phase6AccessAudit, milestone1, nextGenShowcase, alien3dTemplates, referenceProjects, scene3dExamplePhaseH, foliageSSSPhaseH + guide needles.

---

## 2. CLOSED-OBSOLETE — 20 items (will not be built)

- R1.6 — CLOSED-OBSOLETE: superseded by shipped autoLayout (R1.2/R1.3).
- R3.6 — CLOSED-OBSOLETE: superseded by shipped widget/duplicator core (R3.1/R3.2).
- R3.7 — CLOSED-OBSOLETE: superseded by shipped cursor/connector core (R3.3) + Phase 8 rigs.
- R4.7 (mostly) — CLOSED-OBSOLETE: duplicate-warning residual kept as R4.7 dup-warning (S) in DO backlog; remainder superseded by R4.1/R4.2.
- R4.12 (core) — CLOSED-OBSOLETE: superseded by shipped reliability baseline; only conditional residuals (if any) live under R4 regression.
- R5.3 — CLOSED-OBSOLETE: superseded by bounded-3D policy + shipped R5.2/R5.5.
- R5.4 AI-GLB-bytes — CLOSED-OBSOLETE: policy-forbidden (no unvalidated raw mesh bytes; `CustomGlb` upload path only).
- R5.6 TRELLIS — CLOSED-OBSOLETE: license-gated (license/privacy/provenance unresolved; no integration without separate owner decision).
- R6.9 — CLOSED-OBSOLETE: superseded by shipped R6.2 effects/postFx.
- Arbitrary model-authored JavaScript geometry — CLOSED-OBSOLETE: policy-forbidden (typed builders only).
- Paid model-generation calls (World Labs et al.) — CLOSED-OBSOLETE as backlog: owner decision required first, never implicit.
- Microphone-dependent audio reactivity — CLOSED-OBSOLETE: decoded-audio envelope only (R4.4).
- Per-object depth of field — CLOSED-OBSOLETE: plane-approximation limit stands (R0.6 records it).
- Live-data widget binding + axis labels — CLOSED-OBSOLETE as committed scope: conditional future proposal only.
- Remote-network-dependent fonts — CLOSED-OBSOLETE: films stay offline-safe; bundled/custom-font audit only (R6).
- Cloud sync / marketplace / template distribution governance — CLOSED-OBSOLETE as current scope: deferred to owner-gated future (see OWNER-ONLY R7.3).
- 100k+ compute swarms without WebGPU — CLOSED-OBSOLETE as current scope: blocked behind R5-P1 owner-gated migration.
- Model-authored raw mesh payloads — CLOSED-OBSOLETE: policy-forbidden (see R5.4).
- Second reference system for components/media — CLOSED-OBSOLETE: `assetRef`/component IDs + preflight already cover it.
- Retired foreground-assembly catalog restore — CLOSED-OBSOLETE: retirement policy stands; legacy decode/render only.

---

## 3. R0 — Acceptance gates (code done; owner replays)

### R0.1 Vector Workbench — **CODE COMPLETE — OWNER REPLAY PENDING**

Fixed v0.10.17–24 touching it: phase4Complete suite shipped; autoLayout safe-zone agreement (`fitDocToSafeZone` resolves layout first, v0.08.39); slot `customColor` override tone fix. Remaining owner action: run the `PHASE 4 - VECTOR WORKBENCH ACCEPTANCE.md` checklist in-product (see `ACCEPTANCE-CHECKLIST.md` R0.1).

### R0.2 Motion Systems — **CODE COMPLETE — OWNER REPLAY PENDING**

Fixed v0.10.17–24 touching it: Motion Systems Lab + lamp scenarios green; deterministic Stage/export evaluator unchanged. Remaining owner action: run the Motion Systems Lab + Titanium Lamp scenarios in-product (checklist R0.2).

### R0.3 Context & Continuity — **CODE COMPLETE — OWNER REPLAY PENDING**

Fixed v0.10.17–24 touching it: no code gaps; six-scenario continuity contract holds. Remaining owner action: run all six Continuity Lab scenarios in-product (checklist R0.3).

### R0.4 Creative Intelligence — **CODE COMPLETE — OWNER REPLAY PENDING**

Fixed v0.10.17–24 touching it: phase6AccessAudit shipped; blind-judge harness + token fidelity intact. Remaining owner action: run the six-brief set on two providers incl. one weak model; judge subject recognition ≥8/10 (checklist R0.4).

### R0.5 Wisp launch film — **CODE COMPLETE — OWNER REPLAY PENDING**

Fixed v0.10.17–24 touching it: Wisp trait fixture + regression green. Remaining owner action: run the end-to-end Wisp replication prompt in Creative Lab and verify the film (checklist R0.5).

### R0.6 Rigs / Prop Cinema / Autonomy — **CODE COMPLETE — OWNER REPLAY PENDING**

Fixed v0.10.17–24 touching it: rig/prop/rack-focus Stage/export parity holds; plan-first replay contract unchanged. Remaining owner action: replay rig/plan-first/autonomy fixtures in-product incl. truncating-provider 12-beat film (checklist R0.6).

### R0.7 Production smoke — **OPEN**

Live validation done in v0.10.24: security headers shipped (incl. new v0.10.24 headers). Remaining owner action: run the live smoke — version.json, guide pages, deep link, `/api/ai/tts` non-paid probe, header dump, one import/export round-trip (checklist R0.7).

---

## 4. DO backlog — active build queue

**Owner direction (2026-12-11):** the six items previously marked "Strategic — owner decision
required before build" are **promoted to active backlog**. The owner has given the go-ahead to
build them. They are no longer gated; they are sequenced.

### 4.1 Phase A — Measurement layer (in progress)

These three ship first because every later phase is judged by them. Without a headless render
and a fidelity score, no other item can be proven to have worked.

| ID | Item | Size | State |
|----|------|------|-------|
| A1 | Variable font axis animator (wght/wdth/slnt as keyframeable channels) | S | **BUILT** — see §4.5 |
| A2 | CLI render pipeline (headless Playwright, per-frame hashes, JSON report) | M | **BUILT** — see §4.5 |
| A3 | SSIM fidelity scorer (per-frame score vs reference, worst-frame drilldown) | M | **BUILT** — see §4.5 |

### 4.2 Phase B — Typography and motion channels

| ID | Item | Size | Note |
|----|------|------|------|
| R2.4 | Typography Lab (text-on-path, live-vs-outline, kerning, masks) | L | **SHIPPED v0.10.82** — text-on-path, optical kerning, text masks; variable axes shipped as A1 |
| R3.5 | Motion channels (dash-offset, mask-reveal, per-node keys, gradient/stop anim, logo recipes) | M | **SHIPPED v0.10.81** — all four channels; logo recipes remain open |
| R2.2 | Icon registry (offline-safe, licensed, user-replaceable marks) | M | OPEN |
| R2.3 | LogoDNA suite (dedicated regression + acceptance record) | M | OPEN |
| R2.5 | Identity systems (lockups/variants/constraints/treatments, side-by-side) | M | OPEN |
| R2.6 | Logo matte (gradients/complex BG, reversible, explicit preview) | S | OPEN |

### 4.3 Phase C — 3D and import

| ID | Item | Size | Note |
|----|------|------|------|
| R5.1 | 3D text + 3D widget/hero workflows (bounds, a11y, seek, parity) | L | **SHIPPED v0.10.83** — Text3D extruded type; 3D widget/hero workflows remain open |
| R5.8 | GLB intelligence (inspect/normalize/manifest/turnaround/`PartHinge`/`PartTranslate`/`ExplodeParts`/clip scrub) | L | **SHIPPED v0.10.84** — hinge, slide, explode; inspect/normalize/manifest/turnaround/clip scrub remain open |
| R6.4 | Lottie/Rive import project (dedicated parser; export separate) | L | **SHIPPED v0.10.85** — Lottie import with coverage reporting; Rive import remains open |
| R6.3 | SVG import→layer mapping (broader safe mapping, sanitizer budgets) | M | OPEN |
| R3.2-path | Path-distribution duplicator (grid/radial shipped; path missing) | M | OPEN |
| R3.4 | Procedural illustration (contours/halftones/guilloché/noise/patterns, data-bound builders) | L | OPEN |

### 4.4 Phase D — Renderer, QA, platform

| ID | Item | Size | Note |
|----|------|------|------|
| R5-P1 | WebGPU/TSL renderer migration | L | **DEFERRED — see §4.6.** Not a commit-sized item; needs a written parity plan and a named owner |
| R6.1 | Render profiling (1080p/4K budgets, preview/export parity) | M | **SHIPPED v0.10.86** — budget model; measured preview/export parity remains open |
| R6.6 | Cross-format parity fixtures (Stage/Canvas/WebCodecs, color-mgmt, memory hardening) | M | **SHIPPED v0.10.87** — identity/round-trip/determinism fixtures; color-mgmt and memory hardening remain open |
| R6.7 | Export stress matrix (aspects/templates/audio/media/low-mem/players) | M | OPEN |
| R6.8 | Multi-aspect campaign packages (hooks/covers/subtitles/bundles) | M | **SHIPPED v0.10.88** — deliverable plan with crop reporting; hooks/covers/subtitles remain open |
| R4.5 | Visual brief editor + re-deal control | M | OPEN |
| R4.7-dup | Cross-project near-duplicate warning | S | OPEN |
| R4.11 | Beat/transient analysis (deterministic, cached, honest silence) | M | OPEN |
| R4.13 | Reference sketch→measured plan workflow (attribution-preserving) | M | OPEN |
| R7.4 | Accessibility pass (keyboard statements, onboarding, education) | M | **SHIPPED v0.10.89** — motion accessibility audit; keyboard statements and onboarding remain open |
| R7.5 | Observability (consented telemetry: errors/latency/TTS/export, request IDs, redaction) | M | **SHIPPED v0.10.90** — recorder with consent + redaction; transmission is owner-gated and not built |
| R7.9 | Release QA matrix (desktop/mobile × Chromium/Firefox/WebKit, GPU/WebCodecs, players) | M | **SHIPPED v0.10.91** — matrix + gap reporting; the cells themselves still need running |

### 4.5 Phase A — shipped detail

- **A1 variable font axes** (v0.10.76) — `fontAxisWeight` / `fontAxisWidth` / `fontAxisSlant` on text
  layers and on sub-beat `states`, resolved through `src/fonts/fontAxes.ts`. Uses standard CSS
  properties (`font-weight`, `font-stretch`, `font-style: oblique`) rather than
  `font-variation-settings`, because Canvas 2D has no equivalent — browsers map all three onto the
  matching variable axis, so Stage and export agree by construction. Fonts without an axis report no
  support and fall back to the nearest static instance, so existing projects decode unchanged.
  Verified: 14 unit tests, typecheck clean.
- **A2 CLI render** (v0.10.77) — `npm run render -- <project.json> --out <file.mp4> --report <hashes.json>`.
  Drives the real app in headless Chromium via Playwright, so a CLI pass predicts an export pass.
  Validates through `motionDocSchema`, encodes through `exportStudioDeliverable`, then hashes every
  rendered frame. Verified on `evals/fixtures/seed-short-beat.json`: 132 frames at 1280×720, 123
  unique hashes (9 static holds), 0.72 MB mp4.
- **A3 SSIM scorer** (v0.10.78) — `npm run fidelity -- --reference <ref.mp4> --candidate <out.mp4>`.
  Pure-JS SSIM, no model weights, no network. Reports per-frame score, whole-film mean and the worst
  ten frames. Deliberately excludes CLIP: it needs downloaded weights and a network call, which the
  offline-safe policy forbids.
  **Content weighting is load-bearing.** The first implementation scored two completely different
  films at 0.976 and passed them — motion-graphics frames are mostly flat background, and a flat
  window scores ~1 against any other flat window. Weighting each window by local variance fixed it:
  the same pair now scores 0.059 and fails. Caught by running the negative case, not by unit tests.
  Verified: identical film 1.0000 PASS, two different fixtures 0.0590 FAIL, 14 unit tests.

**Phase A is complete.** The measurement layer exists, so Phase B–D items can now be judged by
evidence instead of opinion.

### 4.6 Phase B–D — shipped detail (v0.10.81–v0.10.91)

| Version | Item | What shipped |
|---|---|---|
| v0.10.81 | R3.5 | Dash-offset animation, mask reveal (5 directions), per-node keys, gradient stop sweep/fade. Pure functions of beat progress, wired into both renderers. |
| v0.10.82 | R2.4 | Text on a path (one positioned glyph per character, tangent-rotated, upside-down flip), optical kerning (auto + manual pairs), text masks. |
| v0.10.83 | R5.1 | Text3D: real extruded type from the browser's font engine, riding the existing extrude path so materials/shadows/deform apply unchanged. |
| v0.10.84 | R5.8 | Part hinge, slide and explode, driven by beat progress threaded from both renderers. |
| v0.10.85 | R6.4 | Lottie JSON → editable project, with a coverage fraction and per-layer diagnostics. |
| v0.10.86 | R6.1 | Render budget model: per-frame cost, wall clock, over-budget flag, named hot layers. |
| v0.10.87 | R6.6 | Cross-format parity fixtures: identity, round trips, determinism. |
| v0.10.88 | R6.8 | Campaign package plan with honest frame-coverage and review flags. |
| v0.10.89 | R7.4 | Motion accessibility audit: flash rate, large-area motion, type size, caption duration. |
| v0.10.90 | R7.5 | Observability recorder: off by default, redacted at source, bounded, inspectable. |
| v0.10.91 | R7.9 | Release QA matrix with gap reporting; a never-run cell is a gap, not a pass. |

**What this does NOT mean.** Each of these shipped the *engine and the contract* for its item, not
every sub-feature the backlog line named. The sub-features still open are listed per row above.
`REMAINING-WORK.md` is therefore **not closed**: 12 items remain open, and R5-P1 is deferred.

### 4.7 R5-P1 WebGPU — why it is deferred, not done

A WebGPU/TSL renderer migration is not a feature; it is a second rendering backend that must
produce frame-identical output to the current one across every layer kind, effect and 3D assembly.
Doing it properly needs:

1. A parity harness that renders the same fixtures on both backends and diffs them — the CLI and
   SSIM scorer from Phase A are the first half of that, and they exist now.
2. A written list of what WebGPU cannot do on the target hardware, agreed before any code moves.
3. A named owner and a schedule measured in weeks, not commits.

Shipping a half-migrated renderer would break the one property the studio sells: that what you see
is what you export. It stays deferred until those three exist.

---

## 5. OWNER-ONLY — decisions needed, not agent tasks

- R0.1–R0.6 in-product replays + sign-off (checklist + table in `ACCEPTANCE-CHECKLIST.md`).
- R0.7 live smoke on the production deployment.
- R7.2 collaboration/comments/history-branching direction.
- R7.3 cloud storage/sync + account-recovery guarantees (local-only vs synced must be stated first).
- R7.8 legal/product readiness (privacy/terms, AI-output + external-voice disclosures, attribution, retention/deletion, copyright/reporting).
- PWA 192/512 icon design export (art asset, not code).
- Live weak-model runs (provider choice + spend approval for R0.4/R4 QA).
- Any reversal of settled decisions (sphere3D projection, Spark 2.1.0, foreground-assembly retirement).
  **WebGPU deferral is no longer settled** — owner promoted R5-P1 to active backlog on 2026-12-11;
  it is now gated on Phase A parity evidence rather than on owner approval.

---

## 6. Documentation map (current)

| Document | Role |
|---|---|
| `ACCEPTANCE-CHECKLIST.md` | Runnable R0.1–R0.7 owner checklists + sign-off table |
| `plan.md` | Current-plan entry point + supported-runtime boundary |
| `PHASE 4 - VECTOR WORKBENCH ACCEPTANCE.md` | R0.1 manual acceptance detail |
| `PHASE 5 - MOTION SYSTEMS.md` / `TITANIUM LAMP - Project Review.md` | R0.2 gate detail |
| `PHASE 5.5 - CONTEXT AND CONTINUITY.md` | R0.3 detail |
| `PHASE 6 - CREATIVE INTELLIGENCE.md` | R0.4 gate + R4 residuals |
| `PHASE 7 PROPOSAL - LAUNCH FILM (Reference Gap Analysis).md` | R0.5 Wisp detail |
| `PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA, RELIABLE BUILDS.md` | R0.6 gates; residuals in §§4–5 above |
| `public/docs/m2m-project-json-spec.md` | Authoring/runtime contract of record |
| `production ready.md` | Historical hardening checklist (live smoke now R0.7) |
