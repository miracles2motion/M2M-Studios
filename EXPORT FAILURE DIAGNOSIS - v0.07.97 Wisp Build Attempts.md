# Export Failure Diagnosis — v0.07.97 Wisp Build Attempts (2026-12-02)

> **Historical diagnosis:** the salvage fixes below are recorded in later delivery notes. Wisp owner acceptance is R0.5, the 12-beat truncated-provider autonomy fixture is R0.6, and any verified remaining reliability gap maps to R4 in [`REMAINING-WORK.md`](REMAINING-WORK.md).

Owner report: "Twice your previous push failed in this export." The attached
export (`untitled-motion-film.project (7).json`, appVersion v0.07.97, gitSha
a0cb290, exported 2026-12-02T10:24:27Z) was forensically examined. Two prior
exports ((5) v0.07.91, (6) v0.07.94) were compared. This document records what
actually happened, the root causes in code, and the fixes shipped.

## What the owner experienced

Project `proj_mx5z4d8g_d0j2` ("Untitled Motion Film", created as a blank 9:16
canvas). The owner pasted the Wisp replication prompt twice. Both attempts
failed; the final document contains **1 beat, 0 layers** — nothing was ever
applied. The two visible failures:

1. **Attempt 1** — "Duration requirement was not met (32s). No incomplete film
   was applied."
2. **Attempt 2** — "Provider response not applied (output_truncated): the model
   hit its output limit twice, so no partial work was applied."

## Flight-log evidence (5 provider calls, muse-ember-1.0 via meta-ai)

| # | Phase | Finish | Outcome | Root cause |
|---|-------|--------|---------|------------|
| 0 | patch | `length` (16,384 completion tokens) | truncated, discarded | Whole-film response exceeded the output cap |
| 1 | build | stop (7,356 tokens) | **rejected** | Retry emitted a *complete* film but its beat durations did not sum to 32s → hard duration gate rejected everything |
| 2 | patch | stop (15,550 tokens) | **rejected** | Model emitted a layer with `widthPct < 8`; Zod error returned raw to the owner |
| 3 | patch | `length` | truncated, discarded | Whole-film response exceeded the cap again |
| 4 | patch | `length` | truncated, discarded | Second truncation → turn dead-ended with advice to rebuild beat-by-beat manually |

Historical context from the earlier exports: (6) on v0.07.94 shows the same
first truncation, after which the scoped retry **did** commit ("Applied 6 layer
change(s)") — the recovery path works when the retry stays small. (5) on
v0.07.91 committed 26 layer changes in one turn. So the failure mode is not
"the agent never works"; it is specific to **large multi-beat builds whose
single responses exceed the 16K output-token cap**.

## Root causes (code-level)

1. **The truncation retry prompt fights the duration gate.**
   `buildTruncationRetryPrompt` instructs "emit ONLY the first beat … the owner
   will say continue", but the same turn still carries a requested total
   duration (32s). If the model instead emits the whole film slightly off-spec
   (entry 1: complete film, wrong total), `run()` rejects it wholesale:
   `Duration requirement was not met (32s). No incomplete film was applied.`
   Nothing is salvaged.
2. **Auto-continue requires `chunkedRebuild`.** The bounded chunk auto-continue
   shipped in v0.07.95 only engages when `g.chunkedRebuild` is true, which is
   set **only** on the truncation path. When the retry succeeds with a complete
   but duration-mismatched film (entry 1), the turn is already dead — the
   committed-nothing outcome gives auto-continue nothing to continue from.
3. **Single-layer schema violations dead-end the turn with a raw Zod dump.**
   Entry 2: one layer with `widthPct < 8` rejected the entire batch and the
   owner was shown the raw Zod JSON. The self-correction loop exists
   (`corrections < 2`) but the message surfaced after corrections were
   exhausted / not engaged for this path, and no deterministic clamp normalized
   the near-miss value.
4. **Truncation is all-or-nothing.** A response that hits `finish=length` is
   discarded in full (`streamClient` marks `output_truncated`), even if 10 of
   12 beats were complete statements. The compile path has statement-recovery
   machinery (`recoveredStatements`, beat-statement recovery in
   `compileOpenUILangToDoc`) but the rail never attempts recovery on a
   truncated stream — it retries from scratch and can truncate again (entries
   3→4).

## Verdict

**Concerning, and ours to fix — but not data loss.** No project content was
corrupted; the failures are fail-closed (nothing partial was applied), which is
the safe direction. However, the owner's exact acceptance test for Phase 7 (the
Wisp replication prompt) **cannot succeed** through this path today: a 12-beat
film does not fit in one 16K-token response, and the recovery choreography
contradicts itself. This must be fixed before Phase 7 can be accepted, and the
fixes are prerequisites for the Phase 8–10 agent surface.

## Fixes shipped with this diagnosis (same release train)

1. **Salvage on duration mismatch (deterministic, disclosed).** When a complete
   film misses the requested total by more than tolerance, instead of rejecting
   everything: rescale beat durations proportionally to hit the target exactly
   (each beat clamped to 1..30s, largest-remainder rounding to 0.1s), commit,
   and disclose "Duration normalized: beats rescaled from Xs to Ys" in the
   receipt. Voice auto-sync stays disabled per existing behaviour. A film that
   cannot be rescaled within beat bounds is still rejected.
2. **Chunked salvage of truncated streams.** When a response truncates, attempt
   statement-level recovery of complete beats from the partial output
   (existing compiler recovery). If ≥1 complete new beat is recovered, commit
   those beats, mark the build chunked, and let the existing auto-continue
   finish the film (bounded, receipt-disclosed) instead of restarting from
   zero. If nothing is recoverable, fall back to the current scoped retry.
3. **Near-miss numeric normalization.** In the StudioEdit executor, clamp
   layer numeric fields that are within a small epsilon of a schema bound
   (e.g. `widthPct` 7.9 → 8) instead of rejecting the whole batch; disclose the
   clamp in the receipt telemetry (`autoHealed`). Values far outside bounds
   still reject with a human-readable (non-JSON) message.
4. **Human-readable rejection messages.** Zod issue dumps are translated to
   plain language ("Layer 'X': widthPct must be at least 8 (got 6.5)") before
   they can reach the rail card.

Regression tests: `src/__tests__/exportFailureFixes.test.ts` covers the
duration rescale, truncated-stream salvage, numeric clamp, and message
translation against fixtures mirroring entries 1–4 above.

## What is NOT concerning

- No committed content was lost or half-applied in any export examined
  (fail-closed behaviour worked as designed).
- `webCodecsSupported: true`, `webgl2Available: true` in the export
  environment — the video export engine itself was never reached; these were
  agent-turn failures, not render/export failures.
- The mascot brief dealing fired even though the owner said "AI pocket
  assistant" (the regex includes `assistant|agent`); per the owner's Phase 8
  direction this trigger is tightened in Phase 8 (explicit or unmistakably
  character-led requests only).
