# Export failure diagnosis 4 — v0.08.06 “Motion Craft Film”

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
