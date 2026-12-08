---
name: Hand-Crafted Sketch Boil
id: hand-crafted-sketch-boil
description: Tactile analog notebook & risograph animation using cotton paper, hand-wobbled vector strokes (`vectorRoughness`), and 12fps posterized charm.
autoinvoke: true
dimensionProfile: 2d
backgroundPreset: cottonRagWatercolor
stageMood: warmPaper
typographyArchetype: humanistCreator
motionSignature:
  entrance: popSpring
  easing: springBouncy
  transitionOut: floodShapeMorph
  staggerStepSec: 0.11
fontPairing:
  display: Bricolage Grotesque
  body: Figtree
  mono: JetBrains Mono
motionDna:
  easingFamily: steppedBoil
  staggerStepSec: 0.11
  overshootRatio: 0.14
  velocityPeak: 0.78
  spatialAxes: [scale, rotationDeg, y]
tokens:
  surface: "#F7F1E3"
  card: "#FFFDF7"
  ink: "#231F20"
  mutedInk: "#6E665C"
  accent: "#E76F51"
  secondary: "#2A9D8F"
  border: "#231F20"
---

# Hand-Crafted Sketch Boil

> **Dimension Profile:** `2d` · **Motion Signature:** `popSpring` / `springBouncy` / `floodShapeMorph` (stagger `0.11s`) · **Fonts:** Bricolage Grotesque + Figtree + JetBrains Mono

## Visual Thesis & 60-30-10 Discipline

- 60% cotton rag paper (`#F7F1E3`), 30% ink-outlined sketch cards (`vectorRoughness: 0.35–0.55`) and warm charcoal marker type, 10% risograph terracotta (`#E76F51`) and teal highlights.
- Set `format.posterizeFps: 12` for authentic hand-animated cel-boil cadence.
- Slight playful rotations (`-2°` to `+2°`) and hand-drawn arrows/speech bubbles keep the frame organic.

## Anti-Slop Bans

- No sterile corporate SaaS glassmorphism or razor-perfect 0-roughness tech HUDs.
- No 3D metallic PBR shaders or neon dark-mode glows.
- No excessive wobble (`vectorRoughness > 0.7`) that breaks legibility.
- No cramped multi-column tables; keep every beat open like a sketchbook page.

## Component Cheat-Sheet (`components.json`)

- `sketch-note-card` (card): Hand-drawn rough-ink card with offset ink shadow and warm cream paper fill. Slots: headline, caption.
- `sketch-speech-callout` (callout): Wobbled speech bubble vector with crisp charcoal caption. Slots: text.
- `sketch-highlighter-banner` (text): Hand-stroked terracotta highlighter bar behind bold ink headline. Slots: headline.
- `sketch-sticker-badge` (callout): Playful teal star badge with hand-drawn ink outline and short label. Slots: text.
- `sketch-metric-circle` (card): Hand-circled metric readout like an editor circling a key figure in ink. Slots: text.
- `sketch-cta-button` (control): Offset-shadow terracotta pill button with wobbled ink border. Slots: text.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
