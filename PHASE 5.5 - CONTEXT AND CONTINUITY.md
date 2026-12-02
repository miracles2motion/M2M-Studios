# Phase 5.5 - Context, Continuity & Provider Handover

## Scope and Delivery Rule

Owner-raised and owner-approved 2026-12-02 (evidence: `CONTEXT RESEARCH - Agent Continuity
and Provider Handover.md`). Phase 5.5 sits between Phase 5 and Phase 6 (Creative
Intelligence) and owns **durable agent context**: the agent must always know what it is
building, what is finished, what failed before, and must survive owner absence, failure,
and provider switches without scrapping in-progress work.

It starts only after Phase 5 is complete, verified and accepted, and only on the owner's
explicit start signal. The Phase Gate Rule applies in full. It does not include Phase 6
creative machinery (Brief tokens, dealers, judges) — Phase 5.5 builds the continuity those
features will stand on — nor Phase 10's full autonomy loop.

## Problem Statement (proven in repo audit)

- Agent context is rebuilt per turn from the document (good) but conversation memory is
  raw-truncated at 20 turns / 14k chars; older decisions vanish silently.
- The structured flight log (`aiFlightLog`) is written every turn and **never read** by
  the agent; failures teach it nothing across turns.
- No plan/progress state exists outside the storyboard flow: no per-beat status, no
  decision ledger; a returning agent can re-decide or rebuild finished beats.
- Provider switching is manual and unassisted; committed work hands over (context is
  provider-agnostic by construction) but uncommitted intent and failure reasons do not.

## Engineering Checklist

- [ ] **Intent & Progress Ledger** persisted in the project record: goal, beat plan with
      per-beat status (planned / in-progress / done / owner-approved), decisions
      (brand, palette, typography, illustration style; rejected alternatives), open
      questions. Updated deterministically after every committed/rejected turn (plus
      agent-declared plan updates validated by the executor); rendered into turn context
      ahead of raw rail history.
- [ ] **Resume protocol**: at turn start the agent loads ledger → scene snapshot → rail
      digest; "continue" requires it to name the beat it resumes. Executor guard:
      wholesale replacement/rebuild of a `done`/`owner-approved` beat requires owner
      confirmation (same class as destructive-op confirmation); partial scoped edits
      remain free. Beat approval is owner-settable in the UI.
- [ ] **Failure memory**: agent-readable digest of `aiFlightLog` (recent failures:
      operation, validation reason, provider/model, preserved state) injected when the
      current request touches the same beat/operation; when-stuck playbook in the agent
      contract (inspect beat → consult failure digest → smaller scoped edit → ask owner
      with concrete options). Never claim a retry happened that didn't.
- [ ] **Provider handover packet**: single canonical context assembly (ledger + snapshot
      + history digest + design brief) used for every provider; on `provider_rate_limited`
      / timeout-class failures, offer (or, when the owner has enabled it, perform) failover
      to the next configured provider with the identical packet. Receipts record: provider
      switched, point of failure, what resumed. Atomic transactions guarantee no
      half-applied work crosses providers (existing guarantee, now tested end-to-end).
- [ ] **Context budgeting & compaction**: rail older than the live window is distilled
      into ledger decisions (structured note-taking) instead of raw truncation; per-model
      token budgets wired from discovered capability limits; stale tool/inspection results
      cleared before decisions. Compaction preserves decisions and failures verbatim —
      never paraphrases them away (field critique: compaction preserves errors too).
- [ ] **Cross-session durability**: ledger + failure digest persist in IndexedDB with the
      project and travel through export/import (project-scoped, redacted as today).

## Acceptance Criteria

1. **Return-and-continue**: build 3 of 6 planned beats, end session, new session says
   "continue" → agent resumes beat 4 from the ledger, names it, and the diff touches no
   finished beat.
2. **Interrupted build**: provider response dies mid-transaction → document unchanged
   (atomicity), ledger still marks the beat in-progress, next turn resumes that beat
   without owner re-explaining.
3. **Provider handover**: rate-limit provider A mid-project → handover to provider B;
   B's first action continues the pending beat from the packet; receipt records the
   switch, the failure class, and the resume point.
4. **Failure memory**: force a rejected edit; next turn (or after provider switch) the
   agent references the recorded reason unprompted and does not repeat the same invalid
   construction.
5. **Long-project recall**: in a >20-turn project, a decision from turn 3 (e.g. rejected
   palette) is still honored at turn 25 via the ledger, with rail text long truncated.
6. **No false continuity**: receipts never claim work resumed/applied that the diff does
   not show; approved beats are never rebuilt without recorded owner confirmation.

Fixture: "Continuity Lab" scripted project exercising the six scenarios; deterministic
parts (ledger writes, guards, packet assembly) unit-tested; provider parts tested with
mocked transports incl. a 429 failover chain. Full verification + production build, then
one acceptance handoff.
