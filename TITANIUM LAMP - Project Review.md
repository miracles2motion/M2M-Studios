# Titanium Desk Lamp - Project Review

## Scope and Result

The owner supplied the final lamp project as a difficult but ultimately satisfactory creative result. The raw file and its final artwork are preserved unchanged. This review is a historical pre-Phase-5 snapshot of workflow issues, not a reason to redesign the accepted composition. Phase 5 later shipped explicit keyframes/easing, graph editing, path motion/morph, parent constraints, trim/repeater animation and modifiers; Phase 5.5 shipped the durable intent ledger and continuity/receipt safeguards. The scenarios below are R0.2/R0.3 owner acceptance only, not new general keyframe or continuity work. R3 covers only the specifically listed vector-motion channels beyond the shipped set; exact measured speech alignment and other verified audio gaps remain R4.

- File: `titanium-desk-lamp-reveal.project.json`, 1,641,622 bytes.
- SHA-256: `485c3c00927aebb97a2e32f94b7ed06de1acb5650e7856cda94f984fac21f821`.
- Final document: six beats, 38.6 seconds, eleven text layers and fourteen vector layers; no built-in 3D layer is needed for the final concept.
- At the time of review, v0.07.82 schema validation succeeded. Its technical advisory score was 100 with no listed warnings; this is not a visual-quality certificate.
- Export contains the maximum retained 100 rail entries and 50 flight entries. The beginning of the working session is no longer present, so the export cannot reconstruct the entire production history.
- No saved transport error appears in those fifty records. This does not prove earlier attempts succeeded, and HTTP success is not proof an edit took effect.

## Historical Findings — Reconciled Against Shipped Systems

| Finding | Evidence and Improvement |
| --- | --- |
| False-success feedback | Three saved messages both reject a resize/preserve the old stage and append Applied. Repeated replies also admit that earlier changes never landed. v0.07.82 shipped validated transaction receipts; lamp regression coverage is in `src/__tests__/lampWorkflowRegression.test.ts`. R0.2 checks truthful in-product behavior; do not restore the old success suffix. |
| Wrong target / duplicate state | Resizing a selected toggle or shield was checked against Hero Headline. Other edits changed positional tuple numbers while saved vector JSON overrode them. These match the F05/F12 defects addressed in v82. Phase 5 motion operations must use persistent object IDs and one authoritative channel value. |
| Narrator changes during an enable command | Turning narration back on selected a male voice instead of restoring the earlier female voice. The v0.07.83 delivery added exact-command aliases and a regression so enable/disable toggles preserve the chosen voice, clips, pitch, rate and mix rather than trigger recasting. R0.2 retains the in-product regression check. |
| Toggle needs real keyframes (historical finding) | The reviewed Beat 4 stored an entrance preset rather than retained endpoints. Phase 5 later delivered explicit property keyframes, hold/easing values, seek/edit controls and agent parity. R0.2 replays this toggle scenario in-product; do not silently migrate the accepted clip or reopen keyframe implementation. |
| Word timing was asserted, not measured | The chat claims exact alignment to the word slides, but no word-level alignment evidence accompanies that assertion. R4 owns manual cue/time authoring and evaluation of speech/word alignment; measurements must be distinguished from estimates, and exact sync must not be claimed without evidence. |
| Beam travel and reveal are different operations (historical finding) | Beat 5 BeamBounce was a static trim/entrance in the reviewed file. Phase 5 later shipped independently keyframed `vectorTrimStart`/`vectorTrimEnd` and `pathMotion`, with shared seeking and Stage/export evaluation. R0.2 checks the authored reveal/travel behavior; preserve the legacy clip until the owner explicitly converts it. |
| Spring bounce needs an authored channel (historical finding) | Beat 3 used a wave primitive with `floatIdle`. Phase 5 later delivered editable scale/position keyframes, easing graphs and deterministic modifiers. R0.2 checks an authored compression/rebound at arbitrary seek times; no general keyframe/modifier implementation remains open. |
| Intentional overlap versus reading collisions | The reviewed lamp had confusing overlap and text collisions. Phase 6/8 later shipped layout-guard feedback, grouped artwork, rig parenting and text-collision repair. R0.2 verifies the lamp composition in-product; do not reopen generic grouping/parent-rig work. Any measured residual in true rendered-ink bounds is a narrow quality issue, not missing rig infrastructure. |
| Historical visual claims were unreliable | The conversation repeatedly claims a fresh snapshot without durable image/beat/frame evidence. Keep v82's explicit image-availability language and canonical snapshot provenance. New motion inspection must identify the sampled time. |
| Review/export history limits | Phase 5.5 later shipped the durable intent/progress ledger, continuity digest, change receipts and capped-history handling. R0.3 checks that receipts reflect actual diffs and earlier owner decisions survive compaction; address only a verified truncation/provenance gap. Raw private chat/media should not become a public template or test fixture. |

## Phase 5 Regression Scenarios — R0.2 owner acceptance

1. A toggle appears, holds at its left endpoint through a manual cue, travels left-to-right over a chosen interval, and ends with the same clearance as its start.
2. A spring compresses and rebounds with an editable curve, repeatable at any sampled time.
3. A light path has independently timed reveal and/or a visible element following its start, impact point and endpoint.
4. Parent/child artwork moves as a component without ungrouping, losing relative placement or colliding with unrelated reading areas.
5. Seeking, pausing, editing, snapshots and exported frames evaluate the same animation state. Rejected or cancelled edits leave the accepted artwork unchanged.

## Delivery Boundary

Review/voice-toggle regression checkpoint: `v0.07.83`. At that time Phase 5 was authorized in the same engineering pass; it has since shipped and its owner acceptance is R0.2 in `REMAINING-WORK.md`. The source export is not committed; no raw conversation, inline audio/media or provider credentials are published.
