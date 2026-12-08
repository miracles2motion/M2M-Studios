---
name: Swiss Brutalist Grid
id: swiss-brutalist-grid
description: High-contrast International Typographic Style on stark bone grid paper with razor rules, zero gradients, and hairline precision.
autoinvoke: true
dimensionProfile: 2d
backgroundPreset: swissHairlineGrid
stageMood: alabasterGrid
typographyArchetype: swissKinetic
motionSignature:
  entrance: editorialMaskSlide
  easing: easeOut
  transitionOut: baselineMaskWipe
  staggerSec: 0.07
fontPairing:
  display: Space Grotesk
  body: Inter
  mono: JetBrains Mono
motionDna:
  easingFamily: exponentialOut
  staggerCadenceMs: 70
  overshootRatio: 0
  velocityPeak: 0.88
  spatialAxes: [y, mask]
tokens:
  surface: "#F4F3EE"
  card: "#FFFFFF"
  ink: "#111111"
  mutedInk: "#575652"
  accent: "#E12D39"
  secondary: "#1D3557"
  border: "#111111"
---

# Swiss Brutalist Grid

> **Dimension Profile:** `2d` · **Motion Signature:** `editorialMaskSlide` / `easeOut` / `baselineMaskWipe` (stagger `0.07s`) · **Fonts:** Space Grotesk + Inter + JetBrains Mono

## Visual Thesis & 60-30-10 Discipline

- 60% stark bone grid stock (`#F4F3EE`), 30% crisp black hairlines and stark white index blocks, 10% Swiss vermilion (`#E12D39`) reserved strictly for index numerals and key proof metrics.
- Hard 0–2px corners, visible structural grid alignment, flush-left typographic hierarchies, and zero drop-shadow haze.
- Every element arrives on a strict masked baseline wipe with zero elastic bounce.

## Anti-Slop Bans

- No blurred drop shadows, frosted glass, neon glows, or multi-stop gradients.
- No 3D primitives, floating coins, or orbit camera moves.
- No bouncy `dropBounce` or `elasticPop` entrances.
- No centered-everything slide decks; use asymmetric column splits and flush-left baselines.

## Component Cheat-Sheet (`components.json`)

- `swiss-index-card` (card): Zero-radius bordered index card with monospaced numeral header and bold title. Slots: headline, caption.
- `swiss-vermilion-stamp` (callout): Hard-edged vermilion accent stamp for issue numbers or chapter callouts. Slots: text.
- `swiss-kpi-cell` (card): Bordered tabular metric cell with counting readout and hairline top rule. Slots: text.
- `swiss-masthead-strip` (hud): Top folio strip with double hairline rule and uppercase folio metadata. Slots: text.
- `swiss-statement-block` (text): Heavy grotesque statement anchored by a vertical vermilion margin bar. Slots: headline.
- `swiss-cta-bar` (control): Solid black action bar with crisp white uppercase monospace label. Slots: text.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
