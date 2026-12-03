> **Historical audit/source record:** The approval boundary and “not started” status below describe the v0.07.80 audit period. Core remediation was subsequently owner-approved and recorded in `CREATIVITY FIXES - Implementation and Verification.md`; the current owner gates and any residual phase work are mapped in [`REMAINING-WORK.md`](REMAINING-WORK.md). This report preserves evidence and acceptance criteria, not a separate parked backlog. Phase assignment does not claim unimplemented work is shipped or alter current runtime behavior.

# Creativity Audit - Findings and Upgrade Proposal

## Approval Boundary at the Time of the Audit

Owner request received 2026-12-01. At that time, this was an investigation and proposal, not permission to implement the proposed creativity changes or remove 3D functionality. The instruction was to complete the investigation, report findings and tradeoffs, then wait for explicit owner approval before building.

Phase 4 release/version bookkeeping and pushing the existing implementation were authorized separately; Phase 4 user acceptance remained a distinct gate. Later scope approval and delivery are recorded in `CREATIVITY FIXES - Implementation and Verification.md`; current phase ownership is controlled by `REMAINING-WORK.md`.

## Preserved Owner Brief

- Push the existing Phase 4 implementation to GitHub using the locally configured environment credential.
- Always increment the engine version/tag when delivering a new commit/release.
- Review both the current conversation and the supplied project chat/diagnostic exports. Diagnose why replies may fail or why different AI providers can produce similar results.
- Investigate repeated colors, backgrounds, music, sound effects, 3D assemblies, layout and content across different niches and projects.
- Assess the proposed removal of every preinstalled 3D object. The owner wants the agent to create requested artwork rather than repeatedly selecting the same built-in assets, but explicitly requests engineering input before this decision becomes final.
- Look for related bugs, errors, coercive defaults, repetitions and upgrade opportunities throughout the relevant app pipeline.
- Document the evidence, proposed changes, compatibility and rollout risks, acceptance criteria and implementation order before asking for approval.

## Evidence Inventory

Raw files supplied by the owner, stored outside Git:

1. `untitled-motion-film.project (4).json`
2. `i-was-built-to-create-with-you.project.json`
3. `vector-tool-full-power-showcase.project.json`

The raw attachments may contain private chat history, provider diagnostics and inline media. Do not commit them. Findings below must distinguish observed export facts, reproduced source behavior, likely contributing factors and unverified hypotheses.

## Release Preflight Discovery

The checkout's package version was still `0.7.79` after the uncommitted Phase 4 implementation. `core.hooksPath` is unset here, and the worktree already contained executable-bit changes from 100755 to 100644 for `.githooks/pre-commit` and `scripts/bump-version.mjs`. The hook therefore cannot be assumed to enforce version bumps in this environment. Preserve those pre-existing permission changes, bump the release explicitly, and assess a durable versioning fix in the proposal rather than silently changing infrastructure.

## Executive Finding

The app is constraining creativity in several independent ways. This is not simply a weak-model problem and removing the 3D catalog alone will not solve it. Prompt rules, fallback synthesis, default brand/audio values, lossy serialization, misleading success reports, inaccurate visual evidence and incomplete transaction ownership all contribute.

Recommendation: retire automatic/new use of the built-in 3D object catalog, replace prescription-heavy creation with validated original 2D/vector construction, and keep legacy decoding/rendering until saved projects can be migrated safely. Fix transaction safety and truthful execution reporting before adding more creative autonomy. Do not remove safeguards indiscriminately: some currently over-block legitimate replacements, but others also fail to protect user data.

Historical status at the audit snapshot: the proposed fixes had not yet started; Phase 4 was pushed as `c0bafa5`, tag `v0.07.80`, and this report was delivered as `v0.07.81`. The follow-up implementation was later approved and recorded as `v0.07.82` in `CREATIVITY FIXES - Implementation and Verification.md`. Treat the findings below as reproduced evidence and acceptance criteria; use `REMAINING-WORK.md` for current owner gates, residual work and phase assignment.

## Method and Limits

- Inspected all three supplied exports, their complete saved rails, operation logs, final documents and 28 AI-flight records.
- Traced request construction, provider transport, stream handling, grammar, compilation, healing, safety checks, visual snapshots, audio resolution, persistence, diagnostics and 3D integration points.
- Replayed local probes against pre-Phase-4 commit `863ef20` and pushed Phase 4 source `c0bafa5`. Legacy source was extracted to an isolated workspace directory, not substituted into the application.
- Transport tests used mocked fetch. No live paid-provider calls, real API-key tests, production mutations or arbitrary generated-code execution were performed.
- Separate confirmed export facts, locally reproduced behavior and source-level risks. These three projects do not statistically establish what every provider would produce for every niche.
- Export metadata does not include the exact app commit/version. Historical source comparison therefore establishes plausible mechanisms and current status, not a claim that every exported frame came from precisely `863ef20`.

Local investigation materials are in `/home/user/workspace/audit-tools/`: `inspect-projects.mjs`, `summarize-evidence.mjs`, `reproduce-audit.mjs`, redacted evidence summaries, the isolated `legacy/` source and `reproduction-results.json`. Raw inputs stay in `/home/user/workspace/uploads/`. The companion `CREATIVITY AUDIT - Reproduction Evidence.json` preserves the derived local probe results without raw conversations or inline media.

## What the Exports Show

| Export | Provider Recorded | Final Document | Background | Music / SFX Pack | Important Evidence |
| --- | --- | --- | --- | --- | --- |
| Untitled film | NVIDIA / `nvidia/nemotron-3-ultra-550b-a55b` | 1 empty beat, 3 seconds | `flutedGlassRefraction`, `editorialIvory` | `pianoChord` / `warmTactile` | Three logged attempts ended in `stream_timeout` at 15,006 / 15,003 / 15,003 ms. Visible output lengths were 0 / 252 / 0 characters. |
| I Was Built to Create With You | Meta AI / `muse-ember-1.0` | 12 beats, 78.01 seconds; 12 text layers and 12 model3d layers | `volumetricGodRays`, `obsidianInk` | `warmPulse` / `warmTactile` | Complete storyboard/build output returned. Eleven text layers use x=27 and eleven model3d layers use x=74. A later removal patch was followed by an Undo. |
| Vector Tool - Full Power Showcase | Meta AI / `muse-ember-1.0` | 20 beats, 104.03 seconds; 40 text and 20 vector layers | `swissHairlineGrid`, `warmPaper` | `warmPulse` / `warmTactile` | 47 rail entries, 22 flight records, repeated failed composition revisions, and three messages that simultaneously say the patch was rejected/preserved and "Applied to stage". |

All three use the project palette `#7C5CFF` / `#23B5D3`, `geometricModern` typography and the `warmTactile` sound pack. Two use the exact same `warmPulse` preset; none records a custom music file, search query or Openverse track. Individual vector colors vary, and the three final backgrounds are NOT identical. The strongest common evidence is repeated project-level defaults, fixed composition grammar and stencil-based construction, not a claim that every final visual property is identical.

The first two initial user briefs are effectively the same unrestricted 12-beat request. The NVIDIA follow-up also changes the requested count to ten, so that count discrepancy alone is not evidence of model failure. Timeouts and an empty final canvas are direct evidence. The vector project initially requests one primitive per beat, so some early repetition is intentional; the later requests for coherent compositions expose the more serious editing failures.

### Important 3D Correction

Do not diagnose the twelve remaining objects in the second export as proof the app ignored removal. Its operation log records an Undo after the removal attempt. Replaying the saved removal code against that document succeeds on both source versions: model3d count falls from 12 to 0, replaced by 11 widgets and one vector. This demonstrates both that removal was possible and that merely replacing the 3D catalog can still leave a repetitive widget catalog.

### Input Fingerprints

| Input | Bytes | SHA-256 |
| --- | ---: | --- |
| `untitled-motion-film.project (4).json` | 32,339 | `6d2f45616b1f2d3822a8b76765176bb20b0b6881f1ba659e25a2afa526264765` |
| `i-was-built-to-create-with-you.project.json` | 644,211 | `d53df86208dc9589f678f9e12f8581ca4862b634a4fa59644ae1c9fb449b2d71` |
| `vector-tool-full-power-showcase.project.json` | 313,157 | `005f6392abd3f341560a6ca89aaa1aa73c0c8f801bb7bdd9c415b15a2ed616a9` |

## Critical Findings

### F01 - Late Agent Results Can Overwrite Newer or Different Projects

Priority: P0, locally reproduced on the pushed source.

`beginAgentStageStream`, `updateAgentStageStreamLive` and `commitAgentStageStream` do not bind a transaction to its starting project ID and document revision. They act on whichever project is currently active. AgentRailPanel also has no generation-abort cleanup effect on project change/unmount.

Probe 1: start an agent transaction, rename the document to "User live edit", then commit an older response. The name reverts to "Audit Base". Probe 2: start generation for one project, activate a different project named "Other project", then commit the first result. The active project retains its second-project ID but receives the first document's title/content. These were isolated in-memory/temporary IndexedDB probes, not mutations of the owner's actual projects. This is same-browser cross-project overwrite, not evidence of cross-account access.

Required fix: project-bound transaction IDs, base revision checks, conflict-aware typed deltas, cancellation on navigation and a separate preview document. Reject a stale response rather than replacing the current document. Add tests for navigation, undo, concurrent user edits and late audio/voice callbacks.

References: `src/store/studioStore.ts:2116-2187`; `src/rail/AgentRailPanel.tsx:223-269`, `:1392-1437`, `:1700-1705`.

### F02 - Unrelated Edits Can Reset Non-Vector Identity and User Properties

Priority: P0, locally reproduced on both source versions.

An audio-only compile on a text layer changes its persistent ID from `custom-title` to `l1_1`, clears its group, changes locked=true to false, resets its explicit cue to auto, volume 0.25 to 1, pitch 1.3 to 1, heightScale 1.4 to 1 and exit duration 1.7 to 0.42. The serializer/mapper do not round-trip all properties for text/widgets/model3d, and layer-level locking is not universally enforced. A later non-destructive guard may block some lost-ID cases, but it does not make the compiler round-trip safe.

Phase 4 added stronger preservation for vectors; that fix must not be mistaken for preservation across every layer type.

Required fix: stable IDs and partial property patches for all layer kinds, hard enforcement of locks, and unchanged-layer deep equality tests. Preserve legacy 3D properties even if new 3D authoring is disabled.

References: `src/openui/motionStageLibrary.ts:497-647`, `mapLayerNode`, `:1498-1512`; `src/ops/lintMotionDoc.ts:362-428`.

### F03 - Stop, Timeout and Partial-Stream Handling Are Not Atomic

Priority: P0, confirmed source paths; failure/partial cards observed in the exports.

The client defines success as any non-empty accumulated text, not a complete/finished action. Main-flow final dispatch may process a partial action even when the transport failed. Stop aborts the browser request and changes the spinner but does not implement a single transaction rollback. The approved-blueprint path can still enter deterministic completion after cancellation because its fallback block is not guarded by an aborted-state return. The proxy's upstream fetch does not receive a cancellation signal linked to client disconnect.

Required fix: explicit generating/complete/cancelled/failed states; completion validation before commit; unconditional rollback on cancellation/failure unless the owner explicitly accepts a partial preview; no automatic replacement after Stop; propagate abort upstream. Keep partial cards visibly incomplete and non-approvable.

References: `src/ai/streamClient.ts:186-238`; `src/rail/AgentRailPanel.tsx:264-269`, `:714-858`, `:1590-1717`; `api/ai/[...path].js:492-526`.

### F04 - Failed or Rejected Work Is Reported as Applied

Priority: P0, confirmed by the supplied rail and source; invalid-compile probe also reproduced.

The vector rail contains three exact contradictions: "I preserved the current stage instead" followed by "Applied to stage". The main stage branch does not require compiled.ok before constructing a final document; compiled.doc=null falls back to baseDoc and can still receive a success suffix. It can also commit a guarded no-op. QA score is not proof that the requested edit happened.

Main chat telemetry additionally stores empty `autoHealed` / `rejectedOps` arrays and derives statement counts from lines containing '=' instead of preserving the compiler's real telemetry. Build-flow retries can commit retry output while recording the original attempt's output/status.

Required fix: report committed/rejected/failed/no-op/cancelled distinctly, derive the narrative from an actual before/after change receipt, and log every attempt plus its real compiler and validation result. Never append a success badge to a rejection.

References: vector export `rail[24]`, `[28]`, `[32]`; `src/rail/AgentRailPanel.tsx:1625-1767`, `:770-784`, `:873-911`.

### F05 - Regex Authorization Both Over-Blocks and Under-Protects

Priority: P0 for unsafe deletion interpretation; P1 for legitimate editing failures. Locally reproduced.

A request saying "Do not delete any artwork" authorizes layer removal because the regex merely sees the word delete. Conversely, an approved contextual replacement is rejected when the current message lacks one of a few exact deletion words. This explains why the user repeatedly had to say "Remove them, it's an order" instead of making a normal contextual request.

The resize verifier also ignores the actual selected/requested target: it selects the unique logo or the first layer in the entire film. A probe correctly enlarging the second vector is rejected for not enlarging the first.

Required fix: explicit object-scoped permissions and stable target IDs in an edit plan, preservation of confirmed intent across follow-ups, and target-aware fulfillment tests. Keep transaction/asset protection, but remove lexical magic-word authorization. Do not solve creativity by deleting every guard.

References: `src/rail/AgentRailPanel.tsx:80-116`; vector rail `[23-34]`.

## Creativity and Reliability Findings

### F06 - Provider Timeouts, Reasoning Policy and Transport Need Separation

Priority: P1, export facts plus source/protocol probes.

The NVIDIA records show the final logged attempts stopped at approximately fifteen seconds. Current chat uses a 30-second first attempt and a 15-second recovery attempt; recording only the last outcome hides earlier work. In one recorded attempt first visible text arrives at 11,992 ms, leaving about three seconds before the retry deadline. This is not evidence that the model cannot create or refuses the task.

The proxy also forcibly prefixes NVIDIA Nemotron prompts with "detailed thinking off" and the shared prompt limits reasoning to under 80 words. Creative work and simple edits share low generation temperatures (roughly 0.2-0.35) and restrictive timing. Low temperature is not the sole cause, and blindly increasing it would not fix deterministic defaults or unsafe state management.

Two mock probes found an ordinary HTTP-200 JSON completion is discarded as empty_stream, and a normalized context_length_exceeded SSE error is reduced to stream_exception with httpStatus=null. Finish reasons are not preserved. Vercel's configured function ceiling is 60 seconds, so removing client deadlines alone is not a complete solution.

Required fix: provider/model capability profiles, first-token/idle/overall deadlines appropriate to the action, explicit reasoning controls where supported, real finish/error reasons, JSON/SSE dialect handling, separate creative planning versus structured execution settings, and complete attempt traces. No unbounded waits or silent provider substitution.

References: `src/rail/AgentRailPanel.tsx:1515-1581`; `src/ai/streamClient.ts:53-54`, `:140-238`; `api/ai/[...path].js:121-225`, `:420-488`; `vercel.json:7-10`.

### F07 - The Agent's Claimed Visual Access Does Not Match Evidence

Priority: P1, locally reproduced capability decision and confirmed source.

The vision heuristic returns false for both provider/model IDs in the supplied projects, including `muse-ember-1.0`. This means this app's path would not attach a screenshot for them; it does not establish whether their actual provider APIs support images. Nevertheless, the no-image prompt says the agent can "see" the live canvas, and the vector chat repeatedly claims it checked a snapshot.

Even when enabled, captureStageSnapshot is a reconstructed diagram plus sampled canvases, not a faithful full Stage screenshot. Widgets become labeled cards, typography uses generic sans-serif, shapes become blocks, and the image is for the active beat rather than an arbitrary beat mentioned in the user's message. Phase 4 improves vector painting here but does not make all capture content pixel-equivalent to Stage.

Required fix: capability discovery/override rather than name guessing, truthful image-present/absent language, explicit inspect-beat/frame tools and snapshots from the canonical renderer. Log beat ID, document revision and snapshot hash, not raw private image bytes by default.

References: `src/stage/captureStageSnapshot.ts:25-67`, `:75-278`; `src/ai/coDirectorBrain.ts:681-685`; `src/rail/AgentRailPanel.tsx:1405-1418`.

### F08 - "Exact Bounds" Are Still Estimates of a Box

Priority: P1, locally reproduced on the pushed source.

A vector path extending to coordinates 1000 by 1000 inside a nominal 0..100 viewBox is reported as 20% wide and inside the safe zone, while its rendered geometry spans 200% of the canvas width. Strokes, repeated copies, path overflow and actual rendered text can exceed the nominal box. The prompt tells the model to trust these measurements as exact.

Required fix: geometry/stroke/repeater-aware world bounds, measured text/assets, group/component bounds and explicit distinction between intentional intra-object overlap and forbidden collision with reading areas. Use conservative estimates when exact measurements are unavailable and label them as estimates.

References: `src/ops/safeZoneEngine.ts:135-223`; `src/ops/lintMotionDoc.ts:18-30`; `src/ai/coDirectorBrain.ts:439-469`, `:685`.

### F09 - "Anti-Slop" Rules Prescribe the Same Composition

Priority: P1, direct source evidence and matching exported coordinates.

The prompts call a specific composition a law: text at x=27, right visual at x=74, width=38, particular entrances, camera sequences and fixed CTA treatment. They require choosing named 3D assemblies and a named background from a small catalog. Storyboard examples predominantly teach domes/dominoes and force a widget/3D assembly per beat. One prompt requires natural prose first while embedded grammars require pure code first.

The second export closely follows these prescriptions: eleven left-text/right-model beats. Source also rewrites some user art choices, for example converting circleOrb into pillLine whenever text is present, instead of treating the rule as advisory.

Required fix: retain technical validity, accessibility and user brand constraints; remove unconditional aesthetic/layout laws and closest-stencil substitution. Generate design intent, hierarchy, composition and construction plans suited to the subject. Constraints should protect the work, not supply the same finished design.

References: `src/openui/motionStageLibrary.ts:432-440`; `src/ai/coDirectorBrain.ts:688-733`; `src/openui/chatRailLibrary.tsx:624-635`; `src/ops/lintMotionDoc.ts:430-558`.

### F10 - Deterministic Fallbacks Discard Authored Visual Intent

Priority: P1, locally reproduced.

Two different storyboard visual descriptions, one about a ceramic object and one about a nurse helping a patient, produce identical fallback Stage code when their title/headline/narration are held constant. The synthesizer ignores whatMovesAndCamera and morphToNext and cycles five fixed 3D assemblies or five widget types. Separate offline storyboards share generic focus/clarity/workflow copy for unrelated niches.

Approved-build failure/shortfall can silently fill missing beats with this code. The resulting output can look like a model's creative decision even when it was generated by the app.

Required fix: surface fallback provenance and require owner consent for a materially different substitute. Prefer preserving the user's work and offering a retry over silently completing a film with generic stencils. If offline mode remains, label it as a deterministic demo/template mode rather than an autonomous creative agent.

References: `src/openui/chatRailLibrary.tsx:697-854`, `:857-1024`; `src/rail/AgentRailPanel.tsx:787-833`.

### F11 - Per-Beat Background Grammar Advertises Invalid Values

Priority: P1, locally reproduced.

Beat's grammar advertises bgMood values such as electricGradient, darkObsidian and editorialCream, but compilation resolves against the different stageMood enum. A probe requesting electricGradient compiles successfully to warmPaper / swissHairlineGrid. Per-beat family/preset controls present in the document are not fully represented by that argument.

Required fix: generate grammar from the real schema, validate unsupported values instead of silently defaulting, and expose complete per-beat background settings. Otherwise apparent model repetition may actually be repeated compiler fallback.

References: BeatComp and per-beat backgroundOverride mapping in `src/openui/motionStageLibrary.ts`; `stageMoodSchema` / `beatBackgroundOverrideSchema` in `src/types/motionDoc.ts`.

### F12 - Phase 4 Vector State Has Two Conflicting Editable Representations

Priority: P1, locally reproduced on the pushed Phase 4 source; not present in the legacy interface in this form.

VectorLayer carries positional arguments and a second authoritative JSON settings string containing the same properties. Changing tuple x from 50 to 65 while retaining settings.x=50 returns ok=true with x still 50. This is consistent with the newly documented precedence, but it is an ambiguous editing interface that can create exactly the user's "nothing changed" experience and increases prompt size.

Required fix: one authoritative agent-facing representation. Prefer explicit typed VectorEdit set operations for edits and a compact state description; keep the old reader only where existing saved outputs require it. Reject contradictory representations instead of silently choosing one.

References: `src/openui/motionStageLibrary.ts:289-303`, `:617-620`, `:1021-1048`.

### F13 - A Valid Partial Film Is Treated as Fulfillment

Priority: P1, supplied complaint plus locally reproduced partial-reference acceptance.

The vector rail says the initial showcase stopped at seven despite promising sixteen. The saved first payload's root lists b1..b16, but that payload defines only b8..b16. Replaying that payload against a clean one-beat base returns ok=true, ten resolved beats and no warnings. This ten-beat result is a controlled replay, NOT a reconstruction of the historical seven-beat state; missing attempt/base-revision data prevents that reconstruction.

Current completion checks are split between the approved-storyboard path and a hard-coded three-beat blob/star/spiral postcondition. There is no general requested-count/semantic-completeness gate. The specialized postcondition can itself inject that same triptych rather than honestly repairing arbitrary requested content.

Required fix: explicit expected beat IDs/counts and content requirements, unresolved-reference errors, transactionally retry missing work, and truthful partial status. Do not append every stale definition in merged source or substitute blob/star/spiral for arbitrary missing content.

References: first showcase AI-flight payload; `src/openui/motionStageLibrary.ts` rawBeats resolution and root recovery; `src/rail/AgentRailPanel.tsx:118-154`, `:787-833`, `:1680-1681`.

### F14 - Audio Defaults and Ephemeral Rejection Memory Encourage Reuse

Priority: P1, export and source evidence.

The eight music presets each map to one fixed recording; these are not eight generative music systems. All supplied projects use warmTactile and two use warmPulse. Sound variation mostly runs after an explicit sound complaint/search. Rejected URLs live in a component ref, not durable project preference/history. Automatic motion events also repeatedly select the same cue families and default whoosh.

Preserving audio during an existing non-audio edit is correct. However, the same current-message audio-intent regex can discard an agent-selected score in a newly-authored openui-stage film when the brief lacks audio keywords. ensureActiveDocAudio can also replace explicitly selected silent/none presets on a later unrelated chat turn; absence of a new silence instruction is not new permission to change prior preferences.

Required fix: distinguish new-film scoring from edits, persist intentional silence and rejection/usage history, select or construct a subject-appropriate sound plan, and verify the actual chosen file/mix. Respect licensing and user assets. Do not claim original music generation without an actual enabled generation tool.

References: `src/audio/openverseAudioClient.ts:50-150`; `src/audio/eventsBus.ts:16-79`, `:140-285`; `src/rail/AgentRailPanel.tsx:271-472`, `:1375-1385`, `:1693-1698`.

### F15 - Unset Brand and User-Authored Brand Are Conflated

Priority: P1, direct export and source evidence.

All three projects retain the same M2 Studio palette and font archetype. Their initial brand ID is custom even though values are app defaults. BrandPalette's description discourages changing colors unless the user explicitly requests it. A free creative brief can therefore inherit the same purple/cyan identity even when the owner supplied no brand.

Required fix: distinguish unset, inherited application default, selected template, imported and user-authored brand sources. Preserve intentional client branding; allow original palettes/fonts when branding is unset. Novelty must not randomly destroy a legitimate shared brand system.

References: `src/store/studioStore.ts` DEFAULT_M2_BRAND and blank-project creation; `src/types/motionDoc.ts` brandKitSchema; `src/openui/motionStageLibrary.ts` BrandPaletteComp; the three export brandKit objects.

### F16 - Duration Contracts Can Be Internally Impossible

Priority: P2, locally reproduced.

buildDurationPacingContract(90) says generate "20 to 18" beats; the 120-second contract says "26 to 18". Other grammar text pushes 2.6-3.8-second beats while duration directives request longer averages. Narration timing may then extend the final document without reconciling the user's requested duration.

Required fix: reconcile duration, beat count, speech rate and readable content once in a validated plan. If constraints conflict, ask or revise the plan rather than issuing impossible instructions. The second attached project's free-duration brief did not impose a 38.6-second hard requirement, so its 78.01-second final length alone is not proof of violating that request.

References: `src/ai/coDirectorBrain.ts:308-333`; BeatComp descriptions; voice timing/sync paths.

### F17 - Excessive Prompting and Short History Undermine Both Quality and Latency

Priority: P2, locally measured and source-confirmed.

The measured pushed-source system prompt is 48,384 characters for an audit blank project and 110,711 for the supplied showcase context, before the separate user-history payload. The same probe on legacy source is 46,119 / 65,839 characters. A four-characters-per-token estimate puts the latter current context at roughly 27.7k tokens; that is NOT a provider-tokenizer measurement. Full vector JSON accounts for much of the increase.

All stage grammar, storyboard grammar, many prescriptive examples and a full film program are sent even for small edits. Meanwhile only the last ten conversational entries are formatted as recent history, and edit authorization ignores that history entirely. Model discovery stores some context limits but the request path does not budget or route context from them.

Required fix: task-specific tool schemas/context, relevant-beat inspection, concise persistent design/intent state and capability-aware token budgets. Do not trade context quality for more "think faster" instructions. Preserve actual compiler/asset facts while removing duplicated defaults.

References: `src/ai/coDirectorBrain.ts:599-675`, `:743-753`; `src/rail/AgentRailPanel.tsx:1394-1426`; `src/ai/discoverModels.ts`; `api/ai/[...path].js:324-349`.

### F18 - Diagnostics Lack Provenance and Mix Other Projects' Metadata

Priority: P1 for export privacy boundaries; P2 for debugging quality. Export and source-confirmed.

The export modal overrides version-aware metadata with the static milestone M6-WebCodecs-Cinema-Video-Export. Files do not identify the exact release commit. Retry chains, finish reasons, snapshot evidence, targeted revision, actual field diffs and truthful no-op/rejection status are missing or incomplete.

The second and third exports each contain UI events referring to other project IDs/titles. The exporter takes a global recent UI ring buffer instead of a project-scoped one. This is unintended disclosure of other same-browser project metadata when sharing an export, not evidence of cross-account access or leaked API keys.

Required fix: project/turn/attempt/revision scoped diagnostics, app version/commit, explicit provenance of model versus app-generated material and project-filtered logs. Keep secret redaction, minimize retained bodies/media, and make sharing scope visible to the owner.

References: `src/shell/ExportFlightModal.tsx:31`, `:149-157`; `src/export/projectJson.ts:49-76`; `src/types/motionDoc.ts:1072-1119`; supplied diagnostics.uiInteractionLog arrays.

### F19 - Version Enforcement Is Local and Incomplete

Priority: P2, directly inspected.

The inactive checkout hook problem is documented above. Even when active, the current pre-commit hook bumps/stages package.json only, not package-lock.json and not an actual Git tag. A client hook is not a server-side release guarantee. Display version derivation also uses commit count, which is not a substitute for an explicit release source of truth.

Required fix after approval: one version transaction for manifest/lock/display/tag, CI checks that reject mismatches, no auto-overwriting published tags and a documented release check. AGENTS.md now records the owner's permanent increment requirement; the two authorized deliveries are bumped explicitly rather than relying on a hook.

References: `.githooks/pre-commit`; `scripts/bump-version.mjs`; `src/version.ts`; `vite.config.ts:13-43`.

### F20 - Existing QA Certifies Mechanics, Not Creative Fulfillment

Priority: P2, export facts and reproduced counterexample.

A disassembled four-part vector probe earns 100/100 under the old healer. The supplied rail repeatedly shows QA 100 while the owner cannot recognize the intended object, and rejected patches still receive badges. Unit success does not measure whether a rocket reads as a rocket, a requested morph exists, a story is original or the full request was fulfilled. Named transitions and nouns such as "orb becomes a heart" are not proof that corresponding mesh/path deformation was created.

The current 153-test suite passing is a useful regression baseline, not a claim that these newly identified behaviors are correct or that the user's screenshots are satisfactory.

Required fix: separate validity, safety, fulfillment, visual quality, diversity and export parity results. Preserve deterministic math tests and add intent/visual acceptance fixtures rather than weakening tests to keep a 100 score.

References: `src/ops/lintMotionDoc.ts`; `src/openui/chatRailLibrary.tsx:651-690`; supplied QA cards and rails; companion reproduction evidence.

## Already Fixed Versus Still Open

The old four-part composition probe starts all components at y=50. Legacy healing moves them to y=23.3, 41.1, 58.9 and 76.7, labels the action a clean de-collision and scores it 100. Pushed Phase 4 leaves all four y coordinates at 50 with no automatic rewrite. This specific destructive vector-layout behavior is already addressed by Phase 4 and must not be reintroduced by the proposed cleanup.

The same ungrouped overlapping probe receives 82 under current QA. This is a residual distinction to fix: intentional construction overlap should be modeled as a named component/group, while collision with readable text must remain protected. Simply suppressing every overlap warning is not a valid fix.

Phase 4 also supplies real path operations, masks, gradients and symbols. Those should be used as original construction tools, not reduced to choosing one of a few fixed presets. F01-F20 identify remaining issues or limits; no fixes for them were implemented during this audit.

## Recommendation on 3D

I support removing the built-in 3D object catalog from default/new agent creation. I do not recommend deleting Three.js, schemas and legacy renderers in one unreviewed sweep. That would damage the supplied twelve-model project and existing exports without addressing repeated cards, palettes, sound or layout coercion.

| Option | Meaning | Assessment |
| --- | --- | --- |
| A - Retire built-in foreground stencils | Remove catalog objects and 3D-like widget substitutes from new Add/command/agent/template flows; keep old project decode/render/export. Decide separately whether custom GLB, 3D typography and 3D backgrounds remain authorable. | Recommended minimum; directly addresses the owner's repeated-object complaint without silent data loss. |
| B - Pause all new 3D authoring | Disable built-in objects, new GLB imports and new 3D text; include 3D backgrounds too if the owner explicitly wants no newly authored 3D at all. Preserve compatibility for saved projects. | Coherent 2D/vector-first product direction, but broader than merely removing the catalog. Requires explicit scope approval. |
| C - Hard-delete all 3D support | Remove renderers/dependencies/schema support and convert or retire old documents. | Not recommended as the first pass. Requires backups, migration previews, explicit conversion consent and parity checks. |

Creating an original vector illustration from geometry is achievable with the existing Phase 4 engine. Creating arbitrary original 3D meshes is NOT an existing capability and must not be promised as an automatic replacement. A future custom-3D phase would need its own bounded scene/mesh representation, safety limits, editable outputs and visual/export acceptance tests. Never execute arbitrary model-authored JavaScript to fake that capability.

### Removal Impact Map

| Area | Integration Points That Must Be Audited Together |
| --- | --- |
| Capability/schema | `src/types/motionDoc.ts:62`, `:189-240`, `:512-536`; model3d kind, assemblies, CustomGlb, material and render mode enums. |
| Hidden substitutes | Widget kinds ClayDominoChain, ExpressiveClayOrb and Text3DMonument also exist. Removing only Model3DLayer leaves similar preinstalled visuals under WidgetLayer. |
| UI entry points | `src/inspector/ComponentPalette.tsx` built-in list and GLB upload; InspectorPanel 3D properties; CommandPaletteModal model creation; look/render-mode controls. |
| AI contract | Model3DLayer registration, parser/serializer, preset inventory, default/closest-assembly choices, storyboard examples, keyless generator and retry fallback. |
| Stage/runtime | `src/stage/three/ThreeVolumetricStage.tsx`, `dioramaAssemblies.ts`, `sdfMesh.ts`, `text3dGeometry.ts`, `materials3d.ts`, `instancedWorlds3d.ts`; camera, lights, shadows and 3D backgrounds. |
| Export/compatibility | `src/export/videoExportEngine.ts` offscreen Three rig, poster/thumbnails, snapshots, project import/normalization, saved template references and old project playback. |
| Audio/QA | model3d-specific entrance cues and totals, spatial estimates, foreground/background harmony rewrites and release tests. |
| Product surface | Starter projects, landing page showcases, capability claims, onboarding, documentation, dependency chunks and tests. |

Legacy read compatibility has a concrete reason here: the supplied 12-beat project contains twelve model3d layers. If the owner chooses strict removal even for old projects, conversion must be an explicit migration, not silently dropped content.

## Proposed Build Order

Nothing in this section is implemented or approved yet.

1. **Safety and truthful receipts:** fix F01-F05, preserve IDs/properties/locks across all kinds, isolate previews, scope generation to a project/revision and make Stop/failure/rejection genuinely atomic. Add failing regression cases before fixes.
2. **Transport and observation:** fix F06-F08 and F18, keep every attempt's provenance, respect capability/timeout limits, capture the requested beat/frame faithfully and stop claiming image access when none was sent.
3. **Approved 3D retirement:** implement the chosen A/B scope across every entry point, prevent silent stencil reintroduction by fallback, and keep or explicitly migrate legacy render/export paths. Use a reversible capability gate before deleting modules.
4. **Creation-first design contract:** replace fixed x/y/font/object laws with a subject-specific design plan and editable construction using paths, groups, typography, diagrams and symbols. Use one authoritative agent property representation; add general fulfillment checks and remove fake deterministic content completion.
5. **Brand and audio intent:** preserve real brands and intentional silence, permit original design choices when unset, persist usage/rejection history and create a deliberate score/cue plan instead of defaulting to warmPulse plus warmTactile.
6. **Diversity and release gate:** evaluate distinct niches and user-selected styles across at least two configured providers, with visual/semantic checks as well as structural tests. Ship versioned, reversible changes only after fixtures and final owner acceptance pass.

## Required Acceptance Tests

| Test Family | Pass Criteria |
| --- | --- |
| Transaction ownership | A late result cannot touch another project, overwrite a newer manual edit, restore an undone generation or continue after navigation/cancel. |
| Property preservation | An audio-only edit preserves every non-audio field and ID for text, metric, widget, shape, vector, logo and legacy 3D layers. Locked content remains locked. |
| Honest status | Invalid, partial, rejected and no-op operations never say Applied. Receipts identify actual changed objects/fields and actual verification outcomes. |
| Intent and targeting | Negated deletion remains forbidden; approved contextual consolidation works without magic words; a resize validates the requested object/beat, not the first layer. |
| Provider recovery | Slow first-token, idle, partial, error, length-limit, ordinary JSON, SSE and cancelled cases yield correct completion state and full attempt/error telemetry. No unbounded retries. |
| True observation | Snapshot metadata identifies the requested project/beat/revision/frame; visual input is faithful; a text-only call never claims to inspect an image. |
| Vector construction | A recognizable grouped rocket/house/dial retains intentional internal overlap while staying clear of text. Actual path/stroke/repeater bounds, not nominal boxes alone, determine safety. |
| Complete fulfillment | A requested 12/16/20-beat film cannot succeed with missing references or generic filler. Requests for 90/120 seconds cannot create inverted count ranges. |
| 3D policy | Every new-authoring path respects the chosen retirement scope, including widgets, commands and fallbacks. Existing supplied 3D projects still load/render/export or undergo an approved previewed migration. |
| Diversity | Unrelated niche briefs are not forced into one two-column template or the same palette/music/object set. Shared branding requested by a user stays consistent. Variation must serve meaning, not random novelty. |
| Export privacy | A single-project export cannot include another project's private metadata or any provider credentials; it records exact app version/commit and material provenance. |
| Release process | Manifest, lockfile, displayed version and pushed tag agree; hook availability cannot silently defeat the version rule; full regression/build/audit and desktop/mobile acceptance pass. |

Use a fixed set of meaningfully different briefs for the creative evaluation, for example an accessible community clinic, hand-built ceramics, agricultural education, a quiet memorial, a financial explainer and an expressive music announcement. Test both free-direction prompts and explicit style/brand prompts. Human recognition of the intended subject is required; a layout score cannot substitute for that judgment. Any live-provider evaluation is separately opt-in and must not expose raw private conversation/media across users.

## Execution Record and Next Action

- Completed: Phase 4 committed/pushed as `c0bafa5`, `v0.07.80`; 153 tests, production build and dependency audit passed before that push.
- Completed: owner brief/version policy preserved in Git, all attachments analyzed, pre/post-Phase-4 behavior compared, and current defects reproduced with no live AI calls.
- Documentation delivery `v0.07.81` contains this report, derived evidence and handoff instructions; its exact commit is identified by the corresponding Git tag. Agent/runtime/3D behavior is unchanged from the Phase 4 push.
- Not done or approved: deleting 3D features, rewriting prompts/fallbacks, implementing the listed bug fixes, replacing the agent's architecture, or claiming final visual acceptance.

Historical next action at the audit close was to await the owner's choice of 3D scope and explicit approval of the safety-first build order. The later approved bounded retirement and compatibility policy is recorded in `CREATIVITY FIXES - Implementation and Verification.md`. Any further 3D policy or capability work is assigned to R5 for owner-started evaluation; residual creative/provider acceptance maps to R0/R4. The old caution to use duplicated projects describes the pre-v0.07.82 risk, not a current replacement for the shipped transaction safeguards.
