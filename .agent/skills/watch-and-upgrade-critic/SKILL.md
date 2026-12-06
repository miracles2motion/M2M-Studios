---
name: watch-and-upgrade-critic
description: >-
  Automatically activates when the user references, pastes, or asks about
  C:\Users\dd\Desktop\watch and upgrade or asks to critique reference videos
  against M2M Studio's engine. Scans only NEW (unreviewed) videos using an
  external ledger, critiques whether M2M Studio can replicate their motion/visual
  quality, and proposes concrete non-hardcoded engine upgrades.
---

# Watch & Upgrade Video Critic

## Strict Safety Rule
- `C:\Users\dd\Desktop\watch and upgrade` is a **PROTECTED, READ-ONLY** folder.
- **NEVER** move, rename, delete, modify, or write any file inside `C:\Users\dd\Desktop\watch and upgrade`.
- All tracking state MUST live in the workspace ledger: `M2M-Studios/.m2m/watch-and-upgrade-reviewed.json`.

## Procedure

1. **Inventory Current Videos (Read-Only)**
   Run PowerShell to list all video files in `C:\Users\dd\Desktop\watch and upgrade`:
   ```powershell
   Get-ChildItem -LiteralPath "C:\Users\dd\Desktop\watch and upgrade" -File | Select-Object Name, Length, LastWriteTime
   ```

2. **Diff Against External Ledger**
   Read `M2M-Studios/.m2m/watch-and-upgrade-reviewed.json`.
   - Treat a video as **already reviewed** if `Name` matches an entry in `reviewed` with the same `Length` (size in bytes).
   - Skip all already-reviewed videos — **never** re-analyze old videos unless the user explicitly asks to re-audit a specific filename.
   - If zero new videos exist, report that all videos in `watch and upgrade` are already in the ledger and stop.

3. **Inspect Only New Videos**
   For each **new** video (in parallel batches of 3–4 using `read_file` on the `.mp4` path):
   Observe:
   - Visual style, lighting, color palette, typography, and layout density
   - Camera behavior (continuous take, parallax, orbit, rack focus, zoom-through)
   - Surface & shader craft (liquid glass, refraction, specular rims, caustics, grain, halftones, 3D materials)
   - Kinetic motion & timing (spring physics, easing, stagger, morphs, beat transitions)
   - UI / data-viz / widget / 3D complexity

4. **Critique M2M Studio's Engine (No Hardcoding)**
   Compare each new video against M2M Studio's actual capabilities (`src/types/motionDoc.ts`, `src/stage/`, `src/export/`, `src/stage/three/`).
   Be brutally honest:
   - **Can M2M Studio craft this quality today?** (`Yes — 1:1`, `Partial — needs polish`, or `Gap — missing primitive`)
   - **What is hard or impossible to replicate right now?**
   - **Recommended Engine Upgrades:** Propose general, reusable, schema-driven primitives (never single-video hardcodes) that work identically in both Live Stage and MP4 Export.

5. **Update External Ledger**
   Append each newly analyzed video to `M2M-Studios/.m2m/watch-and-upgrade-reviewed.json` with `{ name, length, lastWriteTime, reviewedAt, summary, replicability, gaps }`.

6. **Commit & Push Automatically**
   After updating the ledger (and applying any engine upgrades), follow `M2M-Studios/.agent/skills/release-and-ship/SKILL.md` to bump version (when code/schema/docs changed), verify gates, commit, tag, and push `main` + tags to `origin` without waiting for the user to ask.
