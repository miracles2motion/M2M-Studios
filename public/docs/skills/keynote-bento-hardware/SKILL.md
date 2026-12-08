---
name: Keynote Bento Hardware
id: keynote-bento-hardware
description: Flagship Silicon Valley keynote summary grid combining tight rounded bento tiles, bold tabular stats, and clean studio 3D hardware callouts.
autoinvoke: true
dimensionProfile: 2d+3d
backgroundPreset: brushedTitanium
stageMood: obsidianInk
typographyArchetype: precisionGrotesk
motionSignature:
  entrance: scaleSnapLock
  easing: springGentle
  transitionOut: softScaleThrough
  staggerStepSec: 0.06
fontPairing:
  display: Inter
  body: Plus Jakarta Sans
  mono: JetBrains Mono
motionDna:
  easingFamily: keynoteCrisp
  staggerStepSec: 0.06
  overshootRatio: 0.04
  velocityPeak: 0.86
  spatialAxes: [scale, y, opacity]
tokens:
  surface: "#0B0C10"
  card: "#161821"
  ink: "#F8FAFC"
  mutedInk: "#94A3B8"
  accent: "#3B82F6"
  secondary: "#A855F7"
  border: "#272B38"
---

# Keynote Bento Hardware

> **Dimension Profile:** `2d+3d` · **Motion Signature:** `scaleSnapLock` / `springGentle` / `softScaleThrough` (stagger `0.06s`) · **Fonts:** Inter + Plus Jakarta Sans + JetBrains Mono

## Visual Thesis & 60-30-10 Discipline

- 60% deep matte keynote stage (`#0B0C10`), 30% precision rounded bento tiles (`#161821`) with 1px slate hairlines (`#272B38`), 10% vivid keynote blue (`#3B82F6`) for hero specs and primary metrics.
- Use crisp modular bento grids (2×2 or 3-column asymmetric) where each tile holds ONE unmistakable stat, icon, or 3D chip.
- Tight `scaleSnapLock` stagger cascades build the entire spec sheet with keynote momentum.

## Anti-Slop Bans

- No cramped multi-sentence paragraphs inside bento tiles — max 1 headline + 1 short subline per tile.
- No inconsistent corner radii across sibling tiles; lock every bento tile to the same radius.
- No hand-drawn sketch wobbles or archival paper textures.
- No random entrance salads across tiles in the same grid.

## Component Cheat-Sheet (`components.json`)

- `bento-hero-tile` (card): Large rounded dark bento tile with vivid blue kicker and bold product headline. Slots: headline, caption.
- `bento-stat-tile` (card): Compact square bento tile displaying one giant counting benchmark. Slots: text.
- `bento-silicon-chip-3d` (3d): Beveled brushed-metal 3D rounded cube representing flagship custom silicon.
- `bento-pill-tag` (callout): Tinted keynote-blue capsule badge for spec categories. Slots: text.
- `bento-banner-strip` (hud): Wide rounded bento strip for summarizing 3 headline specs across one row. Slots: text.
- `bento-cta-button` (control): Signature keynote blue capsule CTA with crisp white label. Slots: text.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
