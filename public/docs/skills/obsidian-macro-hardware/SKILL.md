---
name: Obsidian Macro Hardware
id: obsidian-macro-hardware
skillVersion: "2.1"
description: Industrial luxury hardware reveal on anodized obsidian with brushed-titanium 3D geometry, macro rim lighting, and precision engineering HUDs.
autoinvoke: true
dimensionProfile: 2d+3d
backgroundPreset: obsidianAnodized
stageMood: studioCycloramaDark
typographyArchetype: systemsMono
motionSignature:
  entrance: editorialMaskSlide
  easing: easeInOut
  transitionOut: worldCameraContinuous
  staggerStepSec: 0.08
fontPairing:
  display: Space Grotesk
  body: Inter
  mono: JetBrains Mono
motionDna:
  easingFamily: heavyPrecision
  staggerStepSec: 0.08
  overshootRatio: 0
  velocityPeak: 0.72
  spatialAxes: [z, rotY, opacity]
tokens:
  surface: "#080A0F"
  card: "#12151E"
  ink: "#F1F5F9"
  mutedInk: "#94A3B8"
  accent: "#F59E0B"
  secondary: "#38BDF8"
  border: "#272E3F"
---

# Obsidian Macro Hardware

> **Dimension Profile:** `2d+3d` · **Motion Signature:** `editorialMaskSlide` / `easeInOut` / `worldCameraContinuous` (stagger `0.08s`) · **Fonts:** Space Grotesk + Inter + JetBrains Mono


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

- 60% anodized obsidian cyclorama (`#080A0F`), 30% brushed titanium 3D silhouettes (`brushedMetal`) and 1px hairline telemetry HUDs, 10% precision tungsten amber (`#F59E0B`) for spec callouts.
- Use `lightingRig: "macroKeyLight"` or `"neonEdge"` with restrained `postFx: { vignette: 0.18, bloom: 0.15, ssao: 0.35 }`.
- Slow, weighty camera glides (`pushIn`, `orbitLeft` with low `moveAmount`) convey machined mass.

## Anti-Slop Bans

- No pastel toy clay shaders (`pixarSoftClay`) or playful sketch wobbles.
- No oversaturated purple/pink neon cyberpunk gradients.
- No fast jittery camera cuts; hardware moves with damped precision.
- No opaque giant boxes blocking the hero 3D hardware silhouette.

## Component Cheat-Sheet (`components.json`)

- `obsidian-device-hero-3d` (3d): Machined `phone` 3D primitive in brushed titanium with subtle clearcoat sheen.
- `obsidian-core-ring-3d` (3d): Brushed-metal 3D cylinder/coin core with tungsten amber emissive accent.
- `obsidian-spec-hud` (hud): Hairline dark spec card with tungsten amber index line and mono technical readout. Slots: headline, caption.
- `obsidian-metric-block` (card): Minimal frameless counting stat with amber top rule for hardware benchmarks. Slots: text.
- `obsidian-serial-strip` (hud): Low-profile engineering status bar for top or bottom safe-zone edges. Slots: text.
- `obsidian-cta-plate` (control): Tungsten amber primary action plate with obsidian uppercase label. Slots: text.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
