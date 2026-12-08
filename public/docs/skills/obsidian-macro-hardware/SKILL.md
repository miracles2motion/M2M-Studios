---
name: Obsidian Macro Hardware
id: obsidian-macro-hardware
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
