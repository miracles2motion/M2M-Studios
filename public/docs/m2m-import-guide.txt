# M2M Studio — Import Guide (for humans)

> **Guide version: v0.17.05** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

You asked an AI (ChatGPT, Gemini, Claude, Kimi…) to design a film for you.
It handed you a JSON file. Here is how that file becomes a playable,
editable, exportable film.

## Fastest path

1. Save the AI's answer as a file ending in `.json`
   (e.g. `my-film.json`). Make sure the file contains **only** JSON —
   it should start with `{` and end with `}`.
2. Open **https://m2m-studios.vercel.app** and go to **Projects**.
3. Click **Import JSON** and choose your file.
4. Your film appears as a new project. Open it, press **Play**, then edit
   anything you like — text, colours, timing, camera — visually.

You can also import from **Settings → Import Project JSON**.

## If the import fails

- **"Unexpected token" / parse error** — the file probably contains extra
  text (the AI explained itself inside the file, or markdown ``` fences were
  saved too). Delete everything before the first `{` and after the last `}`.
- **Schema error naming a field** — send the error text back to the AI with:
  *"Fix only that field using https://m2m-studios.vercel.app/llms-full.txt —
  return the complete corrected JSON file only."*
- **"unsupported retired presets"** — legacy foreground catalog assemblies,
  beveled 3D text and 3D-widget lookalikes are not supported. Remove those
  legacy layers. Current foreground choices are bounded `Primitive3D` shapes
  with validated decals, `VoxelSwarm3D` instances, `Group3D` assemblies and
  `ParametricScript3D` scripts, rig anchors (`kind: "rig_anchor"` with
  `cutoutRig` billboards or the `char3dRig` parametric 3D character), or a
  real human-uploaded `CustomGlb` (optionally bound with `gltfHeroRig`).
  Arbitrary AI-authored mesh bytes are rejected;
  the `threeWorld` background system is separate.
- **`ParametricScript3D` script errors** (v0.14) — compile failures name the exact
  line/tool (unknown constructor, private-variable reassignment, missing `{{param}}`);
  send the error back with *"fix only that script line"*. After a clean compile, clear
  the geometry pre-flight warnings (`near_miss`, `missed_cut`, `open_at`) before a
  Vision Critic pass — they predict failed cuts and non-watertight exports.
- **Film imports but looks empty** — check you imported the AI's *final*
  JSON (some AIs first reply with a plan and only produce JSON when you say
  "now return the JSON file").

## Getting a better film next time

- Start from **AI → Teach any AI** (click the M2M logo anywhere): download
  the full guide + sample project and paste them into your AI chat, then
  describe your film. The AI then works from the real specification.
- Ask for specific things: duration, aspect ratio (`1:1`, `9:16`, `16:9`),
  narration or music-only, brand colours, the exact numbers to show.
- Ask the AI to confirm: *"Did you lock a Taste Skill, keep camera motion
  restrained, keep narration as spoken words only, and run the self-check list?"*

## Reflow, Vector Trace v2 & MCP (v0.13)

- **1-Click Orientation Reflow:** after import, flip the whole film with Style / Format → **Reflow Film to Orientation** (`16:9 ↔ 9:16 ↔ 1:1 ↔ 4:5`). SceneTree-backed beats recompile deterministically (ids preserved, single Undo); raw beats stay untouched until they carry a `sceneTree`.
- **Vector Trace Engine v2:** trace uploaded art/logos in place with `traceImageToVectors` (`celArt | logo | silhouette | semantic25d`) — grouped cubic-Bezier layers, source raster hidden. `semantic25d` (v0.16.2) additionally bands backdrop/subject/ink-barrier regions, estimates ink stroke width, and fits OKLab mesh gradients on large subjects.
- **Agent tools via MCP Server — SHIPPED (v0.13.3):** connecting Claude Code / Cursor / Gemini CLI to a live Studio session exposes the canonical 23 tools (`inspectSkillCatalog`, `composeBeatFromSceneTree`, `composeBeatsFromSceneTrees`, `measureSceneLayout`, `generateBeatLookDevStudies`, `renderStoryboardContactSheet`, `runVisionStoryboardCritic`, `replaceBeatAtomic`, `reflowFilmOrientation`, `traceImageToVectors`, `upgradeSkillToV21`, `validateMotionDoc`, `exportMotionDoc`, `generateVariants`, `shrinkPreviewImage`, plus the Pack v1 quartet since v0.14.26: `inspectPackCatalog`, `exportPackMarkdown`, `importPackMarkdown`, `resolvePackDependencies`, since v0.16.2: `importLayeredSvgToRig2d`, `inspectRig2dControls`; since v0.17.5: `inspectStageTopology`, `resolveSpatialAnchors`) — the same deterministic operations the in-app Co-Director uses. v0.14 adds `generateVariants` (one call builds N MotionDoc/ParametricScript3D variants — ~70% fewer round trips) and `shrinkPreviewImage` (box-filters preview PNGs to ≤800 px wide / ≤700 KB with straight-alpha-weighted averaging; the full-resolution original stays on disk); long-running tools emit `notifications/progress` heartbeats every 5 s and abort cleanly on `notifications/cancelled`. Quickstart: `npm run mcp:stdio` (local stdio) or `npm run mcp:http` → Streamable HTTP `POST http://localhost:8787/mcp`; add `"m2m": {"command": "npx", "args": ["tsx", "/path/to/M2M-Studios/mcp-server/src/index.ts"]}` under `mcpServers` (Claude Code / `~/.gemini/settings.json` for Gemini CLI) or in `.cursor/mcp.json` (Cursor).
- **Vision review instead of import QA roulette:** films are reviewed from one Settled contact sheet pass with ≤3 findings — repairs apply as single-Undo atomic beat replacements.

## After import

- **Play / preview** in the studio timeline.
- **Audio Studio**: generate or re-generate voiceover for any beat.
- **Export**: render a real MP4 (WebCodecs) or export the project JSON
  again for backup/sharing.
