# Acceptance Checklist — R0.1–R0.7 (v0.10.24)

> Baseline app `0.10.24`. All gates are **owner-run in-product**; automated suites passing is not sign-off. Record each result in the sign-off table at the end.

## R0.1 — Vector Workbench

**Goal:** confirm the shipped vector toolset edits, heals, and round-trips without document mutation.

**Steps:**

1. Open the phase4-workbench-lab fixture. Pen path corners/curves, close/finish, cancel-without-layer, Continue Path on an open path.
2. Pencil editable geometry + stroke undo/redo.
3. Node/handle move, lasso, Shift constraints, Alt handle breaks, Escape rollback (no undo entry).
4. Insert-on-curve (no silhouette change); node type, split/join, reverse, simplify, round, align, distribute.
5. Booleans (union/subtract/intersect/XOR), editable Divide, front-art Trim, Merge with different fills.
6. Arc/rounded-primitive conversion (no visual change); outline, cap, dash.
7. Clip/alpha/luminance/invert masks; edit mask data/opacity/stops; release to editable path.
8. Gradient handles (color/position/alpha stops); Stage/export parity.
9. Linked-symbol propagate/detach; placements preserved.
10. SVG export→import round-trip; unsafe SVG fails with no document mutation.
11. Reload persistence; narrow-mobile check (no horizontal overflow).
12. Co-Director prompt: inspect diff/rejections, undo/redo, export/import; audio-only edit preserves vector styling/masks/gradients/viewBoxes.

**Pass criteria:** all 12 steps behave per `PHASE 4 - VECTOR WORKBENCH ACCEPTANCE.md`; no silent mutation, no overflow, parity holds.

## R0.2 — Motion Systems

**Goal:** confirm deterministic motion authoring and Stage/export agreement.

**Steps:**

1. Open Motion Systems Lab. Keyframe seek/edit, easing (incl. cubic-bezier entrances), trim/repeater channels.
2. Lamp scenario (`TITANIUM LAMP - Project Review.md`): path motion, parent-child constraints, morph correspondence, seeded modifiers.
3. Agent parity: same edit via agent matches manual result; undo/cancellation clean.
4. Export a motion-heavy film; compare Stage vs export timing/behavior.

**Pass criteria:** seek/edit exact, easing/morph as authored, deterministic re-export, agent/manual parity.

## R0.3 — Context & Continuity

**Goal:** confirm the six Continuity Lab scenarios hold across sessions/providers.

**Steps:**

1. End after beat 3/6; fresh session resumes beat 4, completed beats untouched.
2. Interrupt a provider response mid-transaction; document atomic, next turn resumes the beat.
3. Rate-limit provider A: turn stops, no silent switch; owner selects B, supplies handover packet; beat resumes with receipt.
4. Rejected edit → failure memory blocks the same invalid construction.
5. 20+ turn project: turn-25 output honors an early owner decision.
6. Receipts match diffs; approved beats never rebuilt without owner confirmation.

**Pass criteria:** all six scenarios pass as written in `PHASE 5.5 - CONTEXT AND CONTINUITY.md`.

## R0.4 — Creative Intelligence

**Goal:** confirm quality + honesty on the six-brief set, including a weak model.

**Steps:**

1. Run the six briefs (`PHASE 6 - CREATIVE INTELLIGENCE.md`) on two configured providers, one deliberately weak/low-cost.
2. Check: zero reading collisions, grouped illustration, token fidelity, distinct compositions.
3. Blind-judge average ≥8/10 **and** human recognition of intended subject; receipts truthful.

**Pass criteria:** scores + human recognition both pass; no collisions; receipts match output. (Needs owner spend approval — see OWNER-ONLY.)

## R0.5 — Wisp Launch Film

**Goal:** confirm end-to-end Wisp replication in-product (fixture green ≠ acceptance).

**Steps:**

1. In Creative Lab, run the Wisp replication prompt (`PHASE 7 PROPOSAL - LAUNCH FILM (Reference Gap Analysis).md`).
2. Verify word-timing, mascot/device compounds, seeded particles, trait fidelity.
3. Export and watch the film end-to-end.

**Pass criteria:** film reads as Wisp per the proposal's benchmark; export plays clean.

## R0.6 — Rigs / Prop Cinema / Autonomy

**Goal:** confirm rigs, props, rack focus, plan-first, and autonomy behave in-product.

**Steps:**

1. Rig/pose replay: 2D/3D built-in + custom `defineRig` poses/clips; five hero prop rigs; 3D transform channels.
2. Camera 2.1 rack focus Stage vs export; note plane-approximation limit (no per-object DoF claim).
3. Media/rig preflight: missing refs produce repair guidance before export.
4. Plan-first replay (`IMPLEMENTATION PLAN` §11): no mutation before approval, one beat/turn, Manual/Auto sequencing, cancellation, no silent provider switch.
5. Autonomy fixture: truncating provider completes a 12-beat film.

**Pass criteria:** all scenarios pass; limits (plane-approx, no silent switch) observed, not claimed away.

## R0.7 — Production Smoke (OPEN)

**Goal:** verify the live deployment, not CI or previews.

**Steps:**

1. `version.json` check: fetch `/version.json`, confirm `0.10.24` matches package + tag.
2. Guide pages: open each `public/docs` guide page + one TXT mirror; confirm current version stamp.
3. Deep link: open a project/beat deep link cold; confirm it resolves (SPA routing).
4. `/api/ai/tts` non-paid probe: confirm routing responds correctly without placing a paid call.
5. Security header dump: fetch response headers; confirm baseline (HSTS/CSP/frame/referrer/MIME) **incl. new v0.10.24 headers**; record any delta.
6. Import/export round-trip: import a representative project, export MP4/WebM (or WAV/ZIP per config); verify duration, playability, download headers.

**Pass criteria:** version agrees everywhere; guides current; routing + TTS probe clean; headers present incl. v0.10.24 additions; round-trip plays.

## Sign-off

| Gate | Date | Result (pass/fail) | Notes |
|------|------|--------------------|-------|
| R0.1 | | | |
| R0.2 | | | |
| R0.3 | | | |
| R0.4 | | | |
| R0.5 | | | |
| R0.6 | | | |
| R0.7 | | | |
