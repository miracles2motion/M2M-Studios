# M2M Studio — Current Plan

> **Current release:** app `0.8.39`, guide pack `v0.08.39` (showcase layout fit and component override fixes in v0.08.39; LLM doc completeness in v0.08.38; auto-layout sizing and showcase crash fix in v0.08.37; Blueprint increment in v0.08.35, PR #49; version follow-up PR #50; docs version correction v0.08.36). The bounded 3D/timing implementation shipped in v0.08.33 (PR #47); v0.08.34 was the documentation baseline before this increment. This roadmap assignment is documentation-only: it adds no runtime feature and does not bump the product or guide-pack version.
>
> **Phase map and complete remaining-work inventory:** [`REMAINING-WORK.md`](REMAINING-WORK.md). It is the source of truth for phase grouping, priority and source-document mapping; all recorded future work is assigned to R0–R7.

## What is implemented

- Shared layer `inSec` / `outSec` timing, compatibility, healing, preview/export/audio gates and regression coverage.
- Fine geometry (`widthPct` 0.5–96; `heightScale` 0.1–3), aspect-aware rig sizing, authored text colors preserved literally, voice/audio timing safeguards and 240p/480p export tiers.
- Bounded procedural 3D: typed `Primitive3D`, validated six-face decals, deterministic instanced `VoxelSwarm3D`, Inspector authoring, and stage/export rendering.
- Public guide mirrors and generated LLM guide pack for supported behavior.

## Historical implementation phases — delivered work, pending acceptance

The old feature-phase labels are implementation records, not new active roadmap phases. The current inventory is grouped under R0–R7 in [`REMAINING-WORK.md`](REMAINING-WORK.md):

| Historical label | Implementation status | Remaining gate/scope |
|---|---|---|
| Phase 4 — Vector Workbench | Vector editing, drawing, nodes, booleans, masks, gradients, symbols, SVG I/O and agent operations are implemented. The newer Logo DNA trace workflow is also code-present. | Manual Vector Workbench owner acceptance is R0.1. Logo DNA semantic recognition/correction and dedicated test coverage are narrow quality gaps, not an unbuilt trace workflow. |
| Phase 5 — Motion Systems | Deterministic keyframes, path motion/morph, parent constraints, trim/repeater animation and motion modifiers are implemented. | Motion Systems Lab/lamp owner acceptance is R0.2. |
| Phase 5.5 — Context and Continuity | Intent/progress ledger, resume protocol, continuity digest, failure memory and owner-directed handover are implemented. | Six-scenario owner acceptance is R0.3. |
| Phase 6 — Creative Intelligence | Creative Brief, dealers, token enforcement, creative scoring, illustration recipes and the blind-judge harness are implemented. | Live weak-model acceptance is R0.4; visual brief/re-deal UI and reference grounding remain R4. |
| Phase 7 — Launch Film / Wisp | Word-timing, mascot/device compounds, particle bursts and the Wisp fixture are implemented. | End-to-end owner acceptance is R0.5. |
| Phases 8–10 — Rigs, Prop Cinema, Reliable Builds | Rigs/props, 3D transform channels, rack focus, reusable component save/stamp/replace, media preflight and the autonomy-loop core are implemented. | In-product rig/prop/autonomy owner acceptance is R0.6; only explicit residuals in R1/R3–R7 remain future scope. |

These are historical numbering labels. Do not reopen their delivered implementation as future work; code/tests do not, by themselves, close the owner gates. See the roadmap's feature-by-feature baseline and residual-scope notes for exact boundaries.

## Current runtime 3D behavior

Supported now: human-uploaded `CustomGlb`, existing supported rigs, `threeWorld` backgrounds, schema-bounded `Primitive3D` and `VoxelSwarm3D`, and validated decals (registered icon slugs, short text, or validated SVG paths on six cube faces).

Previously excluded expansions—legacy assembly catalog redesign, 3D text/widget workflows, AI-authored geometry, generic sphere/orbit duplication, TRELLIS, and vector-to-3D—are assigned to **Phase R5** for evaluation. Assignment is not implementation approval or a runtime change; any later build must be owner-started and pass R5 safety, schema, parity and performance gates.

## Phase overview

- **R0:** Close owner acceptance and verify deployment for shipped work.
- **R1:** Timeline, persistent layers and responsive composition foundations.
- **R2:** Vector Studio, Logo DNA, typography and identity.
- **R3:** 2D graphics, procedural illustration, widgets and vector motion.
- **R4:** Agent reliability, audio, creative intelligence, visual QA and reference workflows.
- **R5:** 3D systems, rigs, assets and safe procedural geometry.
- **R6:** Rendering, export, interoperability and campaign delivery.
- **R7:** Production platform, shared assets and creator operations.

See [`REMAINING-WORK.md`](REMAINING-WORK.md) for every phase task, priority, dependency, acceptance gate and source document.

## Documentation index

- [`NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md`](NEXT-GEN%20UPGRADE%20IMPLEMENTATION%20PLAN.md) — timing, geometry, bounded 3D and export foundations.
- [`M2 VECTOR - Vector Intelligence Research and Roadmap.md`](M2%20VECTOR%20-%20Vector%20Intelligence%20Research%20and%20Roadmap.md) — detailed vector/identity research mapped into R2–R6.
- [`docs/archive/master-implementation-plan-legacy.md`](docs/archive/master-implementation-plan-legacy.md) — preserved historical A–Z proposal; open concepts are now mapped in the unified roadmap.
