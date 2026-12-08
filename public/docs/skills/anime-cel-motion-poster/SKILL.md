---
name: Anime Cel Motion Poster
id: anime-cel-motion-poster
description: High-energy Japanese graphic poster cinema with halftone/dither grounds, bold ink borders, diagonal speed accents, and snappy stepped timing.
autoinvoke: true
dimensionProfile: 2d
backgroundPreset: halftoneScreen
stageMood: crimsonNoir
typographyArchetype: swissKinetic
motionSignature:
  entrance: scaleSnapLock
  easing: overshootSnap
  transitionOut: whipPanDirectional
  staggerStepSec: 0.05
fontPairing:
  display: Bricolage Grotesque
  body: Space Grotesk
  mono: JetBrains Mono
motionDna:
  easingFamily: impactSnap
  staggerStepSec: 0.05
  overshootRatio: 0.12
  velocityPeak: 0.98
  spatialAxes: [scale, x, rotationDeg]
tokens:
  surface: "#110D14"
  card: "#1D1523"
  ink: "#FFF8F0"
  mutedInk: "#C4B5C9"
  accent: "#FF2A5F"
  secondary: "#00E5FF"
  border: "#FFF8F0"
---

# Anime Cel Motion Poster

> **Dimension Profile:** `2d` · **Motion Signature:** `scaleSnapLock` / `overshootSnap` / `whipPanDirectional` (stagger `0.05s`) · **Fonts:** Bricolage Grotesque + Space Grotesk + JetBrains Mono

## Visual Thesis & 60-30-10 Discipline

- 60% ink-noir halftone stage (`#110D14`), 30% stark cream ink-framed poster blocks (`#FFF8F0`), 10% electric magenta-crimson (`#FF2A5F`) with razor cyan (`#00E5FF`) speed slashes.
- Posterized 12fps impact moments with hard offset comic shadows and diagonal kinetic energy.
- Bold graphic silhouettes and oversized impact typography dominate every beat.

## Anti-Slop Bans

- No timid pastel SaaS cards or soft blurred drop shadows.
- No slow floaty crossfades; cuts should snap with `whipPanDirectional` or `splitColumnShutter`.
- No muddy low-contrast text over busy halftone patterns — always back text with solid ink panels.
- No unmotivated 3D hardware primitives.

## Component Cheat-Sheet (`components.json`)

- `cel-poster-panel` (card): Hard-bordered dark panel with crisp magenta offset shadow and bold title. Slots: headline, caption.
- `cel-slash-tag` (callout): Parallelogram speed tag in electric crimson for kinetic chapter callouts. Slots: text.
- `cel-impact-stat` (card): High-contrast cyan & cream metric badge with heavy ink border. Slots: text.
- `cel-hud-strip` (hud): Technical monospaced poster header with crimson warning pip. Slots: text.
- `cel-title-lockup` (text): Cream display headline backed by an aggressive crimson accent bar. Slots: headline.
- `cel-cta-trigger` (control): Cream-on-crimson parallelogram action trigger with cyan offset shadow. Slots: text.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
