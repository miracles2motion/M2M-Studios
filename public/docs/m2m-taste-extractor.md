# M2M Studio — Taste Extractor (Reference → Reusable Skill)

> **Guide version: v0.14.04** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

Use this workflow to reverse-engineer **any reference video, storyboard, design system, or existing `.project.json`** into a standardized M2M Taste Skill (`SKILL.md` + `components.json`) that any AI assistant can reuse deterministically.

---

## 1. Extract the 5 Taste Pillars

Inspect 3–6 key frames (or beats) from the reference and record:

1. **Dimension Profile (`dimensionProfile`)**
   - `"2d"` — Pure flat graphic, editorial, UI/SaaS, documentary, or cel-poster work.
   - `"2d+3d"` — Hybrid 2D typography/HUD paired with 3D studio hardware, glass, or `Sheet3D`/`Group3D` hero objects.
   - `"3d"` — Full spatial 3D world with continuous camera paths.

2. **Color & Surface Tokens (`tokens`)**
   - Extract the 60-30-10 palette: `surface`, `card`, `ink`, `mutedInk`, `accent`, `secondary`, `border`.
   - Define both `light` and `dark` semantic mode equivalents when the aesthetic supports polarity switching.
   - Map to the closest M2M `backgroundPreset` and `stageMood`.

3. **Typography Pairing (`fontPairing`)**
   - Choose authentic bundled `@fontsource` families: `Inter`, `Space Grotesk`, `Instrument Serif`, `Bricolage Grotesque`, `Plus Jakarta Sans`, `IBM Plex Sans`, `Figtree`, `JetBrains Mono`.
   - Record `display`, `body`, and optional `mono`, plus tracking/weight discipline.

4. **Quantified `MotionDna` + `motionSignature`**
   Measure the reference's movement physics and emit:
   ```yaml
   motionSignature:
     entrance: editorialMaskSlide
     easing: easeOut
     transitionOut: baselineMaskWipe
     staggerSec: 0.08
   motionDna:
     easingFamily: exponentialOut      # e.g. crispLinear, exponentialOut, springSnappy, steppedCel, organicSine
     staggerCadenceMs: 80              # typical inter-element delay in ms (40–180)
     overshootRatio: 0.04              # 0.0 = critically damped, 0.05–0.15 = subtle settle, >0.2 = bouncy
     velocityPeak: 0.85                # 0.4 = slow drift, 0.75 = crisp UI, 0.95 = whip/impact
     spatialAxes: ["y", "opacity"]     # dominant animated axes: x, y, z, scale, rotY, opacity, mask
   ```

5. **Anti-Slop Bans**
   Write 3–5 explicit prohibitions that protect the extracted taste from drifting into generic defaults.

---

## 2. Author `SKILL.md` (Target: 650–900 Tokens)

Save to `public/docs/skills/<skill-id>/SKILL.md` with YAML frontmatter:

```markdown
---
name: Your Skill Name
id: your-skill-id
description: One-sentence visual thesis and ideal use case.
autoinvoke: true
dimensionProfile: 2d
motionSignature:
  entrance: editorialMaskSlide
  easing: easeOut
  transitionOut: baselineMaskWipe
  staggerSec: 0.08
fontPairing:
  display: Space Grotesk
  body: Inter
  mono: JetBrains Mono
motionDna:
  easingFamily: exponentialOut
  staggerCadenceMs: 80
  overshootRatio: 0.04
  velocityPeak: 0.85
  spatialAxes: [y, opacity]
tokens:
  surface: "#F5F2EB"
  card: "#FFFFFF"
  ink: "#111111"
  mutedInk: "#5A5A5A"
  accent: "#E63946"
  secondary: "#1D3557"
  border: "#111111"
---
```

Follow the frontmatter with:
- **Visual Thesis & 60-30-10 Rules** (3–4 tight bullets)
- **Anti-Slop Bans** (3–4 tight bullets)
- **Component Cheat-Sheet** (6–8 compact one-line entries listing `id` + role + slots)
- **AI Component Extensibility Rule** (allowing direct `componentRef` stamping AND inventing new skill-matched components with optional `newSkillComponent` JSON)

Marketplace accepts `SKILL.md` alone, `skill.json` plus `components.json`, or a Markdown file with labeled `json skill-components` and `json skill-doc-patch` fences. Authored recipe IDs and nested layer data win over Cheat-Sheet synthesis. Every authored recipe must include an ID; only Cheat-Sheet entries whose IDs have no authored recipe are synthesized and explicitly reported. Import diagnostics show parsed tokens, authored/synthesized counts, WCAG ratios in both modes, and collisions. Re-importing an existing ID offers **Save copy** (`id-2`, `id-3`, …) or **Update existing**; it never overwrites silently. Export provides Markdown plus both package JSON files and preserves `skillId` when distinct from `id`. Compiler errors stay visible and require an explicit save choice; companion IDs and versions must match. OpenUI imports stay on the OpenUI compiler and may use a compact, lossless recipe block in their lean Markdown.

---

## 2b. Extract Skill v2.1 orientation data (v0.13)

When reverse-engineering a reference system for M2M v0.13, also extract:

- **`grid.byAspectRatio`** — measure the system's margins/band positions at `9:16` and `16:9` (portrait bands sit lower/tighter; ≤2 columns on `9:16`). Emit both keys; keep the authored v2.0 grid as fallback.
- **`plates[].flow`** — does the system split side-by-side on desktop (`autoSplitToStack`) or stack vertically? Set `flow` plus per-orientation `headerAlign` / `heroPlacement` / `maxHeadlineWords`.
- **Component `responsive` sizing** — for each stampable component record `{ "sizing": "fill|hug|fixed", "minWidthPx": N, "maxWidthPctByAspectRatio": { "9:16": A, "16:9": B } }`. Never emit a single widescreen-only width as the only budget.
- **`copyRules.maxHeadlineWordsByAspectRatio`** — count headline words in portrait vs landscape captures (e.g. `{"9:16": 6, "16:9": 10}`).
- **`visualCriticRubric`** — write 3–5 CONCRETE, observable visual checkpoints the Vision Storyboard Critic can verify from a contact sheet (e.g. "Zero duplicated labels, zero mid-word breaks, and zero camera-sliced headlines."). No vague taste prose.
- Set `skillVersion: "2.1"` on the package; v2.0-only packages remain importable and upgrade via `upgradeSkillToV21`.

## 3. Extract 6–10 Reusable Components (`components.json`)

Save to `public/docs/skills/<skill-id>/components.json` as a JSON array of `SkillComponentRecipe` objects:
- Author every child layer's `x` and `y` as **local offsets relative to `(0, 0)`** (the stamp anchor). When hydrated at `(targetX, targetY)`, M2M adds `(targetX, targetY)` to each child's local `(x, y)` and assigns a shared `groupId`.
- Keep `z` ordered cleanly (`1` for backgrounds/frames, `2` for accents/rules, `3` for primary text/metrics).
- Declare `slots` (e.g., `["text"]`, `["headline", "caption"]`) so `componentRef` overrides map predictably. Every declared slot must have a matching `{{slot}}` token in the recipe; undeclared tokens are also reported. `{{palette.accent}}` and other semantic palette tokens are distinct from editable slots; `{{beat.index}}`, `{{beat.total}}` and `{{beat.sectionLabel}}` are reserved chrome tokens.
- Chart `values` slots accept comma-separated finite numbers or a JSON numeric array; color slots default to the selected palette accent.
- Cover core archetypes: `surface`, `card`, `callout`, `control`, `text`, `hud` (and `3d` for `2d+3d` skills). A hybrid/3D recipe must contain a real `model3d` assembly or a `thingInstance.thingId` matching a document definition.

```json
[
  {
    "id": "your-skill-badge",
    "name": "Status Badge",
    "category": "callout",
    "description": "Compact bordered label pill.",
    "previewBg": "#FFFFFF",
    "previewAccent": "#E63946",
    "previewInk": "#111111",
    "previewBorder": "#111111",
    "previewRadiusPx": 4,
    "slots": ["text"],
    "layers": [
      {
        "kind": "vector",
        "name": "Badge surface",
        "layerRole": "component",
        "vectorPrimitive": "roundedRectangle",
        "vectorCornerRadius": 6,
        "vectorFill": { "kind": "solid", "color": "#FFFFFF", "opacity": 1 },
        "vectorStroke": { "kind": "solid", "color": "#111111", "opacity": 1 },
        "vectorStrokeWidth": 2,
        "x": 0,
        "y": 0,
        "z": 1,
        "widthPct": 24,
        "heightScale": 0.24
      },
      {
        "kind": "text",
        "name": "Badge label",
        "layerRole": "component",
        "text": "{{text}}",
        "textRole": "monoLabel",
        "align": "center",
        "fontSizeMu": 2.2,
        "fontWeight": 700,
        "colorTone": "custom",
        "customColor": "#111111",
        "x": 0,
        "y": 0,
        "z": 2,
        "widthPct": 21
      }
    ]
  }
]
```
