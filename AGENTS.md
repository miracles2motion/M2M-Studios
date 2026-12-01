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
- The proposal to remove preinstalled 3D objects is NOT final approval. Do not remove catalog objects, renderers, Three.js dependencies, templates or compatibility for saved projects until the owner reviews the audit and explicitly authorizes building.
- Do not begin the proposed bug-fix/creativity upgrade implementation during the audit. Version/release bookkeeping and audit documentation are authorized now.
- Raw attached projects remain in the workspace uploads directory, outside the repository. Commit only redacted findings and minimal supporting excerpts, not raw conversations, inline media or credentials.
