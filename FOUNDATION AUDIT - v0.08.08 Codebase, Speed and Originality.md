# FOUNDATION AUDIT — v0.08.08 Codebase, Speed and Originality

> **Historical owner directive (audit completed, 2026-12-02):** the request was to stop rushing to
> the next headline feature; audit the codebase, research speed/storyboarding/originality/human
> control, document and plan foundation fixes, then implement and document again. This file is
> that audit record; implementation status and current acceptance gates are mapped below to the
> unified roadmap.
> Status key: ✅ verified working · 🟡 works mechanically, quality unproven ·
> 🔴 broken or harmful · ❓ claimed, not yet verified at owner level.
>
> **Historical backlog note:** §8 B1–B12 records priorities from the v0.08.08 audit snapshot, not a separate current queue. Any still-open owner gate or residual work is mapped to R0/R4/R7 in [`REMAINING-WORK.md`](REMAINING-WORK.md); plan-first building shipped in v0.08.10, and completed items must not be reopened without new evidence.

---

## 1. Executive summary — the owner's two complaints, diagnosed

The owner reports two regressions that no green test suite has caught:

1. **"It thinks for a long time and still produces AI slop."** Earlier sessions built
   ~15 beats in minutes. Now a single turn can burn many provider round-trips before
   anything commits.
2. **"The only good-looking things are templates from previous sessions. I cannot
   boast of a project made with the studio."** Everything the agent builds converges
   to the same palettes, shells, moments and copy shapes — across beats, across
   projects, and (worst) across *users*.

Both complaints are real, and both are **structural**, not model bad luck:

- **Slowness is multiplicative, not additive.** One owner sentence can trigger:
  provider round → compile rejection → correction round (full re-emit) → layout
  refinement round (another full re-emit) → chunk auto-continue (×N beats) → each
  round re-sends a **28–36k-character system prompt** plus up to 7k chars of rail
  history. A 6-beat build can mean 6–18 full provider generations, each carrying
  ~8–10k tokens of input, before the film exists. Section 4 measures this.
- **Sameness is seeded.** The Creative Brief — the thing meant to guarantee
  originality — derives its seed from `hashSeed("${doc.title}:${kind}")`. Two
  different users who both ask "explain what an API is" on an untitled canvas get
  the **same seed, same skill pack, same palette, same background family, same
  dealt shells/moments/illustrations**. The system was designed so one user's film
  is nearly identical to another's. Section 5 proves this from the code.

The mechanical foundations (schema, compiler, dialect healing, floors, export
engine, persistence) are genuinely strong — 364 tests, motion QA, token checks and
a production build all pass. What is weak is the layer the tests cannot see:
**end-to-end latency, retry economics, creative entropy, and finished-film taste.**
Green gates certify mechanics. They have never certified speed or beauty, and this
audit treats those as separate, measurable axes from now on.

---

## 2. Codebase inventory (measured 2026-12-02)

| Area | Files | Lines | Notes |
|---|---|---|---|
| `src` total | 145 TS/TSX | 58,274 | Concentrated in a few very large modules |
| `src/export/videoExportEngine.ts` | 1 | 3,528 | Canonical renderer + MP4/WebM/WAV export + beat snapshots |
| `src/data/starterProjects.ts` | 1 | 2,991 | Template registries (see §3.9 trap) |
| `src/inspector/InspectorPanel.tsx` | 1 | 2,841 | Inspector incl. Characters & Props |
| `src/stage/StageViewport.tsx` | 1 | 2,740 | Stage, playback, **auto voiceover synthesis effect** |
| `src/inspector/AudioStudioSection.tsx` | 1 | 2,562 | Audio studio UI |
| `src/store/studioStore.ts` | 1 | 2,476 | Zustand store: projects, transactions, undo, flight log |
| `src/openui/motionStageLibrary.ts` | 1 | 1,839 | OpenUI/EditBatch compiler + system-prompt library text |
| `src/types/motionDoc.ts` | 1 | 1,522 | Zod schemas, canonical dialect, `normalizeMotionDoc` |
| `src/ai/*` | 23 | — | Brain, brief, dealers, floors, salvage, continuity, rigs |
| `src/__tests__` | 43 files | 364 tests | Vitest; **browser e2e: 1 spec, 7 tests** (`e2e/phase4.spec.ts`) |
| TODO/FIXME/HACK in `src` | 0 | — | Clean; debt is architectural, not annotated |

Process debt worth naming: eight modules exceed 1,500 lines; the rail
(`AgentRailPanel.tsx`, 669 lines) owns conversation gating, provider failover,
salvage, chunking, correction loops, layout feedback, audio resolution, commit
choreography and rendering. It is the heart of the product and the hardest file
to change safely — every export-failure fix (F1–F12) landed there or beside it.

---

## 3. Feature-by-feature audit (boasts vs reality)

### 3.1 Conversation handling — ✅ shipped v0.08.08, ❓ owner acceptance pending
Deterministic gate (`isConversationOnlyPrompt`) + reply-only local answers +
provider-action suppression safety net. Unit-pinned. **Not yet accepted**: no fresh
export proves "Hello" stays chat on the released build. The failure mode it fixes
(greetings became a committed 5-layer film with synthesized narration, twice) was
the single most trust-destroying bug in the product's history.

### 3.2 Beat-by-beat planned builds — 🟡
Multi-beat asks (≥3 beats or ≥12s) build one beat per provider round, commit,
canvas-follow, auto-continue. This fixed the all-or-nothing truncation deaths of
exports (7)/(9)/(10). But it also means a 6-beat film is **at minimum 6 provider
generations**, each paying the full system-prompt fare (§4). It is the right
reliability shape and the wrong latency shape; §7 keeps the shape and cuts the fare.

### 3.3 Provider transport & failover — 🟡
SSE streaming, reasoning stripping, first-progress/idle/total budgets
(90s/90s/240s), one failover hop, invisible-burn failover (F6), truncation salvage
(F2/F10). Solid. Gaps: a single round may legally hang **4 minutes**; round budget
for planned builds is up to 22 rounds — worst-case wall time for one sentence is
measured in tens of minutes, and nothing surfaces an elapsed-time budget to the
owner. The activity bar shows *what* is happening (v0.08.02), never *how long it
has been* or *how much is left*.

### 3.4 Dialect healing / compiler — ✅
Canonical-schema healing (semantic primitives → safe shapes, role mapping,
options-string escape repair, EditBatch/MotionVideo salvage) is test-pinned
against every real failed flight (exports 7/9/10 replay-compile). This layer is
the best-engineered part of the agent stack. Do not churn it.

### 3.5 Creative Brief & design dealers — 🔴 originality defect (see §5)
Brief classification (8 subject kinds), 7 skill packs + general fallback, dealt
shells/backgrounds/moments/illustrations, token enforcement, design scoring.
Mechanically complete; **creatively deterministic across users** (§5). Also:
the brief is drafted from `doc.title + first prompt` — on a blank canvas the
title is a placeholder, so kind classification leans on one sentence; a brief
drafted on turn 1 is never re-drafted even when the project pivots.

### 3.6 Commit-time floors (motion / launch / sound / background / music) — 🟡
Deterministic floors guarantee no beat ships motionless, silent-by-accident or
on the blank-canvas background. They are also a **homogenizer**: every film the
model under-directs gets the same dealt entrance variety, the same transition
rotation, the same role→camera-move table, a confetti burst on the CTA. Floors
raise the minimum and lower the variance — exactly the "everything looks dealt
by the same hand" feeling. They disclose themselves in receipts; they do not
ask. Verdict: keep, but they must diversify with the brief seed (§5 fix) and the
receipt should stay honest that floor work is engine work, not agent artistry.

### 3.7 Voiceover pipeline — 🟡 with one 🔴 behaviour
16 Studio Neural voices, BYOK TTS, word-timing estimates (honestly labelled
'estimated'), auto-sync, export parity. **But:** `StageViewport` runs an effect
that batch-synthesizes voiceovers for *any* doc with voiceover on and missing
clips — 450ms after any document change. Combined with `ensureSoundPlan`
auto-enabling voiceover when lines exist, a committed film starts spending TTS
calls immediately, and (pre-gate) a greeting-turned-film narrated itself. The
gate fixed the trigger; the hair-trigger itself remains. It also fires when a
user merely *opens* a narrated template/project. Backlog: synthesize on explicit
readiness (first play, export, or owner ask), not on document change. Not changed
in Sprint 1 — the sound guarantee is test-pinned and deserves its own careful pass.

### 3.8 Rigs, props, components, preflight (Phases 8–10) — 🟡
Rig library (soft-character, desk-lamp, robot-arm, quadruped), 2D/3D stamping,
poses/clips, joint sliders, custom rigs via `defineRig`, reusable components,
export preflight with repair steps. All mechanically test-pinned (phase8/9/10
suites). Owner-visible quality is unproven: the three showcase templates built
to demonstrate rigs were rejected by the owner and removed (v0.08.07); the Pip
blank-canvas crash was never isolated. **No owner-accepted film made with rigs
exists yet.** This is the clearest "feature-rich, proof-poor" area.

### 3.9 Templates & gallery — 🟡 with a standing trap
`GALLERY_TEMPLATES` = curated films only; labs live in `STARTER_TEMPLATES` for
tests/QA; pruned IDs filtered. Standing trap (test-pinned): anything in
`STARTER_TEMPLATES` must be a ≥6-beat narrated film with QA 100 and safe-zone
clean. The owner's "only templates look good" is therefore partly *by
construction*: templates are hand-authored and QA-gated; agent builds are not
held to any visual bar before commit. Closing that gap is §7, not more templates.

### 3.10 Export engine — ✅ mechanically, ❓ perceptually
Deterministic frame evaluator shared by preview and export; MP4 (WebCodecs),
WebM/WAV fallbacks; canonical beat snapshots feed the agent's "vision". 3,528
lines, one file. No evidence of correctness failure in recent exports; the
failures were all upstream (nothing good to export). Perceptual parity
(preview vs exported frame) is asserted by tests, not by an owner's eyes lately.

### 3.11 Persistence, projects hub, shell — ✅
IndexedDB persistence, trash/restore, provider vault, secret redaction on
export, handover packet. No audit findings beyond size.

### 3.12 Quality gates — 🟡 measuring the wrong axis well
364 Vitest tests, motion-QA script, token check, version gate, one Playwright
spec (7 tests). They catch dialect/mechanical regressions superbly (every
export failure became a pinned test). They contain **no latency budget, no
prompt-size budget, no diversity assertion across projects, and no visual
quality bar for agent-built films.** What gets measured gets kept; the roadmap
in §8 adds the missing axes as cheap deterministic checks.

---

## 4. Speed audit — where the minutes go (measured)

Measured locally against the real prompt builders (temporary probe test,
 since removed; method reproducible via `buildCoDirectorSystemPrompt`):

| Prompt | Chars | ≈ tokens (÷3.5) |
|---|---|---|
| Blank-canvas build system prompt (API explainer) | **28,447** | ~8,100 |
| 12-beat film edit system prompt (Longest War) | **35,951** | ~10,300 |
| — of which scene snapshot (War, selected beat detailed) | 6,843 | |
| — of which dealt guidance (War, 12 beats) | 3,479 | |
| Rail history prepended to *every* round | up to 7,000 | |

Latency multipliers inside one owner turn (`AgentRailPanel.run`):

1. **Rounds**: planned builds = 1 round per beat (6–15 rounds typical).
2. **Corrections**: a compile rejection costs a full re-emit round (budget 2).
3. **Layout refinement**: overlaps *or* "design richness" issues cost another
   full re-emit round (shares the same budget of 2) — i.e. a film can pay up to
   two extra complete generations because a deterministic scorer disliked the
   composition, before the deterministic repairer (which runs anyway) touches it.
4. **Continuation context**: every auto-continue round re-sends the same giant
   system prompt **and** up to 7,000 chars of rail history, although the only
   new information the model needs is "these beats are committed; emit the next".
5. **Wait budgets**: 90s to first progress, 240s total per round — patience is
   configured for the provider's worst day, on every day.
6. **Voiceover tail**: after commit, batch TTS synthesis for all beats runs in
   the background (network-bound, provider-bound) before the film is "ready".

None of this is one bug; it is an architecture that pays full fare for every
leg of the journey. Industry practice (§6) is the opposite: plan once, show a
cheap draft early, spend generation budget only where the human is looking.

**Sprint 1 targets** (implemented alongside this audit, §7): continuation rounds
stop re-sending rail history (replaced by a ≤~1.2k-char committed-beats summary);
richness-only critiques no longer buy a model round (deterministic repair +
advisory note instead; overlap repair rounds capped at 1); a prompt-size budget
test pins the blank-build system prompt so it cannot silently grow again.

---

## 5. Originality audit — why every film looks like its siblings (proven)

Root cause chain, each link verified in code:

1. **Seed** (`creativeBrief.ts`): `seed = hashSeed("${doc.title}:${kind}") % 100000`.
   No project ID, no user entropy, no randomness. Same title + same subject kind
   ⇒ same seed, *for every user on earth*.
2. **Palette**: fixed per skill pack (7 packs + general). Every API explainer
   ever made here is teal `#0E7C7B` / coral `#FF6B4A` on ivory. Token enforcement
   then *maps the model's own color ideas back to those five tokens* — the
   system actively erases divergence at the executor boundary.
3. **Dealt design**: shells (3 options/role), backgrounds (3 families/pack),
   moments (3/pack), illustration (2-of-6 primitives + ring + label) are all
   `seededRng(seed …)` — deterministic functions of the shared seed.
4. **Floors**: uniform entrance/transition/camera dealing (§3.6) stamps the
   same motion grammar onto anything the model leaves plain.
5. **Copy**: the ban list catches ~11 slop phrases; nothing measures
   *across-film* similarity of headlines/VO lines, and the model is told the
   brief's positive rules verbatim, so phrasing converges too.
6. **Music**: dealt from a 4-bed rotation per kind; better than the old
   single-bed habit, still a tiny space.

Research consensus (§6): LLM assistance reliably raises individual fluency
while *reducing collective diversity* unless the system engineers entropy and
measures pairwise similarity. M2M currently engineers the opposite: maximum
determinism, zero cross-project measurement. The fix is not "tell the model to
be creative" — it is (a) per-project entropy in the seed, (b) wider dealt
spaces (palette variants per pack), (c) a diversity meter in QA. Sprint 1
ships (a) and (b); (c) is specified in §8.

**Sprint 1 change**: `draftCreativeBrief` accepts per-project entropy; the rail
passes the project ID (a per-project UUID), so identical prompts on identical
blank canvases deal different seeds in different projects — while remaining
fully deterministic *within* a project (undo/redo and tests unaffected). Each
skill pack gains palette variants chosen by that seed, so two API explainers
can be teal/ivory or indigo/paper or forest/cream while staying inside the
pack's art direction. Authored brand palettes are untouched, exactly as before.

---

## 6. Industry research — patterns worth adopting (summary)

Sources fetched during this audit (full list in session record):

- **Plan before pixels; never generate everything at once.** AI-video tools
  that storyboard first (shots, format, continuity decided up front) produce
  coherent films and let users redirect cheaply *before* expensive generation.
  M2M has this (storyboard cards) but the default chat path skips it. →
  Backlog: make the storyboard the fast path for multi-beat asks, not an
  optional button.
- **Progressive states beat silent waiting.** Latency-hiding pattern: fast
  draft/preview while final work continues; explicit progress; backoff and
  fallback on 429/503. M2M has the live activity bar; it lacks elapsed time,
  beat x-of-y progress in the bar itself, and any draft-quality tier. →
  Backlog: progress = "Beat 3 of 6 · 41s", plus commit-first polish-later.
- **Homogenization is the default failure of LLM creativity.** Studies show
  assistance narrows collective diversity; serious systems counter with
  explicit entropy, plural critics, and pairwise-diversity evals (embedding
  spread, duplicate detection) alongside prompt-fidelity and human judgment.
  → §5 fix + §8 diversity meter.
- **Calibrate agent friction by reversibility.** Low-stakes reversible work
  auto-proceeds with undo; destructive/high-impact work proposes in plain
  language and waits. M2M already does this well (continuity guard,
  confirmation cards) — keep; extend the same honesty to floor-applied changes
  (already disclosed in receipts).
- **Never show raw reasoning/errors as a trust signal.** Already policy here
  (chat hygiene v0.08.02); keep.

---

## 7. Sprint 1 — implemented with this audit (foundation fixes, no new features)

1. **Per-project creative entropy + palette variants** (§5): brief seed now
   includes project identity; 3 palette variants per skill pack, seed-chosen.
   Two users, same prompt → different deals. Same project → same deal, always.
2. **Continuation rounds stop re-sending history** (§4.4): chunk auto-continue
   and salvage-continue instructions now carry a compact committed-beats
   summary instead of up to 7,000 chars of rail history.
3. **Richness critiques no longer buy provider rounds** (§4.3): only measured
   reading-area overlaps can trigger a refinement round, at most one; richness
   findings ride along as advisory notes after deterministic repair.
4. **Prompt budget guard**: a test pins the blank-build system prompt under a
   char ceiling so future "just one more instruction" additions fail loudly.

Each fix ships with tests; before/after numbers are recorded in §9 when the
gates finish. Nothing in Sprint 1 changes the canonical dialect, floors'
existence, or any owner-facing behaviour except: faster continuations, fewer
surprise refinement rounds, and films that no longer share one palette/seed
across projects.

---

## 8. Prioritized foundation backlog (after Sprint 1)

| # | Item | Why | Axis |
|---|---|---|---|
| B1 | Owner acceptance run of v0.08.08 behaviours (greetings, API 6-beat, Wisp) on released build | Shipped ≠ accepted; three releases wait on one fresh export | Trust |
| B2 | Diversity meter in Creative QA: pairwise similarity of palette/shells/copy vs the user's other projects; warn on near-duplicates | §5: what isn't measured converges | Originality |
| B3 | Voiceover synthesis on readiness (play/export/ask), not on doc change; no auto-synth on project open | §3.7 hair-trigger burns TTS and startles | Speed/Trust |
| B4 | Progress honesty: elapsed time + beat x-of-y in the activity bar; per-turn wall-clock budget with plain-language pause | §3.3/§4.5 | Speed |
| B5 | Storyboard-first fast path for multi-beat chat asks (approve plan → beat-by-beat build) | §6 planning pattern | Speed/Quality |
| B6 | Re-draft brief when project pivots (title/subject change), with owner-visible brief chip | §3.5 stale briefs | Originality |
| B7 | Brief-seeded floor variation (entrance/transition/camera dealt from wider rotations) | §3.6 floors homogenize | Originality |
| B8 | Copy similarity + specificity scoring across beats (numbers, named actions), not just an 11-phrase ban list | §5.5 | Originality |
| B9 | Split `AgentRailPanel.tsx` run-loop into a testable turn engine module | §2 concentration risk | Reliability |
| B10 | Browser e2e: greeting gate, 3-beat build with fake provider, export smoke | 7 e2e tests for the whole product | Reliability |
| B11 | Rig quality proof: one owner-directed rig film, start to finish, as acceptance fixture (replaces removed showcases) | §3.8 proof-poor | Quality |
| B12 | Tighten wait budgets adaptively (fast providers get short leashes; history-based) | §4.5 | Speed |

**Historical scope decision at the v0.08.08 audit:** new rigs, templates, effects and providers were not scheduled in that old backlog, and the next headline feature was to wait for B1–B4. That prioritization is superseded by the current grouped roadmap, not by an unphased exclusion: B1/B11 owner checks map to R0; any still-needed B2–B9/B12 quality, audio, progress, agent-loop or wait-budget work maps to R4; B10 browser/release QA maps to R7. Plan-first flow (B5) shipped in v0.08.10 and its owner replay is R0.6. See `REMAINING-WORK.md`; completed items stay closed, and phase assignment does not authorize implementation.

---

## 9. Sprint 1 verification (completed 2026-12-02, ships as v0.08.09)

Implemented exactly the four §7 items, nothing more:

| Fix | Files | Evidence |
|---|---|---|
| Per-project entropy + palette variants | `creativeBrief.ts`, `designDealers.ts`, `AgentRailPanel.tsx`, `studioStore.ts` | New tests: same prompt + different project IDs ⇒ different seeds and different dealt shell/background/moment sequences; same project ⇒ byte-identical brief; authored brands untouched; every pack carries ≥3 variants with variant 0 = legacy palette |
| Continuation context diet | `coDirectorBrain.ts` (`formatCommittedBeatsSummary`), `AgentRailPanel.tsx` | Measured: 6-beat continuation context **714 chars vs 4,079** for rail history on a modest history (cap 7,000) — ~83% less input fare on every auto-continue round |
| Refinement-round discipline | `AgentRailPanel.tsx` (`shouldRefineLayout`) | Richness-only critiques no longer buy a provider round; overlaps get at most one; deterministic repair + advisory notes unchanged |
| Prompt budget guard | `foundationSprint1.test.ts` | Blank-build system prompt pinned < 32,000 chars (28,447 at audit) |

Gates: version check OK (v0.08.09) · typecheck clean · **43 files / 371 tests**
(364 + 7 new) · motion QA PASS · token check OK · production build OK.

Historical limits recorded at the v0.08.09 sprint: it cut *avoidable* rounds and *repeated* fare; at that point it had not added elapsed-time progress (B4), a diversity meter (B2), or voiceover-on-readiness (B3), and it did not substitute for owner acceptance (B1). Their current status/phase ownership is tracked in `REMAINING-WORK.md`; the old instruction to start at B1/B3/B4 is not a separate active queue.
