---
trigger: always_on
---

# M2M Studio Auto-Release Checklist

Whenever code, schema, or rendering changes are made in `M2M-Studios`:
1. Update `public/docs/m2m-project-json-spec.md` (and any relevant docs) to reflect the new or changed schema/engine behavior.
2. Run `npm run version:bump` to increment the patch version and synchronize `package.json` / `package-lock.json` / displayed version.
3. Run `node scripts/build-llm-pack.mjs` to rebuild the generated LLM documentation pack.
4. Run `npm run check:version`, `npm run test:release`, `npm run check:tokens`, `node .\node_modules\typescript\bin\tsc --noEmit`, relevant Vitest tests, and `node .\node_modules\vite\bin\vite.js build`.
5. Commit, create the matching `vX.XX.XX` tag, and push `main` and the tag to `origin` automatically without waiting for the user to ask.
