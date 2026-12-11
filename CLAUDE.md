# Token Discipline — M2M Studio (standing rules, override exploration habits)

Goal: spend tokens on studio code changes, not on re-learning the repo. Yesterday's ~62M-token spend bought mostly re-reading. These rules are mandatory unless the owner explicitly names a file/topic in the current message.

## 1. Read budget per task
- Default: read **≤3 files fully** before acting. Everything else: `grep`/`Glob` to a line/symbol, then read only that range (`offset`+`limit`).
- Never `cat`/read a file >300 lines whole. Use search first, read the matching range.
- Never dump whole command output: pipe through `| tail -n 30`, `| head -n 50`, or `grep` for the error. Full Vitest/Playwright/CI logs are read via targeted grep (`grep -B2 -A20 "FAIL\|Error"`), never streamed whole.
- Never re-read a file already read/edited this session. Re-read a changed file only if its edit failed or tests contradict the edit.
- Prefer one combined Bash call (several `echo ---` sections) over many round-trips.

## 2. DO NOT READ (historical archive — read only if owner names it)
These are completed audits/proposals/diagnoses. They are **evidence archives, not instructions**. Searching them is also banned by default (they pollute results with stale claims):
- `*AUDIT*.md`, `*DIAGNOSIS*.md`, `*RESEARCH*.md`, `*PROPOSAL*.md`, `PHASE *.md`, `NEXT-GEN*.md`, `FOUNDATION*.md`, `IMPLEMENTATION PLAN*.md`, `upgrade.md`, `CONTEXT RESEARCH*.md`, `CREATIVITY *.md`, `M2 VECTOR*.md`, `TITANIUM LAMP*.md`, `production ready.md`, `AI QUALITY UPGRADE PLAN*.md`, `AGENT OUTAGE FIX*.md`
- `docs/archive/**`, `test-results/**`, `playwright-report/**`, `dist/**`, `coverage/**`, `node_modules/**` (already gitignored build/test output)
- Raw user projects/exports outside the repo, `.m2m/` scratch, `Unselected files/`, `uploads/`

When a historical claim matters, `REMAINING-WORK.md` (R0 gates) is the single source of truth — read its relevant section only. If a legacy doc contradicts code, code wins.

**Phase E (v0.10.38+): all of the above archive docs were MOVED out of the repo to `../m2m-archive-2026-12-11/`** (sibling folder next to `M2M-Studios`, not tracked). They are not in this repo anymore — do not search for them, do not expect them in git history tips. If the owner explicitly names one, read it from that archive path. Repo root now contains only: `AGENTS.md`, `CLAUDE.md`, `DESIGN.md`, `README.md`, `REMAINING-WORK.md`, `ACCEPTANCE-CHECKLIST.md`. `docs/examples/*.json` are live test fixtures and stay.

## 3. Canonical entry points — start here, not by browsing
| Question | Read (range only) |
|---|---|
| What's left / owner gates | `REMAINING-WORK.md` |
| Release rules | `AGENTS.md` (38 lines, already loaded) |
| Schema/types | `src/types/motionDoc.ts` |
| Store/persistence | `src/store/studioStore.ts`, `src/persist/db.ts` |
| AI prompt/co-director | `src/openui/motionStageLibrary.ts`, `src/ai/coDirectorBrain.ts` |
| Marketplace skills | `src/marketplace/tasteSkillsRegistry.ts`, `skillAuthoringGuide.ts` |
| Stage/export | `src/stage/StageViewport.tsx`, `src/export/videoExportEngine.ts` |

Repo structure is known — do **not** re-survey (`ls`, `find`, `wc`, tree) unless the task is explicitly about structure or files were just added.

## 4. Search discipline
- `Grep` with a tight pattern + `path`/`glob` narrowed to the subsystem. Never repo-wide grep for common words (`export`, `layer`, `motion`) without narrowing.
- Exclude archive docs from searches: scope `path` to `src/` (or the touched subsystem) by default.
- One search → read range → edit. No exploratory search chains ("let me also check…") without a concrete hypothesis.

## 5. Delegation & parallelism
- Code-writing stays in the main session (avoids re-reading context in subagents).
- Read-only sweeps (audits, "find all X") → subagent with a narrow brief; its summary returns, raw dumps don't enter main context.
- Never spawn a subagent for a question greppable in <3 calls.

## 6. Verification economy
- Run the **narrowest** gate that proves the change (targeted test file / `tsc` on touched code), then the full release ladder once at ship time — not both repeatedly.
- Windows `&` in path breaks npm/npx wrappers → direct binaries only: `node ./node_modules/typescript/bin/tsc --noEmit`, `node ./node_modules/vitest/vitest.mjs run <file>`, `node ./node_modules/vite/bin/vite.js build`.
- Cap every test/build command's output (`| tail -n 40`). A failing command: grep its output for the first error, fix, re-run targeted only.

## 7. Session hygiene
- No preamble/restating/summaries of what was just read. Act, then report in ≤5 lines unless detail is asked.
- If a task needs >~15 reads, stop and say why before continuing — that's the signal context is being burned, not spent.
- New lessons go to the memory files, not into re-reading old docs.

## Docs-drift hard rule (Phase A, enforced)
Any commit touching `src/types/motionDoc.ts`, `src/openui/`, `src/ai/`, or `src/marketplace/` MUST in the same commit: (1) run `node scripts/build-llm-pack.mjs`, (2) stage the rebuilt `public/` pack, (3) keep `src/__tests__/agentPromptParity.test.ts` green. The pre-commit hook blocks otherwise when sources changed without staged pack files; CI `docs:check` (in `check:all`) fails on stale generated files and on any validator enum missing from the generated Appendix A enum index. Never hand-edit generated twins (`public/*.txt/.html`, `public/docs/*.txt/.html`) - edit the `.md`/core sources and rebuild.
