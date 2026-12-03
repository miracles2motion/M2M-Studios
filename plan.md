# M2M Studio — Current Plan

> **Current release:** app `0.8.34`, guide pack `v0.08.34`. The bounded 3D/timing implementation shipped in `v0.08.33` and merged in PR #47. This `v0.08.34` change is a documentation and roadmap cleanup; it adds no runtime feature.
>
> **This file is the short entry point, not the full backlog.** The authoritative list of open work and its source documents is [`REMAINING-WORK.md`](REMAINING-WORK.md).

## What is implemented

- Shared layer lifespans (`inSec`/`outSec`), timing/import healing, preview/export/audio gates, and regression coverage.
- Fine geometry bounds (`widthPct` 0.5–96; `heightScale` 0.1–3), aspect-aware rig sizing, literal authored text colors, and voice/audio timing safeguards.
- 240p and 480p export tiers across supported aspect ratios.
- Bounded procedural 3D: typed `Primitive3D`, validated six-face decals, deterministic instanced `VoxelSwarm3D`, Inspector authoring, and stage/export rendering.
- Public guide mirrors and generated LLM guide pack for these supported capabilities.

## Supported 3D boundary

Supported: human-uploaded `CustomGlb`, existing supported rigs, `threeWorld` backgrounds, schema-bounded `Primitive3D` and `VoxelSwarm3D`, and validated decals (registered icon slugs, short text, or validated SVG paths on six cube faces).

Not supported by this approved scope: legacy foreground assembly catalogs, 3D-text or 3D-widget lookalikes, arbitrary AI-authored mesh payloads, and generic sphere/orbit duplicators. These are exclusions, not unfinished tasks; changing them requires a separate product decision.

## Where to find the plan

- [`REMAINING-WORK.md`](REMAINING-WORK.md) — canonical open-work register: engineering backlog, owner acceptance gates, deployment check, future proposals, and links to detailed docs.
- [`NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md`](NEXT-GEN%20UPGRADE%20IMPLEMENTATION%20PLAN.md) — detailed scope and implementation status for timing, geometry, 3D and export foundations.
- [`M2 VECTOR - Vector Intelligence Research and Roadmap.md`](M2%20VECTOR%20-%20Vector%20Intelligence%20Research%20and%20Roadmap.md) — research proposal; not every researched feature is approved.
- [`IMPLEMENTATION PLAN - Plan-First Beat-by-Beat Building.md`](IMPLEMENTATION%20PLAN%20-%20Plan-First%20Beat-by-Beat%20Building.md) — completed implementation record; see the remaining-work register for owner acceptance status.
- [`docs/archive/master-implementation-plan-legacy.md`](docs/archive/master-implementation-plan-legacy.md) — preserved historical A–Z proposal. It is not a capability specification or active backlog.

## Release gates

The code release gate passed for the implementation: 58 Vitest files / 486 tests, typecheck, token and motion-QA checks, and production build. Remaining manual owner acceptance and live deployment verification are tracked separately in [`REMAINING-WORK.md`](REMAINING-WORK.md); automated checks do not substitute for them.
