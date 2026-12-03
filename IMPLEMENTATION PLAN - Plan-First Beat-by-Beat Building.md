# IMPLEMENTATION PLAN — Plan-First, Beat-by-Beat Building

> Owner directive, 2026-12-02: *"The agent is not supposed to jump into building.
> It maps out a plan… The user has to approve or reject or revise or overwrite
> the plan… Once approved, the agent works on the first beat only… Manual is
> default… In automatic it runs one beat at a time… IT DOESN'T DESIGN 6 BEATS
> OR 100 BEATS AT A SINGLE TURN… The app holds the plan, not the agent."*
>
> Status: **CONFIRMED by the owner 2026-12-02 and IMPLEMENTED (v0.08.10).**
> Owner decisions recorded: plan always shown first, no exceptions (even
> "just build it"); small edits to an existing film need no plan; when the
> model builds ahead anyway, the app applies only the current beat and
> discards the rest ("it should only work on one beat at a time").
> Implementation record: §13. The plan-first/one-beat behavior is shipped; replay its owner scenarios in R0.6 of [`REMAINING-WORK.md`](REMAINING-WORK.md). This document is a behavior/acceptance specification, not new implementation authorization.

---

## 1. Why this exists — evidence from the owner's own exports (2026-12-02)

Three exhibits from `untitled-motion-film.project (11).json` and
`what-is-an-api-for-complete-beginners.project.json`, both exported from the
current release **after** the beat-by-beat and reliability fixes shipped:

**E1 — The whole film still landed in one turn.** The API explainer committed
*"Applied 61 layer change(s)"* in a single atomic turn (all 5 beats at once,
8,651 completion tokens). The prompt didn't state a beat count, so the
beat-by-beat path never engaged. Two provider attempts took **~150 seconds**
(TTFT 46s + 28s); the first was rejected (`Unsupported property: ink` — a
dialect slip), the second built everything at once. Every layer in the film
has `z = 0` (stacking left to array order). This is the "builds 6 beats at
once" the owner keeps reporting — it never actually stopped; it was only
*requested* not to happen, on one code path, when a beat count was stated.

**E2 — The 6-beat ask still died, and the model was switched mid-session.**
Flight log for *"In 6 beats explain what an API is to a complete beginner"*:
attempt 1 (Gemini Flash Lite) correctly emitted **1 beat** — and was rejected
with *"Expected 6 complete beats; received 1."* Root cause found in code:
`motionStageLibrary.ts` falls back to the **model's own declared**
`expectedBeatCount` (`EditBatch(..., 6)`) when the app passes none for a
chunked build. The v0.08.08 fix nulled the app-side value; the model-side
fallback silently reinstated the gate. Attempt 2 then ran **64 seconds with
zero streamed chunks** until the owner cancelled. Separately, the interaction
log records `byok_provider_failover` **NVIDIA → Gemini** — the app switched
the owner's provider/model on its own (a leftover from an earlier retryable
failure silently persists as the active provider). The owner never asked for
this. **Model switching without the owner's instruction is hereby banned**
(see §7).

**E3 — "Hey" still cost a provider call.** The greeting turn shows a full
provider flight (NVIDIA, TTFT 15.7s, ~17s total) answered by suppression
downstream instead of the local gate — whether a stale tab or a gap in the
gate's placement, a greeting must be answered locally, structurally, in zero
network time (see §8).

Conclusion the owner already reached: instruction-level chunking ("please
emit only beat 1") is a request, not a constraint. Weak models ignore it,
correction paths bypass it, and unstated beat counts skip it entirely.
**Enforcement must live in the app, not in the prompt.** That is what this
plan builds.

---

## 2. The product law (non-negotiable rules)

1. **Plan first, always.** Any request to create or rebuild a film (or a
   multi-beat section) produces an **Implementation Plan** and nothing else.
   No canvas mutation, no beats, no voice synthesis before approval.
2. **The app holds the plan.** The plan is a first-class, persisted artifact
   of the project (not chat text, not model memory). The agent reads it; the
   agent never edits it on its own authority.
3. **Four owner actions on a plan:** **Approve** · **Reject** · **Revise**
   (notes → agent revises the plan only) · **Overwrite** (owner pastes their
   own plan; the app structures it into plan beats and shows it back for
   approval). Nothing builds from an unapproved or owner-overwritten-but-
   unconfirmed plan.
4. **One beat per turn — enforced by the app.** After approval, the agent
   builds exactly the current plan beat. If a model emits more, the app
   applies only the current beat's work and discards the rest (disclosed in
   plain language). The canvas selects the beat being built so the owner
   watches it appear, then the next.
5. **Manual is the default mode.** After each beat completes, building
   **halts**. The agent asks if the owner is satisfied; the owner may chat
   and request edits to that beat for as long as they like. Building never
   advances until the owner says continue — then the beat is ticked done and
   the next beat starts.
6. **Automatic mode runs the plan without halts** — still strictly one beat
   per turn, canvas following — from first beat to last.
7. **Plan changes halt everything, in both modes.** If execution reveals the
   plan itself must change (wrong beat count, impossible spec, contradiction),
   the agent stops, explains in plain language, and proposes the amendment.
   Only the owner's approval changes the plan. Then building resumes.
8. **No silent model/provider switching. Ever.** (§7)
9. **Conversation is conversation.** Greetings, questions, discussion: zero
   provider-built artifacts, zero canvas changes (existing law, made
   structural in §8).

---

## 3. The Implementation Plan artifact

Stored on the project record (`implementationPlan`), rendered as a persistent
card at the top of the Director rail (and openable full-screen on phone).
Drafted by the agent in a **plan-only turn**: the provider may return plan
content and prose — stage actions in a plan turn are discarded by the app.

### 3.1 Contents (everything needed to build, decided up front)
- **Film level:** working title, subject & audience, the one-sentence promise
  of the film, total beats, target duration, aspect/format, visual thesis
  (palette direction, illustration style, background world), typography
  direction, sound plan (voice casting, music direction — or deliberate
  silence), Creative Brief seed reference.
- **Per beat (numbered):** role (hook/premise/mechanism/rule/consequence/cta),
  title, the single idea of the beat, draft on-screen headline, draft
  **voiceover line**, artwork direction (what is drawn, grouped how), motion &
  camera notes, planned duration, and **status**.
- **Beat status lifecycle:** `pending → building → awaiting-owner (manual) →
  done` · `needs-change` (plan-change protocol) · in Auto, `building → done`
  directly after deterministic checks pass.
- **Plan status lifecycle:** `draft → approved → building → paused → complete`
  · `superseded` (owner overwrote/revised) · `rejected` (kept in history,
  never built from).

### 3.2 How the owner interacts with it
- **Approve & Build** button (starts in the current mode).
- **Reject** (plan discarded with one tap; agent asks what direction instead).
- **Revise**: free-text notes ("make beat 3 about price, drop beat 5") → the
  agent returns a revised plan; the diff is summarized in plain language
  ("Beat 3 changed…, Beat 5 removed, film is now 5 beats").
- **Paste my own plan**: a text area; the app asks the agent to *structure*
  the pasted text into plan beats (structure-only turn — still no building),
  then presents the structured plan for approval. Owner's words win over
  agent structure; conflicts are flagged, not silently resolved.
- While building, the plan card shows live ticks: ✓ done, ▶ building,
  ⏸ awaiting you (manual), ○ pending. Tapping a done beat selects it on the
  canvas.

### 3.3 Relationship to existing pieces
- The current **StoryboardBlueprint** card becomes the Implementation Plan
  (evolved, not duplicated): it already is a proposal with approve/revise;
  it gains persistence, per-beat build state, and execution ownership.
- The **Creative Brief** is drafted alongside the plan and referenced by it;
  the plan is where the owner can see and override what the brief decided.
- The old **planned-chunk auto-continue loop** is retired as the driver of
  builds. The plan driver (§5) replaces it. Salvage/healing stay — they now
  serve the current beat only.
- The "Storyboard Film" button produces a plan draft (same thing, explicit).

---

## 4. Modes — Manual (default) and Automatic

- A **Manual | Auto** segmented toggle sits at the top of the Director rail,
  always visible, defaulting to **Manual** for every new project. Switching
  mid-build takes effect at the next beat boundary (never mid-beat).
- **Manual:** beat completes → app commits → canvas shows the beat → status
  `awaiting-owner` → agent posts a short plain-language check-in ("Beat 1 is
  on the canvas. Satisfied? Say **continue** for beat 2, or tell me what to
  change."). Owner chat/edits now are scoped edits to that beat; they do not
  advance the plan. "Continue" (button on the plan card + chat word) ticks
  the beat ✓ and starts the next.
- **Automatic:** beat completes → deterministic checks (compile, layout
  repair, floors) → tick ✓ → next beat starts immediately. The owner watches
  the film assemble beat by beat; Stop works at any time and leaves the plan
  paused at the current beat. Completion posts the full receipt.
- In **both** modes the plan-change protocol (§2.7) can halt the run.

---

## 5. Execution engine — how the app drives one beat at a time

1. On approval, the app builds a **turn context** per beat: the full plan
   (compact), the current beat's complete spec, the committed-beats summary
   (the 714-char format from v0.08.09), the Creative Brief, and the scene
   snapshot. No "emit the whole film" instruction exists anywhere in this
   path.
2. The provider turn may emit edits; the compiler runs with a **beat scope**:
   the current plan beat only. Enforcement, all in app code:
   - `createBeat` for any other beat, or a `createFilm`, is **filtered out**
     before apply; filtered work is counted and disclosed ("the model tried
     to build ahead — only beat N was applied"). No extra round is burned.
   - The model-declared `expectedBeatCount` fallback (E2's root cause) is
     removed for plan builds: the app, not the model, owns beat counts.
   - Duration is checked against the plan beat's planned duration; the
     existing deterministic rescale/salvage machinery applies per beat.
3. Commit → tick → (Manual: halt & ask | Auto: next beat). Canvas selection
   follows the beat (existing live-follow behaviour, now plan-driven).
4. Every plan event is written to the op log (plan proposed/approved/revised/
   overwritten, beat started/committed/ticked, halts, amendments) so any
   export shows the true history.
5. Failure inside a beat: same-beat correction rounds stay (max 2, current
   beat scope only). Exhaustion → halt with a plain-language message and
   Retry — in **both** modes. A failed beat never silently skips ahead.

---

## 6. What the owner sees — turn by turn (example)

> **Owner:** In 6 beats explain what an API is to a complete beginner
> **Agent:** Here's the plan — 6 beats, ~35 seconds, restaurant analogy…
> *(plan card: 6 numbered beats with headlines, narration, artwork and
> motion notes; sound plan; [Approve & Build] [Revise] [Paste my own plan]
> [Reject])*
> **Owner:** Approve *(Manual mode)*
> **Agent:** Building beat 1… *(canvas shows beat 1 appearing)* Beat 1 is
> ready: "An API is a restaurant for apps." Satisfied? Say **continue** for
> beat 2, or tell me what to change.
> **Owner:** Make the title bigger. — *(edit applied to beat 1; plan
> untouched)* — continue
> **Agent:** ✓ Beat 1 done. Building beat 2…

Under the old system this exact prompt burned two provider attempts and a
64-second stall, or committed 61 layers atomically. Under this plan it
cannot: there is no code path from a build request to a multi-beat commit.

---

## 7. Model/provider law (owner instruction, 2026-12-02)

*"I never prompted or asked you to ever switch models in my watch."*

- **Automatic failover that changes provider or model is removed.** The
  current `failoverProvider` also *persists* the switch as the owner's active
  provider — that is how a session silently migrated NVIDIA → Gemini (E2).
- On a provider failure the turn **stops** and says so in plain language:
  what happened, that nothing was applied, and three owner choices:
  **Retry** (same model), **Open provider settings** (owner picks), or
  **Cancel**. A transient same-model retry may exist only behind the Retry
  button — pressed by the owner.
- The flight log keeps recording attempts for diagnosis, but the *active*
  provider/model changes only in the provider settings UI, by the owner.

---

## 8. Conversation gate, made structural

The greeting gate currently lives in one submit path (E3 shows a provider
flight answering "Hey"). The gate moves to the **entry of the provider-turn
runner itself**: any turn classified conversation-only returns the local
reply before a request can be constructed, regardless of which UI surface
sent it. A regression test drives the runner (not just the classifier) with
"Hey" and asserts zero provider calls and zero document change.

---

## 9. Scope decisions (defaults proposed — owner may override)

| Question | Proposed default |
|---|---|
| Small edits to an existing film ("make beat 2 shorter", "change the title") | No plan needed — direct scoped edit, as today. Plans govern *builds*. |
| Single-beat build asks ("make a 1-beat title card") | Plan still drafted but trivially (1 beat); owner approves or says "just build". |
| "Just build it / don't ask me" | **Owner decision: the plan is always shown first, no exceptions.** No wording auto-approves a plan; the owner taps Approve. |
| Editing a beat *after* it's ticked done | Allowed anytime; the plan records it as built-with-edits. Rebuilding a done beat requires owner confirmation (existing continuity guard). |
| Plan after completion | Stays on the project as the film's build record; a new build request drafts a *new* plan (the old one is superseded, kept in history). |
| Mode persistence | Per project; new projects start Manual. |

---

## 10. Implementation sequence (after owner confirmation)

1. **Data & store:** `implementationPlan` schema on `ProjectRecord`;
   plan CRUD + status transitions in the store; op-log events; migration
   (old projects: no plan — fine).
2. **Plan drafting turn:** plan-only provider path (stage actions discarded),
   plan parser/validator (evolve StoryboardBlueprint), plan card UI with
   Approve/Reject/Revise/Paste-my-own, plain-language diff summaries.
3. **Mode toggle** in the rail header (Manual default), persisted per
   project.
4. **Plan driver:** replaces chunk auto-continue for builds; per-beat turn
   context; manual halt/continue loop; auto sequential loop; plan-change
   halt protocol; canvas follow (reuse).
5. **Beat-scope enforcement:** compiler scope guard + ahead-of-plan
   filtering with disclosure; remove model-declared `expectedBeatCount`
   fallback for scoped compiles (keeps the atomic-build contract for
   non-plan legacy paths until they are retired).
6. **No-switch law:** remove automatic failover + its persistence; failure
   UX (Retry / Settings / Cancel).
7. **Structural conversation gate** at the runner entry + runner-level test.
8. **Retire/replace:** storyboard-approved builds route through the plan
   driver; "Storyboard Film" button drafts a plan; old chunked-build
   instructions (`buildFirstBeatInstruction` auto-continue prompts) removed.
9. **Acceptance suite** (§11) green; version bump; ship; owner acceptance on
   a fresh export.

Estimated as one focused release; no other features ride along.

---

## 11. Acceptance tests (the definition of done)

Scripted with a fake provider (deterministic, no network):

1. "In 6 beats explain what an API is…" → **plan proposed, document
   byte-identical**, zero beats built.
2. Approve (Manual) → **exactly one beat commits**; turn halts; status
   `awaiting-owner`.
3. Owner edits beat 1 → only beat 1 changes; plan untouched; still halted.
4. Continue → beat 2 commits; repeat to completion; plan shows 6 ✓.
5. Auto mode → 6 beats commit **sequentially, one per turn**; no turn ever
   adds 2+ beats (asserted per commit).
6. Model emits 3 beats in one response → only the current beat applies; the
   rest are filtered and disclosed.
7. Plan-change need mid-Auto → run halts, amendment proposed, nothing
   proceeds without approval.
8. Paste-my-own-plan → structured, shown, builds only after approval.
9. Provider hard-fails mid-beat → turn stops, plain-language message,
   **active provider/model unchanged**; Retry uses the same model.
10. "Hey" through the runner → zero provider calls, zero document change.
11. Owner's exact historic prompts replayed: the API prompt (E2) and the
    API film prompt (E1) produce plan-first behaviour, not atomic commits.

Plus all existing gates: full test suite, typecheck, motion QA, tokens,
production build. And the real acceptance remains the owner's: a fresh
session, a fresh export.

---

## 12. What this deliberately does not do

- No new visual features, rigs, templates or effects.
- No change to the render/export engine.
- No "smarter prompting" as a substitute for enforcement: prompts will ask
  for one beat; the **app guarantees** one beat.

*Historical draft note:* originally awaiting owner confirmation before infrastructure changes. The owner later confirmed the scope and it shipped as v0.08.10 (see §13); current owner replay is mapped to R0.6 and any residual autonomy hardening to R4 in `REMAINING-WORK.md`.

---

## 13. Implementation record (v0.08.10, 2026-12-02)

Built exactly as drafted, in the §10 sequence:

| §10 step | Where it landed |
|---|---|
| 1. Data & store | `implementationPlan` + `buildMode` on `ProjectRecord` (`types/motionDoc.ts`); `setImplementationPlan` (with op-log events) and `setBuildMode` store actions |
| 2. Plan drafting | `draftPlan` in the rail (plan-only turn; stage actions impossible — the parser only accepts a StoryboardBlueprint); plan stored on the project; persistent plan panel with Approve / Reject / Revise / Paste-my-own; plain-language revision diffs (`summarizePlanDiff`) |
| 3. Mode toggle | Manual \| Auto segmented control at the top of the Director rail, Manual default, persisted per project |
| 4. Plan driver | `runPlanDriver` / `buildOnePlanBeat`: per-beat provider turns carrying the app-held plan + committed-beats summary; Manual halts at `awaiting-owner` with a check-in message; Auto sequences beat-by-beat; plan-change halts in both modes (`needs-change` → Revise or Keep-plan-&-retry) |
| 5. Beat-scope enforcement | `filterStudioEditsToBeatScope` (`studioEdits.ts`) wired into the compiler's EditBatch path; MotionVideo dialect scoped positionally; **model-declared `expectedBeatCount` ignored for scoped compiles** — export (11)'s rejection hole is closed and pinned by test |
| 6. No-switch law | `requestWithFailover` deleted from the rail; F6 invisible-burn failover deleted (scoped retry on the same model instead); the store's `failoverProvider` action deleted — no code path can change the owner's provider/model. Failures stop with Retry (same model) / provider settings / cancel |
| 7. Structural gate | `conversationGateApplies` enforced at `run()` entry itself, not only the composer |
| 8. Retired/replaced | "Storyboard Film" button now drafts a plan ("Plan Film"); legacy storyboard cards approve into the plan driver; reference-video clone drafts a plan; build requests route to `draftPlan` via `isBuildRequest` — chunked whole-film building is no longer reachable from a build ask |
| 9. Acceptance | `src/__tests__/implementationPlan.test.ts` (11 tests): the owner's two canonical prompts classify as builds; conversation/small-edits don't; plan parse/state machine/revision preservation; scope filter keeps only current-beat ops; the declared-count hole compiles scoped; gate matrix |

Deviations worth knowing: (a) old projects' storyboard cards still render and
their Approve now starts the plan driver rather than a whole-film build;
(b) the legacy chunked-build helpers remain in the edit path as truncation
safety nets, unreachable from build requests; (c) `resolveFailoverCandidate`
(a pure function) remains in `continuity.ts` with its tests but has no caller
— it cannot switch anything.

Verified: typecheck clean; full test suite, motion QA, token check and
production build in §9 of the release record. The owner's fresh-session
acceptance (plan → approve → beat-by-beat, Manual halt, Auto run) remains the
real proof, as with every release.
