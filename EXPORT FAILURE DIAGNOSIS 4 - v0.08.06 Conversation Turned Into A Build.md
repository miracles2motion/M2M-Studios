# Export failure diagnosis 4 — v0.08.06 “Motion Craft Film”

> **Historical diagnosis:** the conversation-gate and provider-error defects below were fixed in later releases; the plan-first/autonomy acceptance replay is R0.6 and any verified remaining agent-reliability gap maps to R4. This report is evidence, not a separate open backlog.

## What the owner did

The owner opened a blank 9:16 project and wrote conversational messages only:

- “Hello”
- “He”
- “Hey”
- “I didn't ask for anything I only said hey?”
- “So you don't know how to have a conversation?”

No film, edit, storyboard, or build was requested.

## What the system did

- The greeting attempts were sent down the provider build path anyway.
- Two attempts failed at the provider (rate limit, then upstream unavailable). The chat card for those failures exposed provider error detail instead of plain language.
- A later “Hey” attempt committed a one-beat film (“Motion Craft Film”, 5 layers) with music and voiceover enabled.
- When the owner objected, the follow-up turns were again treated as edits: the model rewrote the beat’s voiceover line with its own chat apology, and the app auto-synthesized that apology as the film’s narration.
- The final exported beat literally narrates: “You are completely right. I jumped straight to building when you just wanted to talk. What's on your mind?”

## Root cause

There was no deterministic conversation gate. The system prompt said to reply naturally to questions, but every free-text message still entered the provider/edit pipeline, and any returned stage action was eligible to commit. The model’s chat text could therefore become film content, including voiceover.

A second defect let provider failure cards reach chat with technical provider detail still attached.

## Fix shipped in v0.08.08

- Deterministic conversation gate before provider turns: greetings, thanks, small talk, “just talk” requests, and meta-conversation about the assistant are answered locally. No provider call, no Creative Brief draft, no canvas change, no voice synthesis.
- Safety net inside the provider path: if a conversation-only prompt somehow reaches a provider and the provider returns a stage/storyboard/directions action, the action is suppressed and the turn ends as reply-only with the document unchanged.
- System-prompt boundary: chat replies/apologies must never be copied into a project title, layer text, or voiceover line.
- Chat hygiene: provider failures are rendered as plain language only. Technical detail remains in the flight log for diagnosis.

## Regression coverage

`ownerFacingRail.test.ts` now covers the exact export-12 phrases (“Hey”, “I didn't ask for anything I only said hey?”, “So you don't know how to have a conversation?”), confirms real make/change requests are not swallowed by the gate, checks the wiring/safety net, and confirms provider codes/nested error bodies never reach chat.

## Addendum — the follow-up export (v0.08.07): a real build request, rejected twice

The owner then gave a clear build order — “in 6 beats explain what an API is to a complete beginner” — twice. Both attempts died with technical rejections in chat. Replaying all six provider flights locally showed a chain of system defects, not a bad prompt:

1. **The planned beat-by-beat build contradicted itself.** It instructed the model to emit only beat 1, then handed the compiler the final count — so the correct first chunk was rejected: “Expected 6 complete beats; received 1.”
2. **Correction rounds made it worse.** They demanded the complete corrected film, pushing a weaker model into an all-at-once retry.
3. **One invented enum value killed whole films.** `vectorPrimitive: "hexagon"` (and subject nouns like `"restaurant"`) rejected six otherwise complete beats.
4. **Dropped backslashes killed whole films.** Options strings with `\"colorTone":"custom\"` made the parser read extra StudioEdit arguments (“StudioEdit takes 3 arg(s), got 6”).

### Fixes (same release)

- Chunked turns compile **without** the final beat-count gate; the auto-continue loop owns completeness. Correction prompts for chunked builds now ask only for the corrected current beat.
- Layer dialect healing maps invented primitives to canonical ones (`hexagon` → `polygon`; subject nouns → `roundedRectangle`) and invented `layerRole` values to canonical roles — one near-miss field no longer discards a film.
- EditBatch string-escape healing: each StudioEdit options payload is located structurally and bare quotes inside it are escaped before parsing.
- A committed chunk that changes layers counts as progress toward the beat target, so beat-1-in-place chunks still auto-continue.

All six replayed flights from the follow-up export now compile (1-beat first chunks commit and continue; the full 6-beat attempts compile whole). Regression coverage: `agentDialectRegression.test.ts` (primitive/role healing, dropped-backslash compile) and `ownerFacingRail.test.ts` (chunk compile gate).
