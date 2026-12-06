---
name: release-and-ship
description: >-
  Automatically runs the M2M Studio release, version-bump, verification, commit,
  tagging, and git push workflow whenever code, schema, docs, or rendering
  changes are ready to ship.
---

# M2M Studio Release & Ship Agent Workflow

Follow `M2M-Studios/.agent/rules/release-checklist.md` end-to-end without waiting for the user to ask:

1. **Docs & Agent Parity**
   - Ensure `public/docs/*.md` and `src/openui/motionStageLibrary.ts` reflect any schema/engine/UI changes.
2. **Version Bump & LLM Pack**
   Run inside `M2M-Studios`:
   ```powershell
   npm run version:bump
   node scripts/build-llm-pack.mjs
   ```
3. **Verification Gates**
   Run inside `M2M-Studios` (note: invoke `tsc`, `vitest`, and `vite` directly via `node ./node_modules/...` on Windows because `&` in the parent folder path breaks `npx`/`cmd.exe` wrappers):
   ```powershell
   npm run check:version
   npm run test:release
   npm run check:tokens
   node ./node_modules/typescript/bin/tsc --noEmit
   node ./node_modules/vitest/vitest.mjs run src/__tests__/agentPromptParity.test.ts
   node ./node_modules/vite/bin/vite.js build
   ```
4. **Commit, Tag & Push**
   - Stage all changes (`git add -A`), verify `git status --short` has no stray temp files, and commit with a clear conventional message (`feat(...): ... & vX.XX.XX release`).
   - Create the matching annotated/lightweight tag `vX.XX.XX` matching `package.json`.
   - Push `main` and tags in one command:
     ```powershell
     git push origin main --tags
     ```
