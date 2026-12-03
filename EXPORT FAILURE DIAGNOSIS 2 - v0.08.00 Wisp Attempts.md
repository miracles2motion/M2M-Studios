# Export Failure Diagnosis 2 — v0.08.00 Wisp Attempts (2026-12-02)

> **Historical diagnosis:** the failures and fixes below describe v0.08.00. Wisp end-to-end acceptance is R0.5 and the 12-beat truncation/autonomy fixture is R0.6; remaining provider/turn reliability gaps map to R4. Current provider/model changes are owner-directed only—the older automatic-failover suggestion below is superseded by the no-silent-switch rule.

Owner direction: "go through all this, detail everything and fix everything."
Subject: `untitled-motion-film.project (9).json` — appVersion **v0.08.00**,
gitSha 0d82d2e, project `proj_mx60hvdb_u08d`, exported 2026-12-02T10:59:41Z.
The owner also explored the new **Characters tab** (8 mobile tab switches to
`characters`), switched providers mid-session, and re-ran the Wisp prompt.

Final state: **1 beat, 0 layers. Nothing applied.** Five provider calls, two
owner attempts. This document details every failure, its root cause in code,
and the fix shipped for each.

## Timeline (from uiInteractionLog + aiFlightLog)

1. Blank **9:16** project created (the prompt asks 16:9; the film patches
   would have corrected this — none committed).
2. Owner browses Characters / Look / Camera / Format tabs, opens the provider
   modal, attempts the prompt on **Gemini Flash Lite** (attempt A), then
   switches to **Meta muse-ember-1.0** (attempt B) and retries.

## Entry-by-entry findings

### Entry 0 — Gemini, `createFilm`, REJECTED (3,684 tokens, finish STOP)
The model emitted a complete 12-beat `createFilm`, but its options JSON
contains a doubled-quote typo: `"text":"Call yours Captain",""fontSizeMu":4.2`.
The compiler does a strict `JSON.parse(String(edit.props.options))`, which
throws `Expected ':' after property name in JSON at position 2834`. The whole
film — otherwise valid — was discarded for one stray quote. The self-correction
loop never engaged because the turn was pre-empted by entry 1's retry
(the owner's second submit started a new generation).
**Root cause F4:** no tolerant parsing/healing for StudioEdit options JSON.

### Entry 1 — Gemini, REJECTED by provider (503 high demand)
`Provider response not applied (503)`. The outcome carried `httpStatus 200`
(proxy-wrapped) with error code `"503"`. `isRetryableProviderError` only
matches httpStatus ≥500 or codes matching /rate|limit|timeout|overloaded/ —
a numeric-string code `"503"` matches neither, so the existing provider
failover never fired even though another configured provider existed.
**Root cause F5:** failover predicate misses proxy-wrapped 5xx codes and
"high demand / try again later" messages.

### Entry 2 — Meta muse-ember, TRUNCATED with EMPTY raw output
`finish=length`, `completionTokens=16384` (the cap), `streamChunks=0`,
`ttftMs=null`, total 34.3s — and `rawModelOutput` is **empty**. Pattern check
across all owner exports (5)–(9): every `length` finish at the token cap has
empty or near-empty visible text. The provider burned the entire budget
without delivering visible content (hidden-reasoning burn and/or content the
proxy shape drops); either way the rail's truncation handling cannot tell
"long film, cut off" from "budget burned invisibly", and both get the same
blind retry. The scoped retry did engage (v0.07.98 F2/fallback path).
**Root cause F6:** no invisible-burn detection or failover for empty-text
truncations.

### Entry 3 — Meta (scoped retry), REJECTED: `Unsupported property: cameraPreset`
The scoped retry emitted beat-level flat camera keys:
`"cameraPreset":"frontClean","cameraMove":"pushIn","focalLengthMm":35`.
`normalizeBeatDialect` maps `name`/roles/durations and *nested* `camera`
objects, but not flat camera keys, so `parsePatch` rejected the strict
unknown key. The correction loop engaged…
**Root cause F7:** beat dialect does not normalize flat camera keys (a
predictable model dialect).

### Entry 4 — Meta (correction round), REJECTED at the duration gate
…but the correction round inherited the **scoped first-part instruction**
(`buildTruncationRetryPrompt` stays active while `truncationRetried` is set),
so the model "corrected" the beat fields and emitted only a beat-1 patch.
The compiled doc totalled 3s of 32s on a single beat; the F1 rescale is
mathematically impossible (1 beat ≤ 30s), so the turn died on the message
the owner saw. The auto-continue never fired because the chunk committed
nothing.
**Root cause F8:** choreography — the scoped instruction leaks into
correction rounds; the duration gate treats a *partial chunk* as a failed
complete film instead of committing it and continuing.

### Cross-cutting findings

- **Brief mascot name is "Untitled"** — `dealBriefMascot` takes the first
  capitalized word of the doc title ("Untitled Motion Film"). Cosmetic but
  it feeds the prompt. (The brief dealt a mascot at all because the owner's
  prompt explicitly says "Use the dealt mascot" — that part is per the new
  casting rule and correct.)
- **`customColor` dialect**: entries 0/1 used
  `{"colorTone":"custom","customHex":"#1A2E35"}` / `"colorHex"`;
  `unwrapColorString` only knows `color|hex|value`, so colors were silently
  dropped (text fell back to palette). Degradation, not rejection — but a
  needless quality loss.
- **No parity/safety incident**: every failure was fail-closed; the project
  is intact; Characters tab events record normally; the 9:16→16:9 correction
  the models attempted was legitimate and would have applied.
- The Gemini attempt proves the F1 rescale was never reached on entry 0:
  the JSON died first.

## Fixes shipped (this release)

- **F4 Tolerant options parsing** (`parseStudioEditOptions` in
  `studioEdits.ts`, used by the OpenUI compiler): strict parse first; on
  failure, heal doubled quotes and truncated-EOF options, then re-parse;
  healed batches are disclosed in telemetry (`autoHealed`). Still rejects
  genuinely unparseable options.
- **F5 Failover parity**: `isRetryableProviderError` now matches numeric
  5xx codes, 429, and /high demand|try again later|temporarily/ messages.
- **F6 Invisible-burn handling**: an `output_truncated` outcome with empty
  visible text and ≥8k completion tokens is failover-eligible; the rail tries
  the next configured provider once before the scoped retry, and the flight
  log message says the budget was burned without visible content.
- **F7 Beat dialect**: `normalizeBeatDialect` maps flat `cameraPreset`,
  `cameraMove`, `cameraZoom`, `focalLengthMm`, `cameraPitch`/`cameraYaw`
  into the canonical `camera` object; `unwrapColorString` also accepts
  `customHex`/`colorHex`.
- **F8 Choreography**: correction/inspection rounds no longer inherit the
  scoped first-part instruction (they re-emit the complete corrected batch);
  a new duration decision (`decideDurationAction`): a partial chunk (chunked
  build, or total < 75% of target) is **committed and continued**, a complete
  film is rescaled, only a complete-but-unrescalable film is rejected.
  Auto-continue also fires when the beat count did not grow but committed
  duration is still short of the target; continuation instructions carry the
  remaining seconds and target beat count.
- **Brief**: mascot name never derives from "Untitled" titles (falls back to
  "Buddy").
- **Prompts**: brain now forbids flat camera keys explicitly and tells the
  model options strings must be strict JSON (no doubled quotes / trailing
  commas) and that multi-part builds will be continued automatically.

Tests: `src/__tests__/exportFailure2Fixes.test.ts` replays entries 0–4
against fixtures mirroring the raw outputs above (doubled quote, flat camera
keys, customHex, 503 predicate, duration-decision matrix incl. the entry-4
case, scoped-instruction scoping).

## Residual provider limits at the v0.08.00 snapshot

Provider-side 503s and reasoning-burn are provider behaviors; the v0.08.01
patch train added salvage/continuation but could not guarantee a response. Its
automatic-failover recommendation is superseded: the current rule stops on
failure and lets the owner choose a provider/model. Re-test the 12-beat case
through the current rail path at R0.6; any verified transport/continuation gap
belongs to R4. A stronger configured model may still be faster for long builds,
but phase assignment does not recommend or switch models on the owner's behalf.
