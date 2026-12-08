---
name: Organic Bioluminescence Sheet3D
id: organic-bioluminescence-sheet3d
description: Living botanical & deep-ocean cinema powered by zero-thickness `Sheet3D` membranes, `surfaceMap` vein textures, and iridescent PBR sheen.
autoinvoke: true
dimensionProfile: 2d+3d
backgroundPreset: auroraCurtains
stageMood: emeraldNocturne
typographyArchetype: editorialAuthority
motionSignature:
  entrance: wordBlurRise
  easing: easeInOut
  transitionOut: blurCrossfade
  staggerStepSec: 0.12
fontPairing:
  display: Instrument Serif
  body: Figtree
  mono: JetBrains Mono
motionDna:
  easingFamily: organicSine
  staggerStepSec: 0.12
  overshootRatio: 0
  velocityPeak: 0.55
  spatialAxes: [y, z, opacity]
tokens:
  surface: "#041214"
  card: "#092226"
  ink: "#ECFEFF"
  mutedInk: "#7DD3C8"
  accent: "#2DD4BF"
  secondary: "#A78BFA"
  border: "#164E54"
---

# Organic Bioluminescence Sheet3D

> **Dimension Profile:** `2d+3d` · **Motion Signature:** `wordBlurRise` / `easeInOut` / `blurCrossfade` (stagger `0.12s`) · **Fonts:** Instrument Serif + Figtree + JetBrains Mono

## Visual Thesis & 60-30-10 Discipline

- 60% deep abyssal teal (`#041214`), 30% flexing `Sheet3D` / `Group3D` organic membranes with procedural `veins` surface maps and iridescent sheen, 10% bioluminescent cyan-mint (`#2DD4BF`) accents.
- Use `floorMode: "none"` or `"shadowCatcher"` and gentle `postFx: { bloom: 0.28, vignette: 0.22 }` so glowing petals/wings float weightlessly.
- Slow breathing motion (`asymmetricStroke` / `sine` oscillation) paired with whisper-quiet `Instrument Serif` captions.

## Anti-Slop Bans

- No sharp brutalist grids, corporate SaaS browser frames, or blocky slab-edge 3D cubes.
- No harsh `whipPanDirectional` or `dropBounce` cartoon springs.
- No opaque heavy cards covering the living 3D specimen.
- No bloom above `0.4` that washes out fine serif typography.

## Component Cheat-Sheet (`components.json`)

- `bio-petal-sheet-3d` (3d): Zero-thickness flexing `Sheet3D` organic petal with procedural vein map and iridescent sheen.
- `bio-spore-swarm-3d` (3d): Soft circular-SDF `VoxelSwarm3D` dot cloud drifting in a spiral formation.
- `bio-specimen-label` (hud): Translucent deep-teal plate with serif species title and mono taxonomy tag. Slots: headline, caption.
- `bio-glow-pill` (callout): Subtle mint-bordered capsule tag with crisp cyan-white uppercase label. Slots: text.
- `bio-metric-float` (card): Frameless luminous counting readout that floats cleanly beside 3D specimens. Slots: text.
- `bio-cta-capsule` (control): Bioluminescent mint pill button with deep abyssal ink label. Slots: text.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
