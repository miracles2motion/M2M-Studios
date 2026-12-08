---
name: Editorial Data Storytelling
id: editorial-data-storytelling
description: Economist & NYT Upshot-grade analytical journalism on warm ivory paper with crisp serif headlines and frameless data graphics.
autoinvoke: true
dimensionProfile: 2d
backgroundPreset: warmPaperClassic
stageMood: editorialIvory
typographyArchetype: editorialAuthority
motionSignature:
  entrance: wordBlurRise
  easing: easeOut
  transitionOut: blurCrossfade
  staggerStepSec: 0.1
fontPairing:
  display: Instrument Serif
  body: IBM Plex Sans
  mono: JetBrains Mono
motionDna:
  easingFamily: editorialGlide
  staggerStepSec: 0.1
  overshootRatio: 0
  velocityPeak: 0.65
  spatialAxes: [y, opacity]
tokens:
  surface: "#FBF8F1"
  card: "#F3EDE0"
  ink: "#1C1917"
  mutedInk: "#6B655D"
  accent: "#B91C1C"
  secondary: "#1E40AF"
  border: "#D6CFC2"
---

# Editorial Data Storytelling

> **Dimension Profile:** `2d` · **Motion Signature:** `wordBlurRise` / `easeOut` / `blurCrossfade` (stagger `0.1s`) · **Fonts:** Instrument Serif + IBM Plex Sans + JetBrains Mono

## Visual Thesis & 60-30-10 Discipline

- 60% warm archival ivory (`#FBF8F1`), 30% deep charcoal ink (`#1C1917`) and hairline chart axes, 10% editorial crimson (`#B91C1C`) to highlight the single data series that proves the thesis.
- Pair `Instrument Serif` headlines with `IBM Plex Sans` annotations and frameless widgets (`cardChrome: "none"` or `"minimal"`).
- Calm, authoritative pacing — let charts draw cleanly and give readers time to absorb the numbers.

## Anti-Slop Bans

- No glossy dark-mode glass cards around editorial charts.
- No rainbow multi-color bar charts; highlight 1 focal series in crimson and mute peers in warm grey.
- No bouncy cartoon springs or whip-pan cuts.
- No plain text numbers when `metric`, `BarGrowth`, `SparklineTrend`, or `DonutRingChart` should animate the data.

## Component Cheat-Sheet (`components.json`)

- `editorial-chart-card` (card): Minimal top-ruled data header with title, source caption, and clean chart space. Slots: headline, caption.
- `editorial-pull-stat` (callout): Crimson counting metric anchored between two hairline rules. Slots: text.
- `editorial-kicker-tag` (hud): Small crimson uppercase kicker above a thin archival divider. Slots: text.
- `editorial-footnote-bar` (text): Muted bottom-aligned attribution line for data provenance. Slots: text.
- `editorial-callout-note` (callout): Warm sand callout box with left crimson border for key analytical takeaways. Slots: text.
- `editorial-comparison-header` (hud): Clean horizontal legend pairing crimson primary series with slate comparison. Slots: text.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
