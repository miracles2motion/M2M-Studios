# Creativity Fixes - Implementation and Verification

> **Historical implementation record:** the approved F01–F20 remediation slice shipped in v0.07.82. This document is evidence of delivered behavior, not active authorization for additional changes or a separate backlog. Current owner gates and residuals are mapped in [`REMAINING-WORK.md`](REMAINING-WORK.md); code/tests do not replace owner acceptance.

## Approved Scope at the Time

The owner approved implementation of the documented F01-F20 fixes after reviewing the audit. Built-in foreground 3D catalog assets and equivalent preinstalled widget stencils are retired from new authoring. User-provided GLB uploads remain supported. Existing documents retain load, playback and export support; no automatic destructive migration is authorized. Existing rendering/background infrastructure is retained where required.

The owner explicitly rejected silencing models because of a fifteen-second delay. Remove forced thinking-off/speed instructions and the short retry deadline. Replace these with progress-aware bounded waits, correct cancellation and honest error/completion states.

## Engineering Sequence

1. Project/revision-bound transactions, isolated previews, cancellation and truthful receipts.
2. Lossless identity/property serialization, explicit editing operations and scoped replacement confirmation.
3. Provider transport/provenance, progress-aware waits and faithful, truthful observation.
4. Central new-authoring policy that retires built-in assets without blocking user GLB uploads or legacy rendering.
5. Creation-first prompts and grammar, no silent generic completion, correct background/duration constraints, brand/audio intent and scoped diagnostics.
6. Regression/browser/release checks, version increment and authorized GitHub delivery.

## Status

Engineering delivery finalized as `v0.07.82`. The audit and its reproduction evidence remain historical baseline records; this document records the implemented changes and actual release checks. At that delivery date Phase 5 had not started; it has since shipped, and its owner acceptance remains R0.2 in `REMAINING-WORK.md`.

## Delivered Changes

| Area | Implementation |
| --- | --- |
| Transactions and receipts | Project/base-document-bound generation IDs, separate previews, stale/cross-project rejection, cancellation and explicit confirmation for destructive substitutions. Only committed changes receive an applied receipt. |
| Identity and properties | Canonical Layer/Scene representation and stable-ID deep-partial edits preserve unrelated layer properties. Locks and uploaded asset references are validated before commit. Conflicting legacy vector representations are rejected. |
| Provider transport | Removed short retry cutoffs and forced thinking-off instructions. Initial/idle progress budgets are 90 seconds, overall client budget 240 seconds, with bounded configuration. JSON/SSE completion and error reasons are preserved. Hosting-plan limits still apply. |
| Observation and geometry | Read-only beat/frame inspection, canonical-renderer snapshots when vision is enabled, explicit no-image language otherwise, and SVG ink/stroke/repeater-aware vector bounds. |
| Original authoring | Removed mandatory composition recipes and silent generic-film completion. New canonical operations support explicit complete beat counts and valid duration constraints without fabricating missing content. |
| 3D policy | Built-in foreground assemblies and their preinstalled widget substitutes are blocked from new creation. User GLB uploads remain enabled. Existing saved models, playback/export and required Three.js infrastructure are retained. |
| Brand, audio and diagnostics | Brand origin and audio selection/history are explicit, intentional silence is preserved, and project-scoped diagnostics include execution/provenance fields and release metadata. |
| Release enforcement | Manifest and lockfile versions are synchronized. Added release-version tests, staged metadata checks and CI release checks. No local hook installation is assumed. |

## Final Blockers Corrected

- Tightened the reading-area overlap advisory so meaningful collisions with text are reported without automatically moving or rewriting artwork.
- Hid the floating OpenUI development inspector on narrow viewports because it intercepted the mobile Co-Director Send button. Browser checks use real clicks rather than forced-click workarounds.
- Added end-to-end checks for a validated Co-Director edit, rejection without false success, and Stop discarding a delayed provider action, on both desktop and mobile.

## Verified Release Gate

- `npm run check:all`: pass, including version metadata, five release tests, TypeScript, design tokens, all ten starter-template technical QA checks, 204 application tests across 24 files, and production build.
- `npm run test:browser`: 14 Chromium tests pass across desktop and mobile. Coverage includes real pen/pencil/node/gradient interactions, undo/redo and rollback, symbols, SVG upload/download/re-import and rejection, SVG/Canvas pixels, agent commit/rejection, and cancellation.
- `npm run build`: pass after the final mobile UI correction.
- `npm run check:release`: verifies `v0.07.82` is newer than `0.7.81` and manifest/lockfile metadata agree.
- `npm audit --audit-level=high`: zero reported dependency vulnerabilities.
- `git diff --check`: pass before staging.

## Verification Boundaries

Provider transport and agent execution browser checks use mocked responses, not paid live-provider requests. Human visual acceptance and provider-to-provider artistic diversity are not certified by technical QA scores. Browser verification targets Chromium desktop/mobile, not every browser/device combination. Existing bundle-size, dependency annotation and pre-existing React test act warnings are non-blocking and are not represented as fixed.

No raw attached project exports, inline private media or credentials are included in this delivery. The two pre-existing worktree executable-bit changes on the hook/version script are preserved locally; release safety is checked explicitly rather than relying on them.
