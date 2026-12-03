> **Research status:** this is a historical design/research note; its repo findings describe the pre-v0.07.90 state. Phase 5.5 shipped in v0.07.90 and its six in-product scenarios are the R0.3 owner gate in [`REMAINING-WORK.md`](REMAINING-WORK.md). Residual agent-context/autonomy improvements map to R4 only if a current-baseline audit finds a gap. Current provider behavior follows the no-silent-switch rule in `IMPLEMENTATION PLAN - Plan-First Beat-by-Beat Building.md` §7: a failed turn stops; retry stays on the same model; changing providers is an explicit owner action. The handover packet is copy/paste continuity, not automatic failover.

# Context Research — Agent Continuity, Failure Recovery and Provider Handover

## Historical Approval and Scope Record

Owner-requested research, 2026-12-02. The owner identified gaps in failure context, in-progress
beat recovery, and provider handover. The recorded decision was to add Phase 5.5 — Context,
Continuity & Provider Handover — between Phase 5 and Phase 6. Its original sequence required
Phase 5 acceptance and an explicit start signal; Phase 5.5 later shipped in v0.07.90.
Current owner acceptance is R0.3; current phase ownership and any residual work are listed in
[`REMAINING-WORK.md`](REMAINING-WORK.md). Specification: `PHASE 5.5 - CONTEXT AND CONTINUITY.md`.

## Part 1 — Historical Repo Proof: What the Agent Saw at the Time

Every agent turn rebuilds context from the persisted project record. Nothing conversational
is held server-side; the document is the memory. Verified in source:

| Context piece | Observed at audit time (repo proof) | Limit then observed |
| --- | --- | --- |
| Document state | `buildSceneAwarenessSnapshot` (`src/ai/coDirectorBrain.ts:58`): full structured doc — all beats listed, but detailed layer properties only for the selected/requested beats; other beats are id/kind/name only | Agent must explicitly inspect to see other beats in detail |
| Conversation | `formatRecentRailHistory` (`coDirectorBrain.ts:77`): last **20 turns**, 14,000-char budget, entries truncated at 3,500 chars | Older decisions silently fall off — no summarization, raw truncation |
| Approved plan | Blueprint summary injected when a storyboard was approved (`formatRecentRailHistory` header) | Only exists for the storyboard flow; free-form builds have **no plan artifact at all** |
| Failure record | `aiFlightLog` persisted per project (`src/types/motionDoc.ts:1263`), full attempt telemetry | **Written, never read by the agent.** Diagnostics for the owner/export only |
| In-turn recovery | Self-correction loop (v0.07.85): exact validation reason fed back, ≤2 retries; inspection rounds | Lives and dies inside one turn |
| Provider identity | BYOK profiles + persisted active provider (`src/store/studioStore.ts`, `BYOK_ACTIVE_PROVIDER_V2`) | Manual switch only |
| Rate limits | Proxy maps HTTP 429 → `provider_rate_limited` (`api/ai/[...path].js:92`); stream budgets 90s progress / 240s total (`src/ai/streamClient.ts:3`) | Turn fails; **no automatic failover, no retry on another provider** |

### The owner's three scenarios, answered against the code

1. **"Where does the agent look when there's a failure or it doesn't know what to do?"**
   Within a turn: the validation reason (self-correction) and beat inspection. Across turns:
   only the rail text (its own previous receipts, ≤20 turns). The structured flight log —
   which records exactly what failed, why, on which provider — is never surfaced to the
   agent. There is no failure playbook and no "what did I already try" memory beyond prose.

2. **"What stops the agent scrapping an ongoing beat when the owner returns?"**
   Partially protected by accident, not by design: the document persists (IndexedDB), so
   committed beats survive; EditBatch transactions are atomic, so an interrupted turn
   applies nothing. **But** nothing records *intent or progress*: no per-beat status
   (planned / in-progress / done / owner-approved), no decision ledger (palette chosen,
   alternatives rejected, style locked). A returning agent re-derives everything from the
   document alone within a 20-turn prose window — and a free-form build has no blueprint
   to check against. Rebuilding or re-deciding finished work is prevented only by prompt
   manners, locks the owner set manually, and preservation rules — not by state.

3. **"Rate limit on provider A → switch to B: how does B see the work?"**
   Better than feared, worse than designed. Because context is rebuilt from the project
   record, provider B receives the same document snapshot, rail history and blueprint —
   **committed work hands over cleanly, and this is provider-agnostic by construction.**
   What B does *not* get: the uncommitted transaction A died holding (by design — nothing
   was applied), what A was *trying* to do, A's failure reason in structured form, or any
   marker of which beat was mid-flight. The switch itself is manual: the owner must notice
   the failure, change provider in settings, and re-ask — hoping B infers the thread.

## Part 2 — External Research (what the field does)

- **Anthropic, "Effective context engineering for AI agents"** — the canonical playbook:
  *compaction* (summarize near the window limit, preserve decisions, discard raw tool
  output), *structured note-taking* (persistent notes outside the window — a NOTES.md /
  to-do the agent maintains and reloads), just-in-time retrieval, and "the smallest set of
  high-signal tokens." Context editing + memory measured +39% on long-horizon evaluation.
  https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- **Anthropic, "Scaling Managed Agents"** — decouple brain / hands / **session**: the
  session log lives outside the harness, so a fresh harness (or brain) calls
  `wake(sessionId)`, re-reads the event log and resumes. "Many brains, many hands" —
  provider swap is safe precisely because state is external. This is the architectural
  proof for our handover design. https://www.anthropic.com/engineering/managed-agents
- **LangGraph memory & checkpointing** — production pattern: thread-scoped checkpoints
  persisted after every step (resume exactly where execution paused, across restarts),
  plus long-term memory typed as *semantic* (facts), *episodic* (past actions),
  *procedural* (rules). Maps 1:1 onto our needs: doc = state, flight log = episodic,
  Creative Brief/rules = procedural, ledger = semantic.
  https://docs.langchain.com/oss/python/langgraph/memory
- **Practitioner consensus (SCRUB, reliability playbooks)** — compaction preserves errors
  as faithfully as facts; prefer structured handoffs and explicit state over raw
  summarization; trigger context management proactively, not at 95% desperation.
  https://www.digitalapplied.com/blog/context-engineering-agent-reliability-playbook-2026

Field verdict: durable **external state + structured notes + checkpointed progress +
harness-agnostic session** is the pattern the research recommended. Raw chat-history-only
memory was the observed anti-pattern beyond 20 turns before Phase 5.5 shipped.

## Part 3 — Phase 5.5 Specification (summary; delivery is recorded in the phase doc)

1. **Intent & Progress Ledger** — persisted per project: goal, per-beat status
   (planned/in-progress/done/owner-approved), decisions (brand, palette, style, rejected
   alternatives), open questions. Written after every committed turn; read at turn start.
2. **Resume protocol** — "continue" means: load ledger → state which beat resumes → never
   rebuild a done/approved beat unasked (executor guard: wholesale replacement of an
   owner-approved beat needs confirmation, like destructive ops today).
3. **Failure memory** — agent-readable digest of `aiFlightLog` (last failures: operation,
   reason, provider, what was preserved) injected when relevant, plus a when-stuck playbook
   (inspect → read failure digest → smaller scoped edit → ask owner with options).
4. **Provider handover packet** — one canonical, provider-agnostic context packet
   (ledger + snapshot + history digest + brief) that the owner can copy into a provider
   session they choose. Rate-limit/timeout failures stop the turn; same-model retry or
   provider-settings changes require an explicit owner action. Automatic cross-provider
   failover in the original v0.07.90 design was later removed by the no-silent-switch law.
   Atomicity prevents half-applied work from crossing sessions.
5. **Context budgeting & compaction** — structured note-taking replaces raw truncation:
   rail beyond the window is distilled into ledger decisions; per-model token budgets from
   discovered capability limits; tool-result clearing.
6. **Cross-session durability** — ledger + failure digest live in the project record
   (IndexedDB) and travel with project export/import.

## Link Register (this research)

| Link | Used for |
| --- | --- |
| https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents | Compaction, structured note-taking, just-in-time retrieval |
| https://www.anthropic.com/engineering/managed-agents | Brain/hands/session decoupling; wake(sessionId) resume; provider-swap safety |
| https://docs.langchain.com/oss/python/langgraph/memory | Checkpointing; semantic/episodic/procedural memory types |
| https://theneuralbase.com/agent-patterns/learn/advanced/conversation-resumption/ | Checkpoint resume mechanics (after-step, not mid-step) |
| https://theneuralbase.com/ai-agents-fundamentals/learn/advanced/session-persistence/ | Session persistence options/tradeoffs |
| https://www.digitalapplied.com/blog/context-engineering-agent-reliability-playbook-2026 | Failure modes ↔ levers (write/select/compress/isolate) |
| https://www.agenticbrew.ai/news/66f03dbd-e152-4744-a34b-ee4fe3dbe220/ai-agent-context-and-memory-engineering-techniques | Practitioner critique: compaction preserves errors; structured handoffs preferred |
| https://agent-master-handbook.vercel.app/en/curated/entries/anthropic-context-engineering/ | Secondary summary of the Anthropic playbook |

Repo evidence: `src/ai/coDirectorBrain.ts:58,77,85`, `src/types/motionDoc.ts:1172,1254,1263`,
`src/store/studioStore.ts` (BYOK profiles/active provider), `src/ai/streamClient.ts:3`,
`api/ai/[...path].js:92`, `src/rail/AgentRailPanel.tsx` (turn loop, self-correction).
