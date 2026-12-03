# Remaining Work Register

> **Status:** maintained for app `0.8.34` / guide `v0.08.34`. The approved bounded 3D and timing scope shipped in v0.08.33 (PR #47). This register separates work already implemented from owner acceptance, approved engineering backlog, and unapproved research proposals.
>
> **Scope of “everything”:** this is the exhaustive inventory of open items explicitly recorded in the active implementation plan and the linked phase/acceptance documents. It does not convert every idea in the archived A–Z blueprint or the Vector research paper into a commitment.

## Status key

- **OPEN — owner gate:** implementation and automated checks exist; a human/in-product acceptance step remains.
- **RECORDED FUTURE WORK:** written in the roadmap, but not authorized for immediate implementation or a release date; confirm scope and priority first.
- **CONDITIONAL / NOT APPROVED:** research idea; do not schedule or implement without a separate owner decision.
- **EXCLUDED:** expressly outside the approved scope, not a TODO.

## Already delivered — not remaining work

- Layer `inSec` / `outSec` timing, compatibility, healing, shared evaluation, audio and renderer/export gates.
- `widthPct` 0.5–96 and `heightScale` 0.1–3; aspect-aware rig sizing; authored text colors preserved literally; voice/audio timing safeguards.
- 240p and 480p export tiers.
- Bounded `Primitive3D`, six-face validated decals, deterministic `VoxelSwarm3D`, schema/import/UI/stage/export integration.
- Public capability guides, TXT/HTML mirrors, LLM pack and version manifest. The v0.08.33 public pack was checked for stale v0.08.32 version markers; this documentation release regenerates it as v0.08.34.
- Release verification for the implementation: 58 Vitest files / 486 tests, typecheck, token checks, motion QA and production build.

## A. Open owner-acceptance and operational gates

These are not claims that code is missing. They are the human checks the phase documents say are still required.

### A1. Phase 4 — Vector Workbench acceptance — **OPEN, owner gate**

Complete the manual fixture and final Co-Director run in [`PHASE 4 - VECTOR WORKBENCH ACCEPTANCE.md`](PHASE%204%20-%20VECTOR%20WORKBENCH%20ACCEPTANCE.md):

1. Pen drawing: corner/curve creation, close/finish, cancel without creating a layer, and Continue Path on an open path.
2. Pencil drawing: result remains editable vector geometry; undo and redo the stroke.
3. Node editing: move anchors/handles, lasso nodes, Shift constraints, Alt handle breaks, and Escape rollback with no undo entry.
4. Path editing: Insert on Curve without silhouette change; node types, split/join, reverse, simplify, round corners, align and distribute.
5. Boolean editing: union, subtract, intersect, XOR, editable Divide pieces, front-artwork Trim, and Merge with different fills.
6. Primitive conversion/strokes: convert arcs and rounded primitives without appearance change; check stroke outlines, caps and dashes.
7. Masks: compare clip, alpha, luminance and invert; edit mask data/opacity/stops; release back to an editable path.
8. Gradients: drag fill/stroke handles, edit color/position/alpha, and compare preview with export.
9. Linked symbols: edit the master, verify linked copies update, detach one instance and verify it diverges without moving placements.
10. SVG: export and re-import editable geometry/masks/paint/symbols; unsafe or unsupported SVG must error without changing the document.
11. Persistence/mobile: reload and repeat supported workflows on a narrow viewport without horizontal overflow.
12. Run the documented final Co-Director prompt; inspect actual changes/rejections, undo/redo, export/re-import, and verify an unrelated audio-only edit preserves vector styles, masks, gradients and viewBoxes.

### A2. Phase 5 — Motion Systems acceptance — **OPEN, owner gate**

Try the Motion Systems Lab and lamp scenarios in [`PHASE 5 - MOTION SYSTEMS.md`](PHASE%205%20-%20MOTION%20SYSTEMS.md). Confirm keyframe editing/seek, easing, path motion, parent/child constraints, morph correspondence, repeaters/trims/modifiers, agent parity, undo/cancellation, and deterministic Stage/export behavior. Automated tests and the fixture are recorded as complete; owner acceptance is not.

### A3. Phase 5.5 — Context and Continuity acceptance — **OPEN, owner gate**

Run the six scenarios in [`PHASE 5.5 - CONTEXT AND CONTINUITY.md`](PHASE%205.5%20-%20CONTEXT%20AND%20CONTINUITY.md):

1. End after beat 3 of 6; a fresh session resumes beat 4 without touching finished beats.
2. Interrupt a provider response mid-transaction; document stays atomic and the next turn resumes the in-progress beat.
3. Manually select a different provider and use the handover packet; verify context/resume point is retained and the receipt is truthful. **Silent/automatic provider switching is prohibited.**
4. After a rejected edit, verify the next turn uses the recorded failure reason and avoids repeating it.
5. In a >20-turn project, verify an early owner decision is still honored late in the session.
6. Verify receipts match actual diffs and approved beats are not rebuilt without recorded owner confirmation.

### A4. Phase 6 — Creative Intelligence acceptance and remaining UI — **OPEN / PARTIAL**

The deterministic core is implemented. The following items remain in [`PHASE 6 - CREATIVE INTELLIGENCE.md`](PHASE%206%20-%20CREATIVE%20INTELLIGENCE.md):

- Build a dedicated visual Creative Brief editor; the brief is currently owner-editable through the data/store surface, not a dedicated editor.
- Add a dedicated owner-facing re-deal control; seeded re-dealing exists at the store level.
- Implement reference grounding for an arbitrary owner-selected film/look: extract principles and rules into the brief, not a copy of the reference.
- Run the weak-model acceptance set across at least two configured providers, including one deliberately weak/low-cost model, for all six briefs: accessible clinic, ceramics, agriculture, quiet memorial, finance and expressive music. Check zero reading collisions, grouped illustration, brief-token fidelity, distinct compositions, blind-judge average ≥8/10 **and** human recognition of the intended subject, and truthful receipts.
- Complete the owner acceptance gate; mocked transport tests do not replace live provider and human visual acceptance.

### A5. Phase 7 — Wisp launch-film replication — **OPEN, owner gate**

Run the Wisp replication prompt and inspect the resulting film against the trait/quality criteria in [`PHASE 7 PROPOSAL - LAUNCH FILM (Reference Gap Analysis).md`](PHASE%207%20PROPOSAL%20-%20LAUNCH%20FILM%20%28Reference%20Gap%20Analysis%29.md). The Wisp import fixture and automated regression are not the same as this end-to-end in-product owner acceptance. Gamdom/Prop Cinema is only a benchmark, not a photorealism commitment.

### A6. Phases 8–10 — rig, prop-cinema and autonomy acceptance — **OPEN, owner gate**

Use [`PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA, RELIABLE BUILDS.md`](PHASE%208%2C%209%2C%2010%20PROPOSAL%20-%20RIGGED%20CHARACTERS%2C%20PROP%20CINEMA%2C%20RELIABLE%20BUILDS.md) for the phase criteria. In-product acceptance remains open for the rig/prop scenarios, Stage/export pose parity, media preflight and user/agent capability parity, and the autonomy fixture (including a simulated truncating provider completing a 12-beat film). The implementation record is historical; passing unit tests alone does not close the owner gate.

### A7. Production deployment smoke check — **OPEN, operational**

After the documentation release lands, verify the deployed main site reports app `0.8.34` and guide `v0.08.34`, the public guide pages load, and the advertised bounded 3D guidance is present. This check has not been performed by this cleanup.

## B. Recorded future roadmap work — **scope/priority confirmation required**

The following items are explicitly described as future phases by [`NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md`](NEXT-GEN%20UPGRADE%20IMPLEMENTATION%20PLAN.md). They are inventoried here so nothing is hidden, but this documentation cleanup does **not** authorize implementation or set a release date. Confirm scope and priority before starting each item.

### B1. Phase 1.2 — Persistent global tracks

- Define document-level `globalLayers`/overlay support anchored to stable beat IDs, not numeric indices.
- Specify z-order and below/above-beat compositing order.
- Define token behavior, in/out timing, locked overlays and empty ranges.
- Integrate editing, import/export, aspect reflow, audio signatures, visual rendering and AI operations before exposing generation.

### B2. Phase 1.3 — Remaining vector/text authoring basics

- Add word-level background highlight tokens without regressing `*accent*`, `~underline~` or `/` line breaks.
- Add a real blinking typewriter caret.
- Build an offline-safe, separately licensed icon/brand registry; keep arbitrary marks truthful and user-replaceable.

### B3. Phase 1.5 — Layer and document effects

- Design bounded per-layer shadow, blur, backdrop blur and blend-mode properties.
- Define and test supported subsets for DOM, Canvas2D and WebGL before exposing authoring controls; preserve deterministic Stage/export parity and performance bounds.
- Only after profiling, consider beat/document post-effects: bloom, vignette, grain and chromatic aberration.

### B4. Phase 2 — Procedural 2D composition and UI states

- **Auto-layout:** extend groups/components first; define row, column, stack and grid behavior, padding/gap, alignment and hug-content sizing while preserving stable IDs and non-destructive imports. Add recursive containers only if every renderer/editor can support them.
- **Sub-beat states:** define a typed, seekable transition model for fill, text, icon, scale and visibility that composes with layer lifespans.
- **Data/UI primitives:** prioritize Stepper/TabIndicator, Notification/Alert, wallet/app frame, Donut chart and Candlestick chart. Validate source data and display units truthfully.
- **2D duplicators:** implement grid/radial/path distributions with deterministic seeds, bounded counts and item bounds.
- **Connectors/cursor actor:** target stable layer IDs, validate routes, handle overlap/occlusion and animate paths deterministically.

### B5. Phase 3 — Audio timing and AI authoring loop

- Add optional `durationBeats` / `delayBeats` derived from `audio.bpm`; keep seconds canonical at evaluation/export boundaries and define tempo-edit behavior so explicit seconds do not silently shift.
- Prototype deterministic audio-reactive motion from decoded audio with a cached analysis window; define honest silence/unavailable-audio fallback and do not require microphone access.
- Extend OpenUI operations/prompts only after schema, evaluator, renderer/export behavior and receipts are tested for each capability.
- Reuse stage snapshots for local deterministic keyframe contact sheets and visual critique first; add an API only with a concrete need.
- Add compact authoring macros only if measured prompt size or reliability justifies a new schema surface.

### B6. Phase 4 — Export and interoperability follow-up

- Profile motion blur and optional compositing effects at representative 1080p/4K sizes; set performance budgets and confirm preview/export parity.
- Specify the safe SVG import-to-layer mapping, licensing and security policy before expanding beyond the current supported editable SVG workflow.
- Treat Lottie/Rive import as a separate parser/migration project, not a quick toggle.
- Audit bundled-font/custom-font behavior before any remote-font expansion; films must not rely on network font fetches.

### B7. Prioritization decision

Before starting global tracks or recursive layout, choose the next phase order using measured parity/performance results. In particular, profile before committing to expensive effects; keep user-visible features behind schema/render/export/test gates. This decision is still open.

## C. Conditional research — not yet approved commitments

These proposals are documented for future review, not included in the approved implementation queue. See [`M2 VECTOR - Vector Intelligence Research and Roadmap.md`](M2%20VECTOR%20-%20Vector%20Intelligence%20Research%20and%20Roadmap.md) and the archived A–Z proposal for full detail.

- **Logo DNA / raster-to-editable-vector:** asset analysis, background isolation, color extraction, VTracer/WASM evaluation, geometric cleanup, typography/primitive recognition and original-vs-vector comparison.
- **Advanced vector authoring/motion beyond the accepted Phase 4/5 workbench:** full drawing/selection tools, modifier stacks, advanced path animation, per-node timelines and logo-animation workflows.
- **Typography Laboratory:** text-on-path, glyph-outline workflows, writing/character/word/line animation, variable-font axes, font matching/kerning, outline morphing and text masks.
- **Advanced widget/procedural graphics families:** charts, diagrams, networks, UI mockups, data binding, contours, halftones and other generators beyond currently supported widgets.
- **Vector-to-3D/brand systems:** arbitrary vector extrusion, bevel/material workflows, responsive identity systems and shared asset libraries require a new scope decision; arbitrary geometry is not enabled by this record.
- **Production Platform (Phase 11 proposal):** collaboration/comments, history/branching, cloud asset libraries, template marketplace, expanded accessibility/onboarding, privacy-reviewed telemetry, offline/PWA work and release certification across device/browser matrices.
- **Other archived concepts:** continuous World-Canvas films; auto-cursor zoom/velocity banking; camera-driven Bento reveals; visual-energy/retention telemetry; seamless-loop tooling; Hook A/B/C and multi-aspect campaign packs; automatic logo matte cutout; reference-video cinematography cloning; vision-guided GLB product-part rigs; and real-footage match cuts. See archived proposal §14 and the M2 Vector research; none are active commitments unless separately approved.

## D. Explicit exclusions — not TODOs

- Legacy foreground assembly catalog, preset 3D text heroes, 3D-widget lookalikes.
- Arbitrary AI-authored mesh payloads or arbitrary uploaded model bytes.
- Generic 3D sphere/orbit duplicators.
- Photoreal material/DOF guarantees inferred from a cinematic reference.

The supported subset remains human-uploaded `CustomGlb`, existing supported rigs and `threeWorld` backgrounds, bounded `Primitive3D`, validated decals, and deterministic `VoxelSwarm3D`.

## E. Documentation map

| Document | What it governs | Current status |
|---|---|---|
| [`plan.md`](plan.md) | Short current-plan index and product boundary | Current overview |
| [`NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md`](NEXT-GEN%20UPGRADE%20IMPLEMENTATION%20PLAN.md) | Timing, geometry, bounded 3D, export foundations and future phases | Status reconciled to v0.08.34; open work mirrored in sections B1–B7 |
| [`PHASE 3 - CO-DIRECTOR ACCEPTANCE TEST.md`](PHASE%203%20-%20CO-DIRECTOR%20ACCEPTANCE%20TEST.md) | Scene-intelligence acceptance fixture | Accepted in the phase record |
| [`PHASE 4 - VECTOR WORKBENCH ACCEPTANCE.md`](PHASE%204%20-%20VECTOR%20WORKBENCH%20ACCEPTANCE.md) | Exact manual acceptance steps for vector authoring | Owner gate open |
| [`PHASE 5 - MOTION SYSTEMS.md`](PHASE%205%20-%20MOTION%20SYSTEMS.md) | Motion systems implementation and lab acceptance | Owner gate open |
| [`PHASE 5.5 - CONTEXT AND CONTINUITY.md`](PHASE%205.5%20-%20CONTEXT%20AND%20CONTINUITY.md) | Continuity scenarios and handover behavior | Owner gate open; no silent provider switch |
| [`PHASE 6 - CREATIVE INTELLIGENCE.md`](PHASE%206%20-%20CREATIVE%20INTELLIGENCE.md) | Creative Brief, dealers, quality checks and remaining acceptance | Partial; see A4 |
| [`PHASE 7 PROPOSAL - LAUNCH FILM (Reference Gap Analysis).md`](PHASE%207%20PROPOSAL%20-%20LAUNCH%20FILM%20%28Reference%20Gap%20Analysis%29.md) | Wisp replication benchmark and acceptance | Owner gate open |
| [`PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA, RELIABLE BUILDS.md`](PHASE%208%2C%209%2C%2010%20PROPOSAL%20-%20RIGGED%20CHARACTERS%2C%20PROP%20CINEMA%2C%20RELIABLE%20BUILDS.md) | Rig/prop/autonomy scope and acceptance | Owner gates open |
| [`IMPLEMENTATION PLAN - Plan-First Beat-by-Beat Building.md`](IMPLEMENTATION%20PLAN%20-%20Plan-First%20Beat-by-Beat%20Building.md) | Owner-approved plan-first build behavior and implementation record | Implemented in v0.08.10; not an open code task |
| [`CONTEXT RESEARCH - Agent Continuity and Provider Handover.md`](CONTEXT%20RESEARCH%20-%20Agent%20Continuity%20and%20Provider%20Handover.md) | Historical continuity research; provider switching policy is corrected in Phase 5.5/plan-first docs | Reference only |
| [`CREATIVITY RESEARCH - Model-Independent Design Intelligence.md`](CREATIVITY%20RESEARCH%20-%20Model-Independent%20Design%20Intelligence.md) | Research and rationale for Phase 6 | Historical proposal; current open items are in A4 |
| [`M2 VECTOR - Vector Intelligence Research and Roadmap.md`](M2%20VECTOR%20-%20Vector%20Intelligence%20Research%20and%20Roadmap.md) | Long-form vector research proposals | Not an approved backlog in full |
| [`docs/archive/master-implementation-plan-legacy.md`](docs/archive/master-implementation-plan-legacy.md) | Preserved A–Z concept blueprint | Historical, superseded |

Older issue diagnoses and versioned audits are evidence/history, not active tasks unless explicitly promoted into the recorded roadmap above with an owner scope decision.
