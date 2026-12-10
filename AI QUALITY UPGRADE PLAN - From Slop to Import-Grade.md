# AI Quality Upgrade Plan — Closing the In-Studio vs Import Gap

> **Owner complaint (2026-12-10):** in-studio providers still produce generic "AI slop"
> despite marketplace taste skills; external LLMs produce better projects that import cleanly.
> **Status:** diagnosis complete; fixes below are proposals — build only on owner go-ahead
> (per REMAINING-WORK.md rules). Agents that own each fix are named.

## Why external imports beat in-studio builds today

| # | Cause | Evidence | Owner agent |
|---|-------|----------|-------------|
| 1 | **Zero few-shot examples** — `examples: []` in `generateSystemPrompt`; models imitate examples far more than rule lists | `src/openui/motionStageLibrary.ts:507` | m2m-ai-prompt-engineer |
| 2 | **Rule-soup prompt** — ~11 mega-sentences (`additionalRules`) + co-director block; weak models spend tokens parsing rules instead of designing. Log shows a 15s stream timeout with 0–252 visible chars | `motionStageLibrary.ts:480-505`, `coDirectorBrain.ts` engineDsl | m2m-ai-prompt-engineer |
| 3 | **Taste skill arrives diluted** — the lock sends palette/fonts/motion signature, only `slice(0,2)` bans, and component **IDs only** (no layout recipes); skill is opt-in per project and absent on new films unless selected | `coDirectorBrain.ts` `formatActiveTasteSkillLock` | m2m-ai-prompt-engineer |
| 4 | **Blind authoring for non-vision models** — the 3-frame review pass (`reviewCommitted`) runs only when `vision()` is true; text-only providers ship unreviewed first drafts | `AgentRailPanel.tsx:945,1222` | m2m-ai-prompt-engineer |
| 5 | **Blind judge is manual-only** — `runBlindJudge` fires only from the critique button; never gates a commit, so `judgeFixPolicy`'s revise loop never runs in normal builds | `AgentRailPanel.tsx:1610` | m2m-ai-prompt-engineer |
| 6 | **Output budget squeezed** — `available = contextLength − prompt/3 − 512`, output capped 24k; a bloated prompt + 26k-char scene slice (`slice(0,26000)`) truncates multi-beat builds, forcing chunked one-beat-at-a-time mode | `AgentRailPanel.tsx` `request()`, `motionStageLibrary.ts` contextSections | m2m-ai-prompt-engineer |
| 7 | **External LLMs get the guide pack, in-studio models get a summary** — `public/llms-full.txt` is ~123k chars of worked recipes/schema; in-app prompt is a compacted subset. Imports are authored with the full manual open | `public/llms-full.txt`, `scripts/build-llm-pack.mjs` | m2m-ai-prompt-engineer |

## Ranked fixes (highest leverage first)

1. **Few-shot canon (S):** add 2 tiny gold examples (one strong beat, one edit batch) to `examples`
   and/or as a cached block. Single biggest quality jump per token.
2. **Auto judge-gate on commit (M):** run blind judge after build commits (text descriptions are
   enough — no vision needed); on fail, one revision round with the judge's concrete issues,
   then `ask-owner`. Reuses existing `judgeFixPolicy`.
3. **Visual review fallback for text models (M):** when no vision, review against the structured
   scene + design-audit notes instead of skipping review entirely.
4. **Skill lock enrichment (S):** send full bans + one worked layout recipe per skill + plate
   examples; make a skill (or auto-deal from brief) mandatory on new films.
5. **Prompt diet (M):** move rare rules (3D catalogs, audio enums) into a lazy block loaded only
   when the turn needs them; keep the always-on block under ~6k chars.
6. **"Import-grade" self-check (S):** QA score already computed (`lintMotionDoc`, design audit) —
   feed sub-threshold reasons back as a correction round automatically.

## How agents run in parallel from now on

| Agent | File | Use for |
|-------|------|---------|
| m2m-quality-auditor | `.claude/agents/m2m-quality-auditor.md` | read-only diagnosis with evidence |
| m2m-ai-prompt-engineer | `.claude/agents/m2m-ai-prompt-engineer.md` | prompt/skill/judge fixes (this plan) |
| m2m-engine-implementer | `.claude/agents/m2m-engine-implementer.md` | scoped engine features |
| m2m-release-verifier | `.claude/agents/m2m-release-verifier.md` | full gate ladder before ship |
| (existing) release-and-ship | `.agent/skills/release-and-ship/` | bump → verify → commit → tag → push |
| (existing) watch-and-upgrade-critic | `.agent/skills/watch-and-upgrade-critic/` | reference-video critiques |

Suggested parallel split for fix #1+#2: auditor verifies current prompt char counts per block
while prompt-engineer drafts the examples; verifier runs the suite after landing.
