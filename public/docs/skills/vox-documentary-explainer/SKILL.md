---
name: Vox Documentary Explainer
id: vox-documentary-explainer
description: Investigative video-essay aesthetic with archival paper cutouts, yellow highlighter sweeps, timeline markers, and crisp lower-thirds.
autoinvoke: true
dimensionProfile: 2d
backgroundPreset: crosshairLedger
stageMood: warmPaper
typographyArchetype: geometricModern
motionSignature:
  entrance: highlightSweep
  easing: easeOut
  transitionOut: splitColumnShutter
  staggerStepSec: 0.09
fontPairing:
  display: Space Grotesk
  body: IBM Plex Sans
  mono: JetBrains Mono
motionDna:
  easingFamily: documentarySnap
  staggerStepSec: 0.09
  overshootRatio: 0.03
  velocityPeak: 0.84
  spatialAxes: [x, y, mask]
tokens:
  surface: "#EFECE4"
  card: "#FFFFFF"
  ink: "#18181B"
  mutedInk: "#52525B"
  accent: "#FACC15"
  secondary: "#0EA5E9"
  border: "#27272A"
---

# Vox Documentary Explainer

> **Dimension Profile:** `2d` · **Motion Signature:** `highlightSweep` / `easeOut` / `splitColumnShutter` (stagger `0.09s`) · **Fonts:** Space Grotesk + IBM Plex Sans + JetBrains Mono

## Visual Thesis & 60-30-10 Discipline

- 60% archival ledger ground (`#EFECE4`), 30% stark newsprint clipping cards and deep charcoal ink (`#18181B`), 10% signature documentary yellow (`#FACC15`) reserved for highlighter sweeps and timeline pins.
- Explain complex systems in visual chapters: date markers, newspaper-style quote clippings, and annotated step flows.
- Narrated pacing: every visual beat directly illustrates the spoken sentence.

## Anti-Slop Bans

- No glossy 3D glassmorphism or futuristic neon cyber aesthetics.
- No yellow text on white paper — yellow is a *surface* highlight behind dark charcoal ink (`#18181B`).
- No unmotivated camera spins; use crisp pan/push moves on evidence cutouts.
- No cluttered slides with more than 2 evidence cards per beat.

## Component Cheat-Sheet (`components.json`)

- `vox-highlighter-quote` (card): Newsprint clipping card with yellow highlight accent bar and crisp quote copy. Slots: headline, caption.
- `vox-year-pin` (hud): Bold yellow year badge anchored to a crisp charcoal timeline hairline. Slots: text.
- `vox-lower-third` (hud): Left-anchored speaker or location ID bar with yellow accent block. Slots: headline, caption.
- `vox-evidence-stat` (card): Charcoal framed stat card with high-contrast yellow counting metric. Slots: text.
- `vox-chapter-banner` (callout): Yellow highlight tape banner with bold uppercase chapter title. Slots: text.
- `vox-photo-slot` (surface): Replaceable documentary image slot framed in crisp white archival border. Slots: caption.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
