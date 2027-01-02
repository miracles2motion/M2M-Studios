# M2M Studio — Create a Pack (Pack v1 + Skill v3) Guide

Guide version: v0.17.05 · Pack v1.2 authoring (Pack v1 + v0.16 `rig2d` assets + v0.17 director fields) · State this version first.

> Paste this entire guide into **ChatGPT, Claude, Gemini, Cursor, or OpenCode** and tell the AI what reusable Skill, characters, props, or environments you want. Save the result as a `.pack.md` file (or `.zip` bundle) and click **`+ Import Skill / Pack`** in M2M Studio's **Marketplace** tab. Bad asset blocks are skipped with field-level diagnostics — a pack never dies wholesale because one fence is wrong.

---

## 1. Skill vs Asset vs Pack — the three layers

M2M separates a **Creative Universe System** into three layers that evolve independently:

| Layer | What it is | Lives in |
| --- | --- | --- |
| **Skill** (rules) | Palette, typography, motion signature, look-dev, camera grammar, audio identity, anti-slop bans — the *taste* | `m2m-skill` fence (optional) |
| **Asset** (geometry) | A character, prop, vector illustration, UI component, cut-out sheet, or environment set | one `m2m-asset:<kind>:<id>` fence per asset |
| **Pack** (bundle) | 0..1 Skill + 0..N Assets + optional binary payloads, in one portable `.pack.md` / `.zip` | the whole file |

- Start with a **Skill** when you only need look-dev rules (see the Create-a-Skill guide).
- Graduate to a **Pack** the moment a film must *reference reusable geometry* — a hero robot, a mascot, a HUD kit — from many beats without copying its definition into every film.
- Films never copy asset geometry. A layer stores only:
  - `assetRef`: `"<packId>/<kind>/<assetId>"` — the address.
  - `assetOverrides`: per-beat tweaks (pose, colour slots, expression…) — the *difference* from the asset's defaults.

This is the golden rule of Packs: **reference, never duplicate.** The same installed asset hydrates identically in the live Stage, in video export, and in the CLI — 100% deterministic, object-agnostic, no clocks, no `Math.random`.

## 2. Anatomy of a `.pack.md`

A pack is ordinary Markdown a human (or LLM) can read and edit, with machine blocks sheathed in fenced JSON:

```markdown
---
packVersion: "1.0"
id: deskbot-studio
name: Deskbot Studio
revision: 3
dimensionProfile: 2d+3d
description: A friendly desk-robot universe with one hero, two props and a studio set.
includes:
  skill: true
  assets:
    - group3d/deskbot_mk1
    - prop3d/coffee_mug
    - environment/studio_desk
---

# M2M Pack: Deskbot Studio

## 1. Director's Skill Rules & Look-Dev Lock
- **3D Look-Dev:** toneMapping: "agx", lightingRig: "softboxCyclorama".
- **Palette:** accent #6A3FD0, surface #F6F5F0.
- **Anti-Slop Bans:** never duplicate asset geometry; pinned identity colours stay pinned.

## 2. Asset Control Catalog (Use `assetRef` — Never Duplicate Geometry)
- `deskbot-studio/group3d/deskbot_mk1` (**group3d**, 9 parts): ...
  - `colorSlots`: `shell` (#FF8A3D pinned), `screen` ({{palette.accent}})
  - `posePresets`: `idle`, `wave`
  - `accessories`: `hat` (true)

## 3. Film Usage (assetRef)
​```json
{ "packDependencies": [{ "packId": "deskbot-studio", "minRevision": 3 }],
  "beats": [{ "id": "b1", "durationSec": 4, "layers": [
    { "id": "hero", "kind": "model3d", "x": 50, "y": 55, "widthPct": 55,
      "assetRef": "deskbot-studio/group3d/deskbot_mk1",
      "assetOverrides": { "pose": "wave" } } ] } ] }
​```

<!-- ===== M2M MACHINE SOURCE OF TRUTH (STRIPPED IN LEAN DIRECTOR VIEW) ===== -->

​```json m2m-skill
{ ... Skill v3 payload ... }
​```

​```json m2m-asset:group3d:deskbot_mk1
{ ... Group3D asset definition ... }
​```
```

Rules:

- Frontmatter is strict YAML. `packVersion` must be `"1.0"` — the literal `"1.0"` is the only valid value (Pack v1.1 documents still declare `packVersion: "1.0"`; v1.1 added the `rig2d` asset kind, not a new format version, and `"1.1"` is rejected). `id` is a kebab slug (`^[a-z0-9][a-z0-9-]*$`).
- The `m2m-skill` fence (optional) holds the Skill payload as JSON.
- Each asset fence is ` ```json m2m-asset:<kind>:<id> ` and its JSON `kind`/`id` **must match the fence header** — mismatches are reported and skipped.
- **Never embed base64 in Markdown.** Binary payloads (GLB, textures) travel in a `.zip` bundle listed under frontmatter `binaryAssets` (relative paths only) or referenced by a `prop3d` asset's `glbRelativePath`.
- The same pack exports in two views from one source: **Full** (everything above, lossless round-trip) and **Lean Director View** (frontmatter + §1 + §2 + §3 only, all fences stripped, token-budgeted under ~1,800 tokens — paste *that* into an LLM when directing a film).

## 3. Skill v3 blocks (inside the `m2m-skill` fence)

Skill v3 is purely additive — every Skill v2.0/v2.1 payload validates untouched. New optional blocks:

- `lookDev3d`: `toneMapping` (`agx`|`aces`|`neutral`|`none`), `exposure` (0.2–3), `lightingRig` (free string, e.g. `macroKeyLight`), `envPreset` (e.g. `warmEditorial`), `floorMode` (`auto`|`none`|`shadowCatcher`|`reflectiveStudio`), `postFxDefaults` (`ssao`/`bloom`/`vignette`/`grain`, 0–1), optional `inkShortProfile`; v0.17.02 shading defaults: `shadingMode` (`pbr`|`celQuantized`|`matteClay`|`technicalFlat`), `celConfig` (`bands` 2–5, `shadowTintHex`, `rimStrength`), `edgeStyle` (`mode`: `none`|`crease`|`silhouetteHull`|`creaseAndHull`|`screenEdge`, `colorHex`, `lineWidthPx`, `creaseAngleDeg`, `opacity`) — the Skill rung of the shading cascade (part > layer > beat > Skill > default).
- `cameraGrammar`: `allowedMovePresets`, `focalLengthRangeMm` `[min, max]`, `preferredSplineTiming`, `handheldIntensityMax`.
- `audioIdentity`: `soundPack`, `musicBed`, `targetLufs` (default −16).

Author them when the universe has a strong 3D/audio identity; omit them otherwise.

## 4. The eight asset kinds (Pack v1.1)

Discriminated union on `kind`. Every asset shares `id`, `name`, `description`, `tags` (≤8), `revision`, and optional `colorSlots`.

| Kind | Use for | Key fields |
| --- | --- | --- |
| `group3d` | Articulated 3D assemblies (robots, vehicles, furniture) | `parts3d` (validated parts, `geometrySegments >= 8` hard floor), `surfaceVariants`, `accessoryToggles`, `exposedPivots`, `posePresets`, `supportsExplode`, optional `walkJoints`, `worldScaleMeters`, part-level `collider`/`colliderPaddingM` |
| `char3d` | Parametric procedural characters | `rig` (char3dRig), optional `face`, `exposedExpressions` |
| `vector` | Multi-part vector graphics with animatable parts | `viewBox`, `aspectRatio`, `animatableParts`, full-fidelity `layers` |
| `prop3d` | Parametric-script props, group payloads, GLB props | `sourceKind` (`parametricScript`\|`group3d`\|`customGlb`), `parametricScript` with `{{param}}` tokens, `exposedParams`, `glbRelativePath`, optional `gltfHeroRig` |
| `component` | 2D/2.5D UI cards & HUDs (legacy Skill components land here) | `category`, `slots`, `layers` |
| `cutout` | Hosted SVG/PNG billboard character sheets | `rig` (cutoutRigSpec), optional `face` |
| `environment` | Background presets + optional 3D sets | `background` record, optional `inkShortProfile`, `backdropLayers`, `setGroup3dParts` |
| `rig2d` | Deformable 2D mesh-skinned characters/portraits (v0.16.1) | `viewBox`, `aspectRatio?`, `params` (≥1), `parts` (≥1), optional `warpDeformers`/`rotationDeformers`, `physics2d`, `posePresets`, `faceRigDefaults`, `lighting2dDefaults` |

## 5. Colour discipline: pinned vs palette tokens

`colorSlots` recolour an asset per beat without touching its geometry:

```json
"colorSlots": [
  { "slotId": "shell", "label": "Shell paint", "mode": "pinned", "value": "#FF8A3D", "targetPartIds": ["torso"] },
  { "slotId": "screen", "label": "Screen glow", "mode": "paletteToken", "value": "{{palette.accent}}", "targetPartIds": ["face_plate"] }
]
```

- **Pinned** hex is the asset's identity colour — it *never* adapts to light/dark mode. Use it for brand marks, a character's signature jacket, a warning stripe.
- **PaletteToken** (`{{palette.<token>}}`) resolves against the film's active palette at hydrate time, so the asset re-skins with the Skill/brand kit.
- A beat may always override either with a literal hex in `assetOverrides.colorSlots`.

## 6. `group3d` deep dive

- `parts3d` are validated by the live Group3D part schema — including the `geometrySegments >= 8` floor. Cheap-looking low-segment tricks are rejected on purpose.
- Parts form a hierarchy via `parentPartId`. A `Pivot3D` part is a joint; pose presets and beat pivots rotate joints.
- `surfaceVariants`: per-part SVG texture channels (`albedoSvg`, `alphaSvg`, `roughnessSvg`, `bumpSvg`, `emissiveSvg`, ≤32,000 chars each) at `resolution` 256|512|1024. A beat selects one with `assetOverrides.surfaceVariants`.
- `accessoryToggles`: hiding an accessory hides its root part **and its whole `parentPartId` sub-tree**.
- `posePresets` name pivot maps; explicit beat `pivots` win over the preset.
- `supportsExplode` + beat `explodeProgress` (0..1) drive exploded views.
- `walkJoints`: name the leg/arm/head parts (`legL`/`legR` required; `armL?`/`armR?`/`head?`/`accessoryBounce?` optional; `strideLengthM` default 1.1). On hydration into a film layer they **auto-wire** a `walkDriver3d` (joints + stride inherited), giving stride-locked gait on any `splinePath3d` — phase = 2π·s(t)/stride from the same arc-length LUT as position/heading, so feet never skate and stopping settles to rest (film project-json spec §14.2). A film layer may still override `walkDriver3d` explicitly.
- `worldScaleMeters` (optional, 0.01–1000): declare the asset's resting height in meters. Film layers inheriting a Pack `group3d` asset inherit it automatically, so characters land at true scale on `worldMeters` beats (film spec §14.1). Author assets in meters when you can; declare it when you can't.
- Colliders for environment sets: mark ground parts `collider: "floor"` and blockers `collider: "solid"` (optional `colliderPaddingM` 0–2) in part payloads. Actors placed with `groundSnap: "surfaceRaycast"` then stand flush on your floors and terraces, and `actorCollision` (`warn` | `stop` | `slide`) keeps them out of your walls — pre-flight hits are reported in export `diagnostics.actorCollisions[]` (film spec §14.3). Since v0.15.02, `worldMeters` beats render parts at authored metres with **no auto-fit/re-centring** (1 unit = 1 m), colliders use the same canonical base dimensions as the meshes (`roundedCube`/`sphere` are 1.68 wide at scale 1 — author part `scale` as `targetSize / 1.68`), assemblies may carry up to 256 parts, and diagnostics evaluate your Pack colliders from the hydrated doc. Since v0.15.03, film `splinePath3dPoints` on `worldMeters` beats are **unscaled world metres** (never multiplied by the layer's `worldScaleMeters` scale — state walk paths in metres from the layer origin), staircases of `collider: "floor"` steps are climbed tread-by-tread (rise up to the actor's `stepHeightM`), and large environment sets batch into a handful of draw calls and pool across beats, so a 150-part courtyard costs ~10–20 draw calls instead of 150.

### Film usage: a world-metres walker on a Pack character (v0.15.01)

A Pack `assetRef` `model3d` layer omits `assembly3d` entirely — hydration supplies the geometry — yet the full procedural field set still applies: spline path, tangent orientation, stride-locked walk driver, raycast grounding and actor collision all ride the layer (project-json spec §14). This film imports exactly as written:

```json
{
  "title": "World-Meters Walker",
  "packDependencies": [{ "packId": "deskbot-studio", "packName": "Deskbot Studio", "minRevision": 1 }],
  "beats": [
    {
      "id": "beat-1",
      "role": "hook",
      "durationSec": 6,
      "coordinateSpace": "worldMeters",
      "worldFloorY": 0,
      "layers": [
        {
          "id": "walker",
          "kind": "model3d",
          "assetRef": "deskbot-studio/group3d/deskbot_mk1",
          "worldPosition": [0, 0, 0],
          "groundSnap": "surfaceRaycast",
          "splinePath3dPoints": [{ "x": 0, "y": 0, "z": -2.5 }, { "x": 0, "y": 0, "z": 2.5 }],
          "splinePath3dDurationSec": 6,
          "splinePath3dOrient": { "mode": "tangentY" },
          "walkDriver3d": { "enabled": true },
          "actorCollision": { "mode": "warn" }
        }
      ]
    }
  ]
}
```

With the pack installed, `walkJoints` auto-wire the gait and `worldScaleMeters` lands the character at true scale; without it, the layer renders as a Smart Placeholder and the procedural fields simply wait for hydration.

## 7. A full worked example

---
packVersion: "1.0"
id: deskbot-studio
name: Deskbot Studio
revision: 1
dimensionProfile: 2d+3d
description: A friendly desk-robot universe.
includes:
  skill: false
  assets:
    - group3d/deskbot_mk1
---

# M2M Pack: Deskbot Studio

## 1. Director's Skill Rules & Look-Dev Lock
- **3D Look-Dev:** project defaults (no skill authored).

## 2. Asset Control Catalog (Use `assetRef` — Never Duplicate Geometry)
- `deskbot-studio/group3d/deskbot_mk1` (**group3d**, 3 parts): A round desk robot with a spinning gear backpack.
  - `colorSlots`: `shell` (#FF8A3D)
  - `posePresets`: `idle`

## 3. Film Usage (assetRef)
```json
{ "packDependencies": [{ "packId": "deskbot-studio", "minRevision": 1, "packName": "Deskbot Studio" }],
  "beats": [{ "id": "beat-1", "durationSec": 4, "layers": [
    { "id": "hero", "kind": "model3d", "x": 50, "y": 55, "widthPct": 55,
      "assetRef": "deskbot-studio/group3d/deskbot_mk1", "assetOverrides": { "pose": "idle" } } ] } ] }
```

<!-- ===== M2M MACHINE SOURCE OF TRUTH (STRIPPED IN LEAN DIRECTOR VIEW) ===== -->

```json m2m-asset:group3d:deskbot_mk1
{
  "kind": "group3d",
  "id": "deskbot_mk1",
  "name": "Deskbot Mk1",
  "description": "A round desk robot with a spinning gear backpack.",
  "tags": ["robot", "mascot"],
  "revision": 1,
  "colorSlots": [
    { "slotId": "shell", "label": "Shell paint", "mode": "pinned", "value": "#FF8A3D", "targetPartIds": ["torso"] }
  ],
  "parts3d": [
    { "id": "torso", "kind": "Primitive3D", "primitiveShape": "sphere", "geometrySegments": 24, "primitiveColor": "#FF8A3D", "scale": [1, 1.1, 1] },
    { "id": "gear", "kind": "Primitive3D", "primitiveShape": "torusKnot", "geometrySegments": 16, "primitiveColor": "#8A8F98", "position": [0, 0.3, -0.9] },
    { "id": "antenna_pivot", "kind": "Pivot3D", "position": [0, 1.1, 0] }
  ],
  "posePresets": [
    { "poseId": "idle", "label": "Idle", "pivots": { "antenna_pivot": { "rotation": [0, 0, 8] } } }
  ]
}
```
```

Hydration is lossless and repeatable: Full `.pack.md` → import → export Full `.pack.md` yields the same manifest (ids, revisions, variant SVGs, slot values).

## 8. Using assets in a film

```json
{
  "packDependencies": [
    { "packId": "deskbot-studio", "minRevision": 3, "packName": "Deskbot Studio" }
  ],
  "beats": [
    { "id": "beat-1", "durationSec": 4, "layers": [
      { "id": "hero", "kind": "model3d", "x": 50, "y": 55, "widthPct": 55,
        "assetRef": "deskbot-studio/group3d/deskbot_mk1",
        "assetOverrides": {
          "pose": "wave",
          "colorSlots": { "shell": "#3DA9FF" },
          "accessories": { "hat": false },
          "pivots": { "arm_l": [0, 0, -35] }
        } }
    ] }
  ]
}
```

Per-beat `assetOverrides` vocabulary: `colorMode`, `surfaceVariants`, `colorSlots`, `accessories`, `pose`, `pivots`, `explodeProgress`, `expression`, `locomotion`, `wordTimings`, `slots`, `paramValues`, `partOverrides`. Store *only* overrides next to a ref — if you find yourself pasting `parts3d` into a film, stop and reference the pack instead.

## 9. Importing into M2M Studio

One button does everything: **Marketplace → `+ Import Skill / Pack`**. It auto-detects `.pack.md`, `.SKILL.md`, `skill.json` + `components.json`, `.zip` bundles, and `openui-1.0` JSON.

For packs you get a structured review first:

- **What's inside** — pack id/name/revision, whether a Skill is bundled, every asset by kind with its control surface, binary payloads, and any skipped-block diagnostics (bad fences are listed field-by-field, the rest of the pack still imports where possible).
- **What changed** — if the pack id is already installed, a field-level diff: added assets, edited assets (changed fields named), unchanged assets, Skill changed or not.
- **Update existing** (same id, revision strictly increases) or **Import as copy** (fresh id, original untouched). Nothing is ever overwritten silently.

Legacy Skills import unchanged and are adapted losslessly: each Skill component becomes a `component` asset in a generated Pack v1 manifest (`skillToPackManifest`), so old `.SKILL.md` files keep working inside the new system.

## 10. Missing packs: Smart Placeholders, never broken films

A film that references a pack you have not installed still imports, plays and exports. Each unresolved `assetRef` renders a **deterministic Smart Placeholder**: a hash-coloured box derived from the ref (FNV-1a — same pixels on Stage and Export, every run) plus a `[missing pack] <packId>/<kind>/<assetId>` label. The editor shows a one-click banner — **Import Pack to hydrate** — and the moment the pack lands, every placeholder swaps to the real asset live, with no re-import of the film.

`packDependencies` also carry `minRevision`: an installed-but-older pack hydrates only when it meets the floor; otherwise the placeholder (and banner) stands.

## 11. Determinism rules (non-negotiable)

- No `Math.random`, no `Date.now`, no host-dependent ordering anywhere in a pack or its hydration. Seeds are integers authored in the pack.
- Hydration deep-clones: editing a hydrated beat layer never mutates Pack storage, and one beat's overrides never leak into another beat.
- Cross-beat GPU pooling keys on `(assetRef, revision, variantHash)` — identical variants share one GPU injection across beats.

## 12. Authoring checklist

1. Pick a kebab `id`; bump `revision` on every meaningful change.
2. Write §1 rules and §2 catalog prose *first* (humans and LLMs direct from these); keep fences the machine truth.
3. One fence per asset; fence header kind/id must match the JSON inside.
4. `geometrySegments >= 8` on every 3D part. Test the pack by importing it.
5. Pin identity colours; token everything that must follow the film palette (`{{palette.*}}`).
6. Expose controls deliberately (`posePresets`, `exposedPivots`, `accessories`, `paramValues`, `slots`) — the catalog in §2 must name exactly what a beat may override.
7. Binaries go in a `.zip` as relative paths — never base64 in Markdown.
8. Round-trip check: import → Export Full `.pack.md` → import again; the diff must be empty.
9. Directing with an LLM? Paste the **Lean Director View** (< ~1,800 tokens), never the Full fences.

## 13. Editing visually: the Edit Asset Canvas (v0.14.24)

Click any asset in **Marketplace → Packs** (Edit), or **Edit Asset in Pack** in a layer's Inspector, to open the isolated **Edit Asset Canvas** for that asset:

- **Articulated 3D Assembly Studio (`group3d`)** — live 360° turntable (drag with Free Orbit, or the `Front` / `3/4` / `Side` / `Back` / `Face Close-Up` camera presets) lit by the Pack's own Skill v3 `lookDev3d`. Surface-variant pills flip faces/prints live, with an **Edit SVG** drawer per channel (`albedoSvg` … `emissiveSvg`, schema-budgeted). Colour-slot swatches flip between **Pinned** hex and adaptive **`{{palette.*}}`**; accessory switches toggle whole sub-trees; pose presets + per-joint `Pivot3D` sliders preview live and **Save pivots into pose** writes them back into the preset; the explode scrubber drives `explodeProgress` when the asset `supportsExplode`.
- **Every edit validates before it applies** (bad edits are rejected with field-level issues — nothing invalid ever reaches Pack storage), supports **Undo/Redo**, and **Save to Pack** bumps the Pack `revision` cleanly. Films referencing the asset hydrate the new revision immediately; **Export `.pack.md` / `.zip`** from the canvas emits the full updated bundle on the spot.
- Character (`char3d`/`cutout`) expression pills and `prop3d` parameter sliders preview in the canvas today; their full studios land in §14 below. 2D kinds (`vector`/`component`) always preview live inside a film Stage.

## 14. Per-kind studios, Dark/Light preview & revision pins (v0.14.25)

The Edit Asset Canvas now tailors controls to every asset kind. All writes go through the same validated operations as §13 (schema-rejected edits never reach Pack storage; Undo/Redo covers every studio):

- **Character Studio (`char3d`)** — rig `seed`, proportion sliders (`height`, `heads`, shoulder/chest/waist/hip widths, torso/leg/arm lengths, `headSize`), hair (style `spikyAnime`/`brimmedCap`/`bob`/`shortCrop`/`bald`, colour + highlight, spike count), outfit (style `trenchCoat`/`apronShirt`/`jacket`/`tunic`, coat/shirt/pants/boot/trim colours, high collar + coat tails), and locomotion (walk speed, stride ratio, pelvis bob, breath rate — created with schema defaults on first edit). Expression pills from §13 preview the pose live.
- **Face studio (`char3d` + `cutout`)** — skin/eye/brow paint, default expression (`neutral`/`focused`/`smirk`/`glow`), and the `blush` / `freckles` / `hatching` toggles, written onto the asset's `face` block (`animeSharp`).
- **Cutout Studio (`cutout`)** — `height`, walk speed (creates the walk range on first edit), overhead-swap and tilt-start angles, `shadowColorHex` + `rimTintHex`, and the procedural-fallback switch.
- **Vector part rail (`vector`)** — rename animatable parts and toggle their animatable channels (`x`, `y`, `scale`, `rotationDeg`, `opacity`, `vectorTrimEnd`, `fill`). A beat animates exactly the channels listed here.
- **Material presets (`group3d` + `prop3d`)** — a swatch picker over the 16 engine presets (`pixarSoftClay` … `anodizedNoise`). For `group3d` it sets `defaultMaterial3d`; for `prop3d` it sets the additive `material3d` field, which hydration applies when a film layer does not pin its own material. **Prop Pre-Flight** compiles the fully substituted parametric script (the exact string the renderer receives) and reports parts/errors before you save.
- **Dark/Light 2D preview (`vector` / `component` / `environment`)** — the turntable is joined by a still-frame 2D preview of the hydrated layers; the **Dark / Light** toggle swaps the ground so light-on-dark and dark-on-light failures are visible before export (`component` assets that carry an environment background preview through the same toggle).
- **Atmosphere FX (`environment`)** — seeded `rain` / `motes` / `lightShafts` / `portalDisc` / `puddles` toggles with opacity sliders, written onto the asset's `inkShortProfile.atmosphere`; the same profile rides along when the environment is referenced from a film.
- **Revision pins & the sync prompt** — a film may pin `packDependencies[].minRevision`. Pins are a *floor*, never a lock: when a newer revision is installed, the film keeps hydrating, and the Stage shows a non-destructive prompt — **Update pin to rN** (raises the pin through the normal undoable document mutation) or **Keep pinned rM** (dismisses for the session; nothing changes). Hydration never auto-upgrades a pin, and a pin is never lowered.

Authoring note: prefer reserving `material3d` on a `prop3d` asset for its *identity* finish (brushed metal, frosted glass) and pin per-layer materials in beats only for one-off story moments — the reverse order gets silently overridden by beat pins.

## 15. Flagship starter packs, MCP pack surface & Co-Director Lean injection (v0.14.26)

Phase 3 ships the ecosystem around the format. Everything below is data — the engine stays 100% object-agnostic.

### The four flagship packs

Built-in `.pack.md` exemplars live in `public/packs/` (served at `/packs/<id>.pack.md`) and are listed in **Marketplace → Packs → Flagship starter packs**, where each card offers one-click **Install pack** and **Download `.pack.md`**. Every file is machine-validated in CI (parses with zero error diagnostics, round-trips losslessly, hydrates every asset, Lean view < 1,800 tokens), so they double as living schema examples:

| Pack | Demonstrates |
| --- | --- |
| `deskbot-studio` | `group3d` hero (surface variants, accessory toggle, poses, pinned + token colour slots, explode), `prop3d` parametric mug (`exposedParams`, `ceramicTint` slot, `frostedCeramic`), `vector` logo with animatable parts |
| `sunlit-oasis-adventure` | `group3d` fox courier, parametric `char3d` guide (proportions/hair/outfit/face/locomotion), `cutout` companion, `component` quest HUD slots, `environment` courtyard (`GOLDEN_SUN` atmosphere) |
| `paper-moon-theatre` | `vector` moon-phase diagram, `component` marquee card, `prop3d` brass telescope (`brushedMetal`), `environment` midnight stage (`BLUE_MOON` portal disc + rain) |

Install one, open any asset in the Edit Asset Canvas (§13–§14), or paste its Lean view into an external LLM and direct a film with `assetRef` — the exact loop these files were built to teach.

### MCP server: 23 tools · 10 resources · 5 prompts

`@m2m-studio/mcp-server` gains the Pack v1 surface (stdio + Streamable HTTP, unchanged transports):

- **Tools** — `inspectPackCatalog` (list/detail the flagship catalog), `exportPackMarkdown(packId, mode)` (`lean` Director View or `full` lossless source, with token estimate), `importPackMarkdown(markdown)` (stateless parse + field-level diagnostics), `resolvePackDependencies(doc)` (missing vs outdated pins + referencing-layer counts for a MotionDoc).
- **Rig2d tools (v0.16.2)** — `importLayeredSvgToRig2d(svgText)` converts a layered SVG into a validated `meshRig2d` payload (iris→sclera clips, `*_closed` blink swaps, pivot + physics hair/earrings); `inspectRig2dControls(packId, assetId)` returns the Lean control surface of a flagship `rig2d` asset.
- **Stage topology tools (v0.17.5)** — `inspectStageTopology(docJson)` resolves the persistent stage (`stageEntities` + `stageDeltas` + `inheritStage` through the render compiler) with near_miss/overlap/anchor diagnostics; `resolveSpatialAnchors(docJson)` returns every `spatialAnchor` with its resolved world position (metres). Both are pure reads over the authored document.
- **Resources** — `m2m://packs/index.json`, `m2m://packs/{id}/pack.md` (full), `m2m://packs/{id}/director.md` (lean), alongside the existing `m2m://docs/create-a-pack-guide.md`.
- **Prompt** — `create-pack-v1` (renamed from the early `create-a-pack` so the shipped name matches the spec; arguments unchanged).

### `nocturne-baroque-25d` (v0.16.2)

`rig2d/baroque-portrait` (9 params, 3x3 head-turn warp, 6 pivot deformers, 26 parts with cel blink swaps + iris clip masks, physics2d hair/earring pendulums, `faceRigDefaults` word-timed visemes/blinks, `nocturne-window` `lighting2dDefaults`), `rig2d/pear-still-life` (physics flower sway), and a `vector` moon medallion -- the living-2.5D reference scene.

### `rig2d` deep dive — deformable mesh skinning (v0.16.1, Pack v1.1)

Fence: ```` ```json m2m-asset:rig2d:<id> ```` + `{ kind: "rig2d", id, name, viewBox: [w, h], aspectRatio, params: [{ id, min: −1000..1000, defaultValue, max }], warpDeformers?, rotationDeformers?, parts: [...], physics2d?, posePresets?, expressionPresets?, faceRigDefaults?, lighting2dDefaults?, colorSlots?, revision? }` (mirrors the film-layer `meshRig2d`; see the project-JSON spec §3.2 `rig2d`).

- **Parts** `{ id, sourceKind: "vectorPaths"|"imageUrl", vectorLayers? (≤16 full VectorPaints incl. meshGradient/strokeProfile/brush), imageUrl?, bounds: [x,y,w,h], drawOrder −240..240, deformerId?, clipMaskPartIds? (≤4), visibilityRanges? (≤4: { paramId, min?, max?, maxInclusive [true], feather [0] }), meshSubdivision 2–16 [6], blendMode, textureSizePx 64–2048 [512], zOffset −40..40, colorSlot? }`. Blink cel swap: open-eye parts `visibilityRanges: [{ paramId: "eyeBlinkL", max: 0.82, maxInclusive: false }]`, closed-lash parts `[{ paramId: "eyeBlinkL", min: 0.82 }]` — feather 0 snaps with zero leaked pixels at blink = 1.
- **Warp deformers** `{ id, parentDeformerId?, cols/rows 2–6 [3], bounds, paramIds (1–3), keyforms (2–27) { paramValues, controlPoints === cols×rows×2 } }`; **rotation deformers** `{ id, pivot: [x,y], paramIds (1–2), keyforms (2–9) { paramValues, angleDeg, dx, dy, scaleX, scaleY } }` — chains via `parentDeformerId`, evaluated bottom-up.
- **physics2d chains** `{ id, preRollSec 0–3 [0.5], inputs (1–4) { paramId, weight, kind: "position"|"angle" }, pendulums (1–4) { length, stiffness 1–200 [36], damping 0.05–0.99 [0.84], mass, maxAngleDeg [24] }, wind?, outputs (1–4) { pendulumIndex, targetParamId, scale } }` — fixed 60 Hz warm-start; scrub-exact. (Distinct namespace from the ballistic film-layer `physics2d`.)
- **Per-beat drive (never geometry):** `assetOverrides: { pose?, colorSlots?, rig2dParamValues? }` + layer `rig2dParamKeyframes`/`rig2dParamModifiers` in the film. **Lean views list params/poses/parts only** (no paths) and stay < 1,800 tokens.
- **Authoring:** import a layered SVG (named `<g id>` groups) with the Studio importer or MCP `importLayeredSvgToRig2d`, pose it in the **Rig2d Studio**, and inspect it with MCP `inspectRig2dControls`. Reference implementation: the flagship `nocturne-baroque-25d` pack (`rig2d/baroque-portrait`).


### `group3d` director fields — Pack v1.2 (v0.17)

Fence fields on `group3d` assets (all optional, additive; `packVersion` stays `"1.0"`):

- **`actionClips[]` (≤24)** — `{ id, durationSec (0.05..30), loop?, pivotTracks: { [partId]: [{ atPct, posM?, rotDeg? }] } }`. Auto-wired onto the hydrated carrier when the film layer authors none.
- **`gaitProfile`** — `"biped"|"quadruped"|"avianHop"|"wheelTrack"`; auto-wires `walkDriver3d.joints.gait` at hydration (pair with `walkJoints` for leg/arm/head joints).
- **`attachSockets[]` (≤32)** — `{ id (1..60), parentPartId?, localPosM, localRotDeg? }`. Hydration generates a `socket:<id>` Pivot3D part per socket — address it from `actionSequence.attachTo`, `pinTo3d.partId`, or `spatialAnchor.socketId` as `"socket:<id>"`.
- **`cutawayTargets[]` (≤64 part ids)** — the default cutaway targets for instance `assetOverrides.cutaway`.

Per-instance **`assetOverrides`** additions (the film layer stores only the difference): `actions[]` (≤32 `{ clipId, startSec?, durationSec?, blendSec?, speed?, surfaceVariant? }` → appended `playClip` steps; authored `actionSequence` is kept), `materialOverrides: { [partId]: { colorHex?, opacity? } }`, `cutaway` (full `cutaway3d`; targets default to the asset's `cutawayTargets`), `edgeStyleOverride` (wins over the layer edge).

**Lean Director View** emits `` `actionClips` `` / `` `attachSockets` `` / `` `cutawayTargets` `` **ID lines only** (plus one `` `gaitProfile` `` line) — never geometry or keyframes — so the lean view stays **< 1,800 tokens**. The **Edit Asset Canvas** `group3d` studio previews any clip live, lists the sockets, scrubs the Cutaway/X-Ray plane, and toggles the Skill-rung `shadingMode`/`edgeStyle` preview before you save. Reference film shape: `docs/examples/v017-living-diorama-pbr-16x9.json` (hydration auto-wires in action).

### Co-Director: Lean View auto-injection

When a project pins a pack (`packDependencies`) **and that pack is installed**, the in-app Co-Director automatically receives the pack's Lean Director View in its build context (single-beat and batched builds alike) with one instruction: stamp assets only as `{"assetRef": "...", "assetOverrides": {...}}` — never paste geometry. Pinned-but-missing packs degrade to a one-line note (Smart Placeholders render until import); pack-free projects are byte-identical to before. This closes the loop: import a flagship, describe the film, and the Director casts its universe by reference.
