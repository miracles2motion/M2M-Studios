---
name: Kinetic Typography Manifesto
id: kinetic-typography-manifesto
description: High-impact rhythmic typography film where oversized expressive display type IS the sole visual architecture.
autoinvoke: true
dimensionProfile: 2d
backgroundPreset: warmPaperClassic
stageMood: obsidianInk
typographyArchetype: editorialAuthority
motionSignature:
  entrance: wordStagger
  easing: overshootSnap
  transitionOut: verticalEditorialPush
  staggerStepSec: 0.06
fontPairing:
  display: Bricolage Grotesque
  body: Inter
  mono: JetBrains Mono
motionDna:
  easingFamily: snappyDecel
  staggerStepSec: 0.06
  overshootRatio: 0.08
  velocityPeak: 0.94
  spatialAxes: [y, scale]
tokens:
  surface: "#0C0D10"
  card: "#16181F"
  ink: "#F8F7F2"
  mutedInk: "#9BA1AE"
  accent: "#D9FF3F"
  secondary: "#FF5E3A"
  border: "#2B2F3A"
---

# Kinetic Typography Manifesto

> **Dimension Profile:** `2d` · **Motion Signature:** `wordStagger` / `overshootSnap` / `verticalEditorialPush` (stagger `0.06s`) · **Fonts:** Bricolage Grotesque + Inter + JetBrains Mono

## Visual Thesis & 60-30-10 Discipline

- 60% deep obsidian ink (`#0C0D10`), 30% monumental warm-chalk display type (`#F8F7F2`), 10% acid-chartreuse (`#D9FF3F`) highlight pills and punctuation strikes.
- Typography fills 70–85% of the frame width; no decorative icons, cards, or stock clutter competing with the words.
- Punchy cadence synced to spoken rhythm: rapid word staggers followed by deliberate static holds.

## Anti-Slop Bans

- No UI dashboard widgets, browser frames, or 3D meshes.
- No passive paragraphs; cap beats at 3–7 punchy display words.
- No generic blue/purple gradient backdrops.
- No tiny 2.5mu captions floating in empty black space.

## Component Cheat-Sheet (`components.json`)

- `manifesto-hero-slam` (text): Oversized display headline with inline accent highlight and tight line rhythm. Slots: headline.
- `manifesto-accent-pill` (callout): High-contrast chartreuse capsule tag with near-black uppercase typography. Slots: text.
- `manifesto-split-contrast` (text): Strikethrough old paradigm stacked directly above bold new paradigm. Slots: headline, caption.
- `manifesto-stat-punch` (card): Frameless giant counting metric with minimal mono subtitle. Slots: text.
- `manifesto-chapter-ticker` (hud): Minimal top-left beat index with accent square indicator. Slots: text.
- `manifesto-closing-stamp` (control): Bordered dark sign-off CTA framed by an acid accent underline. Slots: text.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
