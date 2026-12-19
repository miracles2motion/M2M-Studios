---
name: Editorial Daylight Glass
id: editorial-daylight-glass
skillVersion: "2.1"
description: Architectural sunlit studio pairing frosted glassmorphic UI surfaces with physical `frostedGlass` / `fresnelGlass` 3D hero forms.
autoinvoke: true
dimensionProfile: 2d+3d
backgroundPreset: architecturalSunlitBlinds
stageMood: studioCycloramaWhite
typographyArchetype: precisionGrotesk
motionSignature:
  entrance: focusPull
  easing: easeInOut
  transitionOut: focusRackDissolve
  staggerStepSec: 0.09
fontPairing:
  display: Instrument Serif
  body: Inter
  mono: JetBrains Mono
motionDna:
  easingFamily: opticalGlide
  staggerStepSec: 0.09
  overshootRatio: 0.02
  velocityPeak: 0.68
  spatialAxes: [z, opacity, scale]
tokens:
  surface: "#F6F7F9"
  card: "#FFFFFF"
  ink: "#111827"
  mutedInk: "#6B7280"
  accent: "#0EA5E9"
  secondary: "#6366F1"
  border: "#D1D5DB"
---

# Editorial Daylight Glass

> **Dimension Profile:** `2d+3d` · **Motion Signature:** `focusPull` / `easeInOut` / `focusRackDissolve` (stagger `0.09s`) · **Fonts:** Instrument Serif + Inter + JetBrains Mono


## Skill v2.1 — Orientation-Polymorphic Additions

`skillVersion: "2.1"` (additive over v2.0): `grid.byAspectRatio` (`9:16` / `16:9` margin+bands+columns overrides), `plates[].flow` (`autoSplitToStack` | `column` | `row` | `heroBackdrop` | `centeredStatement`) with per-orientation `byAspectRatio` presets, component `responsive: { sizing: "hug" | "fill" | "fixed", widthPct?, minHeightPct? }`, `copyRules.maxHeadlineWordsByAspectRatio` (e.g. `{"9:16": 6, "16:9": 10}`), and `visualCriticRubric` — 3–5 concrete visual checkpoints consumed by the single-shot Vision Storyboard Critic. Legacy v2.0 packages upgrade non-destructively via `upgradeSkillToV21`.

```json
{ "skillVersion": "2.1",
  "grid": { "byAspectRatio": { "9:16": { "columns": 2 }, "16:9": { "columns": 6 } } },
  "plates": [ { "flow": "autoSplitToStack", "byAspectRatio": { "9:16": { "maxHeadlineWords": 6 }, "16:9": { "maxHeadlineWords": 10 } } } ],
  "components": [ { "responsive": { "sizing": "fill" } } ],
  "copyRules": { "maxHeadlineWordsByAspectRatio": { "9:16": 6, "16:9": 10 } },
  "visualCriticRubric": ["Headline fits its column without mid-word breaks.", "No reading text inside the margins.", "Chrome never overlaps beat text."] }
```

## Visual Thesis & 60-30-10 Discipline

- 60% bright architectural cyclorama (`#F6F7F9`), 30% frosted translucent glass cards (`glassmorphic.enabled: true`) and sculptural `frostedGlass` 3D primitives, 10% refractive sky-blue (`#0EA5E9`) edge accents.
- Use `lightingRig: "softboxCyclorama"` and `floorMode: "shadowCatcher"` so 3D glass floats cleanly over sunlit backgrounds.
- Optical depth-of-field (`focusPull`, `focusRackDissolve`) creates calm luxury.

## Anti-Slop Bans

- No heavy black borders or brutalist comic shadows.
- No dark cyberpunk neon rims on a daylight glass film.
- No opaque cluttered UI stacks hiding the 3D sculptural hero.
- No loud `dropBounce` or `whipPanDirectional` transitions.

## Component Cheat-Sheet (`components.json`)

- `glass-frosted-panel` (card): Translucent architectural glass card with subtle specular border and serif title. Slots: headline, caption.
- `glass-prism-hero-3d` (3d): Sculptural translucent 3D rounded cube with frosted glass material and soft rotation.
- `glass-torus-lens-3d` (3d): Rim-lit `fresnelGlass` 3D torus floating behind editorial headlines.
- `glass-pill-badge` (callout): Airy translucent pill badge with sky-blue dot and slate mono label. Slots: text.
- `glass-metric-tile` (card): Translucent metric card with clean sky-blue counting number. Slots: text.
- `glass-cta-pill` (control): Dark charcoal pill button creating crisp contrast against daylight glass. Slots: text.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
