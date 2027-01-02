# M2M Studio — Create Your Own Taste Skill Guide

Guide version: v0.17.05 · Skill v3.1 orientation-polymorphic + 3D look-dev authoring · State this version first.

> Paste this entire guide into **ChatGPT, Claude, Gemini, Cursor, or OpenCode** and tell the AI what aesthetic, brand, or motion style you want. Then save the generated `.md` file and click **`+ Import Skill / Pack`** in M2M Studio's **Marketplace** tab.

---

## What an M2M Taste Skill Entails

A great Taste Skill is a **focused, anti-slop visual & motion system** (~700–1,000 tokens) that teaches both M2M Studio and any AI model how to design consistent, cinema-grade motion graphics without improvising random colors, fonts, or bouncy entrances.

Every M2M Taste Skill must define **6 parts**:

1. **Identity & Dimension Profile**
   - `id`: kebab-case slug (e.g. `tokyo-editorial-noir`). It is preserved when unused; existing IDs are never overwritten silently. Optional `skillId` may identify the original authoring system when distinct from a copied library ID.
   - `name`: crisp 2–4 word title
   - `dimensionProfile`: `2d` (pure lightweight 2D/UI/typography), `2d+3d` (hybrid 2D + Three.js 3D), or `3d` (3D-led). Hybrid and 3D Skills must include at least one bounded `model3d` component (for example `Primitive3D` with `torusKnot`, or `VoxelSwarm3D`).
   - `tagline`: 1 sentence describing the mood and visual grammar
2. **WCAG AA Color System (Light & Dark Modes)**
   - Define **60-30-10** semantic tokens for BOTH Light and Dark modes:
     - `surface` (60% canvas ground), `card` (30% elevated container), `ink` (primary text), `mutedInk` (captions), `border` (hairline divider), `accent` (10% focal color), `secondary` (supporting tone).
   - Author Light and Dark independently. Do not reuse a dark palette for Light, and never swap `accent` and `secondary` to hide a contrast problem. Optional `inkDark` and `inkLight` are the authored pair used to choose readable ink on filled controls; a missing pair falls back to the mode inks, then safe black/white.
   - `variableModes.activeMode` is the authored default. The Inspector's **Stamp color mode** can select `auto`, `light`, or `dark`; `auto` follows an enabled beat override, then the film ground. Project mode palettes are used only when that project is already attached to the same Skill.
   - **Mandatory WCAG AA Rule (`>= 4.5:1` contrast):**
     - `ink` on `surface` and `ink` on `card` MUST be `>= 7:1` (AAA) or at minimum `>= 4.5:1`.
     - Never put white text on bright yellow, cyan, lime, or pastel accents — use dark ink (`#111111`) on bright accents and pure white (`#FFFFFF`) on deep accents. M2M compares the authored `inkDark`/`inkLight` pair (or safe defaults) and picks the higher-contrast ink for generated filled controls.
     - Never use colored drop-shadows behind body/headline text (causes blurry haloing).
3. **Typography Pairing**
   - Pick from M2M's guaranteed offline Google Fonts (`Inter`, `Space Grotesk`, `Bricolage Grotesque`, `Plus Jakarta Sans`, `Figtree`, `IBM Plex Sans`, `Instrument Serif`, `JetBrains Mono`) or specify a custom uploaded font.
4. **Single Motion Signature & Motion DNA**
   - Pick **ONE** consistent motion grammar per Skill (no random motion salad!):
     - `entrance`: e.g. `editorialMaskSlide`, `wordBlurRise`, `popSpring`, `scaleSnapLock`, `slideUp`
     - `easing` (canonical: `auto`, `linear`, `easeIn`, `easeOut`, `easeInOut`, `expoOut`, `expoInOut`, `quintOut`, `quintInOut`, `springGentle`, `springBouncy`, `overshootSnap`, `elasticBounce`). Legacy aliases such as `easeOutExpo` map to `easeOut` with an explicit notice; native values are preserved.
     - `transitionOut`: e.g. `baselineMaskWipe`, `magicMoveMorph`, `blurCrossfade`, `worldCameraContinuous`
     - `motionSignature.staggerSec` is in seconds; `motionDna.staggerCadenceMs` is in milliseconds (typically `40`–`140`). Authored motion and typography values are preserved; only omitted fields receive visible fallbacks.
5. **Anti-Slop Bans (3–5 explicit prohibitions)**
   - Name the exact clichés forbidden in this Skill (e.g. *"No rainbow gradients"*, *"No centered totem-pole slide stacks"*, *"No generic bounce springs"*).
6. **6–10 Curated Motion Components** (recommended; every listed entry is parsed)
   - Define the core visual building blocks the AI and `+ Layers → Skill Kit` should reuse. List exact IDs under `## Component Cheat-Sheet` as `- <component-id> (category): description [slots: slot1, slot2]`. The importer preserves those IDs and synthesizes only entries without authored JSON.
     - `text` (Hero headline / kicker lockup)
     - `card` (Primary framed surface card with exact corner radius & border)
     - `callout` (Compact info/highlight strip or toast)
     - `hud` (Tabular-nums stat / metric readout)
     - `control` (Pill badge & primary CTA button)
     - `surface` (Progress meter / browser or device frame)
     - `3d` *(required for `2d+3d` and `3d` skills)*: bounded procedural hero prop / `Primitive3D` / `VoxelSwarm3D`; set `renderPlane: above2d` when it should sit above 2D typography.
   - Synthesized headline lockups use an accent kicker at `1.8mu` and headline `lineHeight: 0.96`; controls are centered, with CTA labels at `1.8mu`/`800`. Charts use minimal chrome, a `0.25` border opacity and semantic muted/ink/accent series colors. Explicit authored layers and their styling are preserved instead.

---

## Skill v2.1 — Orientation-Polymorphic Authoring (M2M v0.13)

**Skill v2.1 is strictly additive.** Every v2.0 field keeps its meaning; v2.1 only adds orientation-aware overrides so ONE package compiles cleanly to **9:16, 16:9, 1:1 and 4:5** without widescreen-only width traps. Set `skillVersion: "2.1"` when you use any field below; `skillVersion: "2.0"` remains valid for packages that do not.

### What v2.1 adds

1. **`grid.byAspectRatio`** — per-orientation grid overrides keyed by `"9:16" | "16:9" | "1:1" | "4:5"`. Each entry may override `columns`, `marginPct`, `gutterPct`, `columnStartsPct`, `spanWidthsPct` and `bands` (`headerY` / `bodyY` / `footerY`). Omitted aspects fall back to the authored v2.0 grid. Portrait rule of thumb: **≤2 columns on 9:16** (the compiler also clamps Grid density to ≤2 on 9:16).
2. **`plates[].flow`** — the StageRoot flow the Semantic Layout Compiler uses when this plate composes a beat: `"autoSplitToStack" | "column" | "row" | "heroBackdrop" | "centeredStatement"`. `autoSplitToStack` compiles to a 2-column Row on landscape and a vertical Header → Hero/Body → Footer stack on portrait.
3. **`plates[].byAspectRatio`** — per-orientation plate behavior: `headerAlign` (`"left" | "center" | "right"`), `heroPlacement` (`"aboveHeader" | "belowHeader" | "inline" | "rightColumn"`), `maxHeadlineWords`.
4. **`components[].responsive`** — orientation-aware stamp sizing:
   ```json
   "responsive": {
     "sizing": "fill",
     "minWidthPx": 280,
     "maxWidthPctByAspectRatio": { "9:16": 84, "16:9": 38, "1:1": 68 },
     "preserveTiltDeg": true
   }
   ```
   `sizing` is `"hug" | "fill" | "fixed"`. Never author a single hardcoded widescreen width as the only budget — give `maxWidthPctByAspectRatio` so portrait fills its Flex slot (legacy v2.0 cards without `responsive` are auto-adapted: `widthPct × 1.75` clamped to `84%` on 9:16).
5. **`copyRules.maxHeadlineWordsByAspectRatio`** — per-orientation headline word budgets, e.g. `{"9:16": 6, "16:9": 10}`. Portrait headlines are tighter by design.
6. **`visualCriticRubric`** — **3–5 concise visual checkpoints** consumed by the single-shot Vision Storyboard Critic (one contact-sheet pass, ≤3 findings). Write observable rules, not taste prose: e.g. `"Zero duplicated labels, zero mid-word breaks, and zero camera-sliced headlines."`

### v2.1 copy-paste template (output as a `.md` file)

```markdown
---
id: your-skill-slug
skillVersion: "2.1"
name: Your Skill Name
dimensionProfile: 2d
category: editorial
autoinvoke: true
tagline: One crisp sentence defining the aesthetic and pacing.
motionSignature:
  entrance: editorialMaskSlide
  easing: easeOut
  transitionOut: baselineMaskWipe
  staggerSec: 0.08
---

# Your Skill Name (Skill v2.1)

grid:
  columns: 6
  marginPct: 8
  gutterPct: 2
  bands: { headerY: [8, 20], bodyY: [22, 82], footerY: [84, 92] }
  byAspectRatio:
    "9:16": { columns: 2, marginPct: 8, bands: { headerY: [8, 20], bodyY: [22, 82], footerY: [84, 92] } }
    "16:9": { columns: 6, marginPct: 8, bands: { headerY: [8, 20], bodyY: [22, 82], footerY: [84, 92] } }

plates:
  - id: cover
    flow: autoSplitToStack
    byAspectRatio:
      "9:16": { headerAlign: left, heroPlacement: belowHeader, maxHeadlineWords: 6 }
      "16:9": { headerAlign: left, heroPlacement: inline, maxHeadlineWords: 10 }

components:
  - id: your-hero-card
    responsive: { sizing: fill, minWidthPx: 280, maxWidthPctByAspectRatio: { "9:16": 84, "16:9": 38 } }

copyRules:
  maxHeadlineWordsByAspectRatio: { "9:16": 6, "16:9": 10 }

visualCriticRubric:
  - Headline fits its column with no mid-word breaks.
  - No reading text inside the grid margins; global chrome never overlaps beat text.
  - One dominant focal hero per beat — never plain stacked generic boxes.
```

### Canonical enums (v0.13) — zero legacy traps

- `motionSignature.easing`: `auto | linear | easeIn | easeOut | easeInOut | expoOut | expoInOut | quintOut | quintInOut | springGentle | springBouncy | overshootSnap | elasticBounce`. **Never author `easeOutExpo`** — the importer maps it to `easeOut` with a notice; native canonical values are preserved.
- `plates[].flow` and `grid.byAspectRatio` keys above are exhaustive — do not invent flows or aspect keys.
- `responsive.sizing`: `hug | fill | fixed` only.
- `skillVersion`: `"2.0" | "2.1" | "3.0" | "3.1"` — all remain valid; `"3.1"` adds the v0.17 `lookDev3d` rungs (see Skill v3.1 below).

## Skill v3.1 — 3D look-dev rungs (M2M v0.17)

**Skill v3.1 is strictly additive.** `skillVersion: "2.0" | "2.1" | "3.0" | "3.1"` — every earlier version stays valid untouched; set `"3.1"` when you use the fields below. The new `lookDev3d` keys are the lowest (Skill) rung of the shading cascade `part > layer > beat > Skill > built-in`, merged **per field**:

- **`shadingMode`**: `"pbr" | "celQuantized" | "matteClay" | "technicalFlat"` — the film's default 3D shading.
- **`celConfig`**: `{ bands (2..5), shadowTintHex?, rimStrength (0..1) }`.
- **`edgeStyle`**: `{ mode: "none"|"crease"|"silhouetteHull"|"creaseAndHull"|"screenEdge", colorHex, lineWidthPx, creaseAngleDeg, opacity }` — hard-surface/cutaway looks should default to `creaseAndHull`.
- **`fxStyleDefault`**: `"pbr" | "cel" | "vectorCard"` — inherited by every `fxEmitter3d` that doesn't author `style`.
- **`calloutGrammar`**: `{ enabled, badgeBgHex?, badgeTextHex?, borderHex?, leaderColorHex?, fontRole?: "display"|"body"|"mono" }` — Skill-wide defaults for `pinTo3d` callout badges/leaders (a per-pin `leaderLine` wins).
- **`worldLightClockDefaults`**: one clock stop `{ atPct, sunAzimuthDeg, sunElevationDeg, keyColorHex?, keyIntensity?, ambientIntensity?, shadowTintHex?, skyTopHex?, skyHorizonHex? }` — the lowest rung of the per-beat `worldLightClock` (sky ramps need `envPreset: "physicalSky"`).

Put **look defaults in the Skill, rigs in Packs** — that split keeps the same assets renderable cel, clay, PBR or CAD under different Skills (zero single-style lock-in). Full field/bounds contract: project-JSON spec §15.2/§15.6/§15.8. Import via **`+ Import Skill / Pack`** in the Marketplace tab.

### Legacy v2.0 → v2.1 auto-adapter

Importing a `skillVersion: "2.0"` package stays lossless: `upgradeSkillToV21` adds `grid.byAspectRatio` (portrait content band ×1.75 clamped ≤84%, ≤2 portrait columns), `plates[].flow` + `byAspectRatio` presets, `components[].responsive` hints, `copyRules.maxHeadlineWordsByAspectRatio` and a default `visualCriticRubric` — identity, palette, bands, component layers and copy rules are preserved byte-for-byte, and re-running the upgrade is a deep-equal no-op.

## Copy-Paste Template (Output as a `.md` File)

```markdown
---
id: your-skill-slug
skillVersion: "2.0"
name: Your Skill Name
dimensionProfile: 2d
category: editorial
autoinvoke: true
tagline: One crisp sentence defining the aesthetic and pacing.
fontPairing:
  display: Space Grotesk
  body: Inter
  mono: JetBrains Mono
motionSignature:
  entrance: editorialMaskSlide
  easing: easeOut
  transitionOut: baselineMaskWipe
  staggerSec: 0.08
motionDna:
  easingFamily: expo-out
  staggerCadenceMs: 80
  overshootRatio: 0.0
  velocityPeak: 1.4
  spatialAxes: [y]
tasteDials:
  motionIntensity: 68
  visualDensity: 58
  spatialVariance: 45
radiusPx: 12
palette:
  surface: "#F6F5F0"
  card: "#FFFFFF"
  ink: "#111111"
  mutedInk: "#52525B"
  accent: "#D9381E"
  secondary: "#1D4ED8"
  border: "#D4D4D8"
  inkDark: "#111111"
  inkLight: "#FFFFFF"
variableModes:
  activeMode: light
  light:
    surface: "#F6F5F0"
    card: "#FFFFFF"
    ink: "#111111"
    mutedInk: "#52525B"
    border: "#D4D4D8"
    accent: "#D9381E"
    secondary: "#1D4ED8"
  dark:
    surface: "#0D0F14"
    card: "#161922"
    ink: "#F4F4F5"
    mutedInk: "#A1A1AA"
    border: "#27272A"
    accent: "#FF5A3D"
    secondary: "#60A5FA"
---

# Taste Skill: Your Skill Name

## Anti-Slop Bans
- BAN: Never mix more than 2 entrance families inside one beat.
- BAN: Never use low-contrast pastel text on light surfaces (WCAG AA >= 4.5:1 required).
- BAN: Never stamp centered x=50 totem-pole text stacks on every beat.

## Component Cheat-Sheet (6–8 Components)
- `your-skill-hero-title` (text): Oversized display headline with kicker [slots: kicker, headline]
- `your-skill-card` (card): Primary framed content card with 1px hairline border [slots: badge, title, body]
- `your-skill-callout` (callout): Compact status/quote callout strip with left accent bar [slots: label]
- `your-skill-metric` (hud): High-contrast tabular-nums stat readout [slots: value, label]
- `your-skill-pill` (control): Compact status pill tag [slots: label]
- `your-skill-cta` (control): Primary action button with WCAG-checked ink [slots: cta]
- Slot rule: every slot name MUST appear as its `{{token}}` inside the component's layers (e.g. slot `headline` → layer text `{{headline}}`). A slot with no matching token (or a token with no slot) is a defect that shows raw `{{tokens}}` on the stage.

## AI Component Extensibility Rule
If a film needs a UI card, HUD, or prop not listed above, synthesize a new component that strictly inherits this Skill's Light/Dark variableModes, corner radius, typography pairing, WCAG AA contrast (>= 4.5:1), and Motion DNA.
```

---

## Optional Authored Skill v2 JSON (Verbatim Recipes & Document Patch)

Use the following fenced blocks inside the same `.md` to preserve exact authored component layers and document settings. The importer reads only these labeled JSON blocks; prose and ordinary JSON fences are not treated as recipes. Authored JSON wins over Cheat-Sheet synthesis. Every authored recipe must include an ID; only Cheat-Sheet entries whose IDs have no authored recipe are synthesized, and are reported in import diagnostics.

```json skill-components
[
  {
    "id": "your-skill-hero-title",
    "name": "Hero Title",
    "category": "text",
    "description": "Authored headline lockup.",
    "slots": ["headline"],
    "layers": [{"id":"headline","kind":"text","text":"{{headline}}","x":0,"y":0,"z":1,"widthPct":78,"entrance":"editorialMaskSlide","easing":"easeOut"}]
  }
]
```

```json skill-doc-patch
{
  "docPatch": { "renderMode": "2dMinimal", "background": { "stageMood": "warmPaper" } },
  "beatDefaults": { "childEntrance": "editorialMaskSlide", "transitionOut": "baselineMaskWipe", "staggerStepSec": 0.08 },
  "chrome": { "globalLayers": [] },
  "grid": { "columns": 6, "marginPct": 8, "gutterPct": 2, "columnStartsPct": [8, 23, 38, 53, 68, 83], "spanWidthsPct": { "1": 13, "2": 28, "3": 43, "6": 88 }, "bands": { "headerY": [8, 22], "bodyY": [28, 80], "footerY": [84, 94] } },
  "plates": [],
  "rules": { "maxRadiusPx": 12 }
}
```

For `2d+3d` or `3d`, include a `3d` recipe with a real `model3d` layer. If neither a 3D Cheat-Sheet entry nor an authored 3D recipe exists, a bounded prop is synthesized with a warning. Generic props default to `torusKnot`; names that explicitly say cube, sphere, ring, etc. select that primitive. Optional massive dot swarms use `VoxelSwarm3D`, `particleTier: massive`, `particleShape3d: dot` and a bounded default of 10,000 particles with shadows disabled. Example entry for the `skill-components` array:

```json
{
  "id": "your-skill-orbit-prop",
  "name": "Orbit Prop",
  "category": "3d",
  "description": "Bounded procedural hero prop.",
  "slots": [],
  "layers": [{ "id": "prop", "kind": "model3d", "assembly3d": "Primitive3D", "primitiveShape": "torusKnot", "primitiveColor": "{{palette.accent}}", "renderPlane": "above2d", "envPreset": "studioSoftbox", "envIntensity": 1, "castShadow3d": true, "shadowSoftness3d": 4, "x": 0, "y": 0, "z": 2, "widthPct": 42 }]
}
```

A model layer may instead use `thingInstance: { "thingId": "hero" }` without `assembly3d` when a matching `thingDefinitions` entry is provided. For vector `liveBlend`, `targetFill` accepts either a hex string or a Paint object such as `{ "kind": "solid", "color": "#FF7A18" }`.

Every declared slot must occur as `{{slot}}` in the recipe, and every component token must be declared. Semantic palette tokens such as `{{palette.accent}}`, `token:accent`, and `var(--skill-accent)` are distinct from editable slots; `{{beat.index}}`, `{{beat.total}}`, and `{{beat.sectionLabel}}` are reserved for chrome. Bare semantic names are accepted in color fields for compatibility. Supported keys: `surface`, `card`, `ink`, `mutedInk`, `border`, `accent`, `secondary`, `inkDark`, `inkLight`. Unknown explicit tokens are errors with their exact nested path; authored colors remain unchanged in the recipe.

Chart `values` slots accept 1–64 finite numbers as comma-separated input or a JSON numeric array; a single number such as `12` is valid. The default chart sample is `32, 56, 78`; scalar metric `value` defaults to `0`. Color slots default to the selected palette accent (secondary color slots use the selected secondary).

### Recipe geometry & thumbnail parity

- Component `x`/`y` are local offsets around the stamp anchor; `z` is ascending paint order (background frames lower, text higher). Use explicit coordinates for composites. If no coordinates are authored, the gallery uses a safe legacy stack; hydration still defaults local offsets to zero.
- Vector `widthPct` is a stage-width percentage; `vectorViewBox` is `minX minY width height`; `heightScale` multiplies its native height. Thin rules should use a matching viewBox/path and a small width or height scale, not a full-card rectangle.
- Single controls/badges honor `previewBg`, `previewInk`, and native `boxStyle` (fill, border color/width, radius, padding and `hugContent`). Text `customColor` takes precedence over an accent fallback; use semantic tokens when the color must follow Light/Dark mode.
- Vector gradient stops are objects `{ offset, color, opacity? }`; swarm `colorGradient.stops` is a hex-string array. `widgetData.itemColors` and `particleConfig.colors` are also hex arrays. Duplicator `bg`/`color` and cursor `labelBgColor`/`labelTextColor` are token-aware color fields.

### Document patch, beat defaults & runtime rules

- `docPatch` may set `renderMode`, `dimensionProfile`, `motionSignature`, `tasteSkillId`, `background`, `typography`, `brandKit` and `audio`. Nested objects merge; authored patch values override Skill top-level defaults. A color-only background selects solid ground. Existing beat IDs, content and layers are never replaced by a Skill patch.
- `beatDefaults` is a whitelist: `childEntrance`, `childExit`, `transitionOut`, `transitionDurationSec`, `transitionOverlapSec`, `transitionEasing`, `transitionBezier`, `staggerMode`, `staggerStepSec`, `camera`, `foregroundSplitZ`, `backgroundOverride`. It applies to existing beats when a Skill is applied, and to editor/AI-created beats. Explicit AI beat fields win on creation; Skill application still applies its authored defaults.
- `rules` supports `allowedTransitions`, `forbiddenTransitions`, `forbiddenEntrances`, `glassmorphic` (`false` or `forbidden`), `maxRadiusPx`, `pillRadiusExempt`, `loopMotion`, `particleBurst`, `shadow`, `fontSizeMuScale`, `minContrast`, and copy bans. A `999` radius on a hugging pill/chip/badge/tag is exempt by default; explicit `pillRadiusExempt: false` keeps the cap. QA also checks global chrome and beat/layer copy.
- `grid` and `plates` are optional but recommended for repeatable composition. A plate is a named layout with slots; it is not a replacement for authored component layers. Preserve any authored Beat Blueprint / Storyboard prose: lean AI packs retain it while omitting implementation JSON fences.

## Parametric 3D in Skills (v0.14)

- A Skill's 3D components may carry `assembly3d: "ParametricScript3D"` with a compact
  15-40 line `parametricScript3d` script (constructors `box/cyl/sphere/torus/gear/
  threadedBolt/lofted/swept` + `cut/join/mirror/group/inst` + `.pbr({ preset, pattern,
  wear, ... })`) instead of long `Primitive3D` part lists. Scripts must be deterministic
  (no wall-clock/random without `vectorSeed`); named parts export as GLB nodes so
  explode/spin overrides keep working.
- **Live runtime rules (v0.14.6 → v0.14.9) — read these before writing a script:**
  1. **Z-up → Y-up at fit time.** The kernel emits METRES / **Z-up**; the bridge bakes
     `(x, y, z) → (x, z, −y)` before the uniform max-extent-1 fit. `z` is up in your
     script, `y` is up on stage — write `at=`/`move`/`rot` in script space and never
     pre-rotate to compensate.
  2. **`glbNodeOverrides[].spinAxis` pivots about the part's rest-pose bbox centre.**
     Because `at=(…)` is baked into the vertices (mesh origin stays `0,0,0`), the bridge
     measures the rest bounding-box centre once and applies `−centre → rotate → +centre`,
     so a `spinSpeed` part spins in place instead of orbiting the assembly origin. An
     explicit `group(path, members, pivot=(x, y, z))` sets the pivot instead.
  3. **Material precedence is strictly `glbNodeOverrides[].pbr` > script `mat(…)` > layer `pbr` > default.** Any `mat(...)` in the script beats the layer `pbr` block — by name,
     colour or explicit knob — and a per-node `pbr` override beats both.
  4. **`envPreset: "physicalSky"` stays visible under `backgroundOverride.family: "solid"`** —
     the dome renders behind the 3D foreground; a solid colour never covers it.
- Performance & preview notes: assemblies compile in <15 ms each in the Worker;
  geometry pre-flight (`near_miss`/`missed_cut`/`open_at`) should be clean before a
  Vision Critic pass; preview images handed to critics are box-filtered to <=800 px and
  <=700 KB with intact alpha (`shrinkPreviewImage`), full resolution stays on disk.

## Ink-Story-Shorts Defaults in a Skill (v0.14.16)

A Taste Skill v2.1 can carry flat 2D *ligne-claire* storytelling defaults the
same way it carries grid and polarity defaults — every field is optional in the
document, so a Skill only states the values it actually wants:

- **Document patch** — `inkShortProfile`: `palette` (`GOLDEN_SUN` | `BLUE_MOON` | `CUSTOM`), `outlineInkHex` (default `#0B0B0B`), `outlineThickness` (0.001–0.05, default `0.006`), `preserveFlatColor` (default `true`), `targetLufs` (−24…−10, default `−16`), and an optional `captionStyle` (`fontFamily` `Poppins`, `fontWeight` 700, `fontSizePx` 24–160 (80), `fillHex` `#DCA906`, `strokeHex` `#0B0B0B`, `strokePx` 0–20 (6), `yPct` 0.5–0.95 (0.80), `maxWordsPerChunk` 1–6 (4)).
- **Camera defaults** — set `beat.camera.movePreset` to one of the 11 travelling moves (`ORBIT`, `WHIP`, `PUSH_INTO`, `LOW_HERO_SYMMETRIC`, `POINT_PULLBACK_WHIP`, `SMEAR_WHIP_REVEAL`, `TOPDOWN_SPIN_ROLL`, `TOPDOWN_GRAPHIC`, `CORRIDOR_PUSH_INTO`, `CRANE_OVER_FOLLOW`, `FACE_PUSH_TO_EXTREME`). It compiles into the standard `camera.splineStops` list; **`splineStops` always wins** when a beat authors both, so a Skill's preset never traps an author who needs a bespoke path.
- **Character defaults** — a `rig_anchor` layer's `cutoutRig` (`height`, `facing`, `overheadSwapDeg` 30–85 [52], `tiltStartDeg` 10–70 [28], `svgRasterSizePx` 128–1024 [512], `proceduralFallback` [true]) plus `faceRig.visemeMode: "wordTimed"` with `wordTimings` and a `blinkSeed` (0–999999) so two characters never blink in lockstep.

Because these are ordinary MotionDoc keys, the Skill's `documentPatch` can set
`inkShortProfile` once and each beat only names its `movePreset` — no invented
field names, no hard-coded character assets.

## Import, Diagnostics & Round-Trip Packages

- Marketplace accepts a Markdown Skill alone, `skill.json` plus `components.json`, or a Markdown file with labeled `json skill-components` and `json skill-doc-patch` fences. You can select companions together; their IDs and versions must match.
- The importer reports exact parsed tokens, authored versus synthesized component counts, fallbacks, alias mappings, collisions, and Light/Dark WCAG contrast. If legacy `tokens` and canonical `palette` conflict, the palette wins for that key and a warning preserves both authored values. Warnings are visible; compiler errors require an explicit **Save incomplete result** choice. An existing ID offers **Save copy** (deterministic `-2`, `-3`, …) or **Update existing**; nothing is overwritten silently.
- Export includes Markdown plus both package JSON files. `components.json` carries `fontPairing`, `motionSignature`, palette/modes, DNA, and authored recipes so it can round-trip without losing the Skill's identity or 3D data. Downloaded Markdown preserves authored prose and appends missing implementation fences; the copied AI pack is lean and omits those JSON fences. OpenUI imports use compact encoded recipes so they can round-trip without bloating context.
- `componentSlots`, `slotValues`, and `slots` apply when the Inspector or AI workshop expands a `componentRef`; raw project import/load preserves the reference without expanding it. Precedence is `componentSlots` > `slotValues` > `slots`. Optional `colorMode: auto|light|dark` on a stamp overrides the global selection; `auto` follows the beat/stage.

## Tip: Importing an Existing OS / Brand Design System (`openui-1.0`)

Already have an `openui-1.0` JSON file (e.g. Windows 11 Fluent, iOS, Meta, Material)? You can import the `.json` (plus optional `foundations.json`) directly via **`+ Import Skill / Pack`** — M2M automatically compiles its Light/Dark palette, motion curves, and top 6–10 motion components into a lean Skill without bloating LLM context!

## Skill v3 & Packs (v0.14.22+) — when rules are not enough

A Skill carries *rules*. When a universe also needs reusable *geometry* — a hero character, a prop library, a set — graduate the Skill into a **Pack v1**: 0..1 Skill + 0..N Assets in one portable `.pack.md` (or `.zip`). The full authoring contract lives in the companion guide, **`m2m-create-a-pack-guide.md`** (Marketplace → **Pack Guide (.md)**, MCP resource `m2m://docs/create-a-pack-guide.md`). The essentials:

- **Skill v3 blocks are additive and optional** — every v2.0/v2.1 Skill validates untouched, and a Pack's `m2m-skill` fence may carry the same payload plus:
  - `lookDev3d`: `toneMapping` (`agx`|`aces`|`neutral`|`none`), `exposure`, `lightingRig`, `envPreset`, `floorMode`, `postFxDefaults` (`ssao`/`bloom`/`vignette`/`grain`), optional `inkShortProfile`.
  - `cameraGrammar`: `allowedMovePresets`, `focalLengthRangeMm`, `preferredSplineTiming`, `handheldIntensityMax`.
  - `audioIdentity`: `soundPack`, `musicBed`, `targetLufs` (default −16).
  Author these when the universe has a strong 3D or audio identity; omit them otherwise — never invent fields.
- **Films reference packs, never copy them.** A layer stores `assetRef: "<packId>/<kind>/<assetId>"` plus per-beat `assetOverrides` (pose, colour slots, expression, pivots…). Colour slots are either **pinned** identity hex (never adapts) or **`{{palette.*}}` tokens** (follow the film's palette).
- **One import button:** Marketplace → **`+ Import Skill / Pack`** auto-detects `.pack.md`, `.SKILL.md`, `skill.json` + `components.json`, `.zip` bundles, and `openui-1.0` JSON. Packs open a review modal (what's inside, field-level diff vs the installed copy, then **Update existing** or **Import as copy**); bad asset blocks are skipped with diagnostics, never fatal.
- **Legacy Skills adapt losslessly:** each Skill component becomes a `kind: "component"` asset in a generated Pack v1 manifest, so existing `.SKILL.md` libraries keep working inside the Pack system.
- **Missing packs never break a film:** unresolved `assetRef`s render deterministic Smart Placeholders, and a one-click banner hydrates them live the moment the pack is imported.

Rule of thumb: if another beat — or another film — will ever need the same character, prop, or component again, it belongs in a Pack, addressed by `assetRef`.
