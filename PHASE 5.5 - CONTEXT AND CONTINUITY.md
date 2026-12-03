# Phase 5.5 - Context, Continuity & Provider Handover

> **Current status:** Phase 5.5 shipped in v0.07.90 with deterministic tests; the six in-product scenarios remain the R0.3 owner-acceptance gate in [`REMAINING-WORK.md`](REMAINING-WORK.md). The no-silent-provider-switch rule is current. This historical phase label does not authorize or imply any future provider switching.

## Original Scope and Delivery Rule (historical numbering)

Owner-raised and owner-approved 2026-12-02 (evidence: `CONTEXT RESEARCH - Agent Continuity
and Provider Handover.md`). Phase 5.5 was placed between Phase 5 and Phase 6 (Creative
Intelligence) and owned **durable agent context**: the agent must know what it is building,
what is finished, what failed before, and survive owner absence/failure without scrapping
in-progress work.

The original sequence required Phase 5 to be complete, verified and accepted, plus the
owner's explicit start signal. That work later shipped; current owner replay is R0.3. The
old Phase 6/10 boundaries are superseded by R4 for residual creative/agent-context work
and R7 for longer-term platform operations. The Phase Gate Rule still applies.

## Problem Statement (historical findings; implementation below is recorded as shipped)

- Agent context is rebuilt per turn from the document (good) but conversation memory is
  raw-truncated at 20 turns / 14k chars; older decisions vanish silently.
- The structured flight log (`aiFlightLog`) is written every turn and **never read** by
  the agent; failures teach it nothing across turns.
- No plan/progress state exists outside the storyboard flow: no per-beat status, no
  decision ledger; a returning agent can re-decide or rebuild finished beats.
- Provider switching is manual and unassisted; committed work hands over (context is
  provider-agnostic by construction) but uncommitted intent and failure reasons do not.

## Engineering Checklist

- [x] **Intent & Progress Ledger** — `intentLedgerSchema` on the project record (`src/types/motionDoc.ts`); rendered into every turn by `formatIntentLedger` ahead of rail history; auto-synced after committed turns (`syncIntentAfterCommit`), seeded on plan approval, decisions captured from explicit owner markers. (v0.07.90) persisted in the project record: goal, beat plan with
      per-beat status (planned / in-progress / done / owner-approved), decisions
      (brand, palette, typography, illustration style; rejected alternatives), open
      questions. Updated deterministically after every committed/rejected turn (plus
      agent-declared plan updates validated by the executor); rendered into turn context
      ahead of raw rail history.
- [x] **Resume protocol** — `resumeTarget` + RESUME PROTOCOL prompt block names the resumed beat; `guardFinishedBeats` holds wholesale rebuilds of done/owner-approved beats as confirmable proposals (scoped edits free, override words unblock); beat status is owner-settable via TimelineDock chips. (v0.07.90): at turn start the agent loads ledger → scene snapshot → rail
      digest; "continue" requires it to name the beat it resumes. Executor guard:
      wholesale replacement/rebuild of a `done`/`owner-approved` beat requires owner
      confirmation (same class as destructive-op confirmation); partial scoped edits
      remain free. Beat approval is owner-settable in the UI.
- [x] **Failure memory** — `buildFailureDigest` distills `aiFlightLog` (construction, reason, frequency, recovery) into the prompt with the when-stuck playbook (inspect → digest → smaller scoped edit → ask with options). (v0.07.90): agent-readable digest of `aiFlightLog` (recent failures:
      operation, validation reason, provider/model, preserved state) injected when the
      current request touches the same beat/operation; when-stuck playbook in the agent
      contract (inspect beat → consult failure digest → smaller scoped edit → ask owner
      with concrete options). Never claim a retry happened that didn't.
- [x] **Provider handover packet** — `buildHandoverPacket` (ledger + snapshot + history digest + brief) and the AI-rail Handover button provide a canonical packet the owner can copy into a provider session they choose. The v0.07.90 automatic cross-provider failover behavior is superseded: after a provider failure, the turn stops; retrying uses the same model, and changing providers requires an explicit owner action in settings. No receipt claims a switch unless the owner made one. Atomic transactions prevent half-applied work from crossing sessions. This matches the no-silent-provider-switch rule in `IMPLEMENTATION PLAN - Plan-First Beat-by-Beat Building.md` §7.
- [x] **Context budgeting & compaction** — `summarizeRailHistory` replaces raw 20-turn/14k truncation: approvals and explicit decisions preserved as digest lines, recent turns verbatim within budget, older turns compacted (count disclosed by construction in the digest header). (v0.07.90): rail older than the live window is distilled
      into ledger decisions (structured note-taking) instead of raw truncation; per-model
      token budgets wired from discovered capability limits; stale tool/inspection results
      cleared before decisions. Compaction preserves decisions and failures verbatim —
      never paraphrases them away (field critique: compaction preserves errors too).
- [x] **Cross-session durability** — ledger persists in IndexedDB (`db.ts` sanitize with schema validation), travels through export/import (`projectJson.ts`), older records filled read-side via `ensureIntentLedger`. (v0.07.90): ledger + failure digest persist in IndexedDB with the
      project and travel through export/import (project-scoped, redacted as today).

## Acceptance Criteria

1. **Return-and-continue**: build 3 of 6 planned beats, end session, new session says
   "continue" → agent resumes beat 4 from the ledger, names it, and the diff touches no
   finished beat.
2. **Interrupted build**: provider response dies mid-transaction → document unchanged
   (atomicity), ledger still marks the beat in-progress, next turn resumes that beat
   without owner re-explaining.
3. **Owner-directed provider handover**: rate-limit provider A mid-project; the turn
   stops without changing the active provider. The owner explicitly chooses provider B
   and supplies the copied handover packet; B's first action continues the pending beat,
   and the receipt records only the actual owner-directed change, failure class and resume point.
4. **Failure memory**: force a rejected edit; next turn (or after provider switch) the
   agent references the recorded reason unprompted and does not repeat the same invalid
   construction.
5. **Long-project recall**: in a >20-turn project, a decision from turn 3 (e.g. rejected
   palette) is still honored at turn 25 via the ledger, with rail text long truncated.
6. **No false continuity**: receipts never claim work resumed/applied that the diff does
   not show; approved beats are never rebuilt without recorded owner confirmation.

Fixture: "Continuity Lab" scripted project exercising the six scenarios; deterministic
parts (ledger writes, guards, packet assembly) are unit-tested. Automatic cross-provider
failover is not current policy; the manual owner-directed handover and remaining
continuity scenarios are part of the final acceptance handoff.

## Engineering Completion Record (v0.07.90)

Implemented and verified: `src/ai/continuity.ts` (pure core), store actions, prompt/rail wiring, TimelineDock status chips, Continuity Lab fixture (QA 100/100), and `src/__tests__/phase55Continuity.test.ts` (11 deterministic-layer tests). The earlier v0.07.90 notes about automatic 429 failover are superseded by the no-silent-switch policy. Owner acceptance of all six in-product scenarios is R0.3.
