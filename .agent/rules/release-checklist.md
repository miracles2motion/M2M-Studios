---
trigger: always_on
---

# M2M Studio Auto-Release Checklist

Whenever code, schema, or rendering changes are made in `M2M-Studios`:
1. Update `public/docs/m2m-project-json-spec.md` (and any relevant docs) to reflect the new or changed schema/engine behavior.
2. Check and update the in-app AI agent (`src/openui/motionStageLibrary.ts` / `src/ai/`) so its system prompt, layer schemas, and tools stay 100% in sync with all studio tabs, settings, and features, and verify `src/__tests__/agentPromptParity.test.ts` passes.
3. Run `npm run version:bump` to increment the patch version and synchronize `package.json` / `package-lock.json` / displayed version.
4. Run `node scripts/build-llm-pack.mjs` to rebuild the generated LLM documentation pack.
5. Run `npm run check:version`, `npm run test:release`, `npm run check:tokens`, `node .\node_modules\typescript\bin\tsc --noEmit`, relevant Vitest tests (including `agentPromptParity.test.ts`), and `node .\node_modules\vite\bin\vite.js build`.
6. Commit, create the matching `vX.XX.XX` tag, and push `main` and the tag to `origin` automatically without waiting for the user to ask.
