# Export Failure Diagnosis 3 — v0.08.03 Lamp Homage Attempts (2026-12-02)

> **Historical diagnosis:** this document records pre-v0.08.04 failures and fixes. Owner acceptance of the lamp/motion scenarios is R0.2; residual provider/truncation recovery gaps map to R4 and the Wisp/12-beat replays to R0.5/R0.6. Any references to failover are historical; the current provider change is always owner-directed.

Subject: `untitled-motion-film.project (10).json` — appVersion **v0.08.03**,
the Pixar-lamp homage prompt, all five flights on **Meta muse-ember-1.0**.
Result: **1 beat, 0 layers. Nothing applied.** The owner reports no
successful generation across the last several releases; this document is the
third consecutive forensic record, and the pattern matters more than any
single entry: each attempt now travels further before dying, but the
provider+contract combination still produces zero commits.

## Entry-by-entry

### Entry 0 — complete 8-beat build, REJECTED (16,144 tokens, finish stop)
The model did the creative work well: patchProject (16:9, music), patchBeat,
6 createBeats, setRig desk-lamp per beat, setRigPose per beat, motion
keyframes for the finale. It died on ONE op class: `setRigPose` targeted
`"beat-1-rig-anchor"` — a guessed id. The generated anchor is
`beat-1-rig-desk-lamp-root`. The executor demanded the exact id and rejected
the entire 21.9k-char batch. **Root cause F9:** the anchor-id contract was
never taught and never healed.

### Entries 1 + 4 — truncated EditBatches (16,384 tokens each, finish length)
Both carried complete work (patchProject + patchBeat + several createBeats)
before the cut. The F2 salvager only understood MotionVideo programs, so
zero statements were recovered from either response. The scoped retry
(entry 4) burned the same budget the same way. **Root cause F10:** no
EditBatch truncation salvage. Note also the token economics: ~5.8k visible
characters against 16,384 completion tokens — this provider burns most of
its budget invisibly, so every response is a truncation candidate.

### Entry 2 — invisible burn, failover fired, still Meta
Zero visible text at the cap (v0.08.01 F6 handled it). Failover engaged but
the only other configured endpoint resolved back to the same provider
family; the flight log also mislabeled the attempt's provider because `log()`
read the turn's stale closures. **Root cause F12** (log fidelity only).

### Entry 3 — REJECTED, malformed JSON (finish stop)
`patchProject` options ended `...}}` and the model stapled
`,"expectedBeatCount":9}` after the closing brace ("Extra data" at parse).
The F4 healer covered quotes/commas/truncation but not a valid object with a
junk tail. **Root cause F11.**

## Fixes shipped (v0.08.04)

- **F9** — `setRigPose` resolves a missed target to the beat's rig anchor
  (beat named in the id → that beat's anchor; owner beat of a named part;
  else document-unique anchor). The brain prompt now teaches the exact
  anchor-id convention (`<beat>-rig-<rigId>-root`).
- **F10** — EditBatch truncation salvage: `extractCompleteEditStatements`
  (paren-balanced, string-aware) + `buildSalvageBatchCode`; the rail salvages
  either dialect, commits growth (beats or layers), marks the build chunked,
  and the auto-continue finishes the film.
- **F11** — `parseStudioEditOptions` falls back to the first balanced JSON
  object (`jsonBalancedPrefix`) when a stapled tail defeats strict parsing.
- **F12** — flight log records the live (post-failover) provider/model.

Tests: `src/__tests__/exportFailure3Fixes.test.ts` replays entries 0/1/3.

## The honest systemic note

Three exports in a row, the proximate causes were all in our contract's
brittleness — and each fix moved the failure one stage later. The remaining
structural risk is the provider itself: muse-ember-1.0 spends ~2/3 of its
16k output budget invisibly and writes very large batches. With F9–F11 the
expected behaviour on this exact prompt becomes: entry 0 commits outright;
had it truncated, its complete beats would have committed and continued.
At that snapshot, frontier-class models (or beat-by-beat requests) were the
reliable path for 8+-beat single-shot builds; subsequent plan-first behavior
makes the app own one-beat scope. The current acceptance path is R0.2/R0.5/R0.6,
and any verified provider/turn gap maps to R4. The owner selects the provider/model.
