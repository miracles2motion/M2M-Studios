# Repository Working Rules

## Releases and Versions

- Product/code releases delivered to GitHub require a version increment; never ship product changes with the previous displayed engine version. Documentation-only roadmap/status cleanup does not bump the app or guide-pack version unless the owner explicitly authorizes a release.
- Use the repository versioning script, synchronize package-lock.json, and verify package.json, lockfile metadata and the displayed vX.XX.XX tag agree before committing and pushing.
- Inspect hook configuration rather than assuming hooks run. Do not bypass hooks or silently change their configuration or executable bits.
- For an authorized release push, create and push the matching vX.XX.XX Git tag. Do not overwrite tags, force-push, or include unrelated worktree changes.
- Keep credentials out of Git, Git remote URLs, command-line arguments, logs, documentation and exported diagnostics. Use the local gitignored environment only through process environment/credential input.

## Historical Owner Request - 2026-12-01 (completed)

> The investigation, approved F01-F20 implementation slice and Phase 5 implementation below are completed historical scope, not active authorization for further implementation or a version bump. Current implementation status, owner-acceptance gates and remaining work are controlled by [`REMAINING-WORK.md`](REMAINING-WORK.md). Phase 4–10 owner checks remain open as listed under R0; automated tests and merged changes do not substitute for owner acceptance.

- The Phase 4 implementation was pushed first with its release bookkeeping.
- The creativity audit investigated repeated backgrounds, palettes, sounds and preinstalled 3D assemblies across providers/projects, using the supplied exports and existing source/history.
- Evidence, defects, recommendations, risks, tests and the implementation order were recorded in `CREATIVITY AUDIT - Findings and Upgrade Proposal.md`.
- The owner subsequently approved F01-F20. The delivered change retired built-in foreground 3D assets and equivalent preinstalled widget stencils from new authoring while retaining user GLB uploads, legacy decoding/rendering/export and required Three.js infrastructure. Destructive saved-project migration was not authorized.
- The delivered provider fixes removed the short retry cutoff and forced "thinking off" / "think faster" instructions, replacing them with progress-aware bounded budgets and truthful completion/error reporting.
- Supplied projects remain outside the repository. Keep raw conversations, inline media and credentials out of Git; commit only redacted findings and minimal supporting excerpts.

## Historical Audit Handoff (completed)

- Phase 4 source is pushed as `c0bafa5`, tag `v0.07.80`. The subsequent `v0.07.81` delivery is documentation/evidence/version bookkeeping, not implementation of the proposed fixes.
- The report records F01-F20 and the approval-gated build order used for the delivered fixes. Treat its findings as historical evidence; use `REMAINING-WORK.md` and a current implementation/test audit before scoping further changes.
- Highest-priority reproduced issues include stale/cross-project agent commits, non-vector property/lock loss, misleading applied status, and ambiguous regex authorization. Preserve user work before increasing creative autonomy.
- The old vector auto-healer's art-separation behavior is already prevented by Phase 4. Do not reintroduce it or misdiagnose Undo-restored 3D as failed removal.
- The approved implementation is recorded in `CREATIVITY FIXES - Implementation and Verification.md`. Do not infer authorization for additional work from this historical handoff. Keep the two pre-existing hook/script executable-bit changes untouched; release safety must not depend on local hooks being installed.

## Historical Phase 5 Owner Request (implementation delivered)

- The titanium lamp review was recorded without changing its accepted final design; raw exports stay outside Git. Its motion scenarios are now the R0.2 owner-acceptance gate.
- Phase 5 Motion Systems was implemented and verified in the same delivery sequence and documented in `PHASE 5 - MOTION SYSTEMS.md`. The current roadmap, not this historical request, controls any future implementation scope.
- A deterministic motion evaluator and stable-ID user/agent operations are shipped. Treat their shared preview/export state, explicit keyframes and truthful speech-word timing as regression and R0.2 acceptance requirements.

## v0.12.04 Release Bookkeeping

- Weighted/nested auto-layout and recursive global/Stage/Canvas geometry share one layout model; typography QA heals short pills and indivisible-word overflow without splitting words.
- Local contrast, hidden matte sources and native grouped matte previews share Stage/Canvas semantics. Approved plan beat durations are preserved through Build, voiceover and export; owner-selected silence is never auto-enabled.
- Verification: `npm run check:all` (release metadata, typecheck, tokens, Skills, docs, motion QA, Vitest and Vite/PWA); tag `v0.12.04` matches package/lock `0.12.4`.

## Standing Auto-Release Rule

- Whenever authorized code/schema/engine changes are completed, automatically update `public/docs/m2m-project-json-spec.md` and keep the in-app AI agent (`src/openui/motionStageLibrary.ts` / `src/ai/`) in sync with all studio features/settings (verified by `src/__tests__/agentPromptParity.test.ts`), run `npm run version:bump`, run `node scripts/build-llm-pack.mjs`, verify (`check:version`, `test:release`, `check:tokens`, `tsc --noEmit`, Vitest, `vite build`), commit, tag `vX.XX.XX`, and push `main` + tag to `origin` without requiring the user to repeat these steps.
