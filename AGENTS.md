# Repository Working Rules

## Releases and Versions

- The owner requires a version increment for every commit/release delivered to GitHub. Never push a new delivery with the previous displayed engine version.
- Use the repository versioning script, synchronize package-lock.json, and verify package.json, lockfile metadata and the displayed vX.XX.XX tag agree before committing and pushing.
- Inspect hook configuration rather than assuming hooks run. Do not bypass hooks or silently change their configuration or executable bits.
- For an authorized release push, create and push the matching vX.XX.XX Git tag. Do not overwrite tags, force-push, or include unrelated worktree changes.
- Keep credentials out of Git, Git remote URLs, command-line arguments, logs, documentation and exported diagnostics. Use the local gitignored environment only through process environment/credential input.

## Active Owner Request - 2026-12-01

- Push the implemented Phase 4 work first, with an incremented version.
- Investigate creativity loss, repeated backgrounds, palettes, sounds and preinstalled 3D assemblies across providers/projects using the three supplied project exports and the existing source/history.
- Persist the evidence, defects, recommendations, risks, proposed tests and implementation order in `CREATIVITY AUDIT - Findings and Upgrade Proposal.md` so the investigation survives context loss.
- The owner has now approved implementing F01-F20. Retire built-in foreground 3D assets and equivalent preinstalled widget stencils from NEW authoring, while keeping USER GLB UPLOADS enabled. Preserve legacy decoding/rendering/export and the Three.js infrastructure needed by uploads and existing projects. This is not permission for destructive saved-project migration.
- Remove the 15-second retry cutoff and forced "thinking off" / "think faster" model instructions. Use longer progress-aware, bounded provider budgets and truthful completion/error reporting, not unbounded execution.
- Raw attached projects remain in the workspace uploads directory, outside the repository. Commit only redacted findings and minimal supporting excerpts, not raw conversations, inline media or credentials.

## Audit Handoff

- Phase 4 source is pushed as `c0bafa5`, tag `v0.07.80`. The subsequent `v0.07.81` delivery is documentation/evidence/version bookkeeping, not implementation of the proposed fixes.
- The completed report records F01-F20 and an approval-gated build order. Read it and its reproduction evidence before changing agent behavior or retiring 3D.
- Highest-priority reproduced issues include stale/cross-project agent commits, non-vector property/lock loss, misleading applied status, and ambiguous regex authorization. Preserve user work before increasing creative autonomy.
- The old vector auto-healer's art-separation behavior is already prevented by Phase 4. Do not reintroduce it or misdiagnose Undo-restored 3D as failed removal.
- Implementation is approved under the scope above. Record progress and verification in `CREATIVITY FIXES - Implementation and Verification.md`. Keep the two pre-existing hook/script executable-bit changes untouched; release safety must not depend on local hooks being installed.

## Phase 5 Owner Request

- Review the supplied titanium lamp project and record improvements without silently changing its accepted final design. Raw exports stay outside Git.
- Push the review checkpoint with an incremented version, then complete Phase 5 Motion Systems in the same engineering pass. Record scope, implementation and final verification in `PHASE 5 - MOTION SYSTEMS.md`.
- Use one deterministic motion evaluator for all visual preview/export surfaces and explicit stable-ID motion operations for the user and agent. Do not mistake entrance presets for independently timed keyframes or claim unmeasured voice-word synchronization.
