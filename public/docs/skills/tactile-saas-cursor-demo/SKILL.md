---
name: Tactile SaaS Cursor Demo
id: tactile-saas-cursor-demo
description: Crisp daylight product walkthrough with clean application chrome, guided cursor interactions, and choreographed 2D pan-zoom.
autoinvoke: true
dimensionProfile: 2d
backgroundPreset: softAuroraEdge
stageMood: studioCycloramaWhite
typographyArchetype: precisionGrotesk
motionSignature:
  entrance: scaleSnapLock
  easing: springGentle
  transitionOut: magicMoveMorph
  staggerStepSec: 0.08
fontPairing:
  display: Plus Jakarta Sans
  body: Inter
  mono: JetBrains Mono
motionDna:
  easingFamily: springSnappy
  staggerStepSec: 0.08
  overshootRatio: 0.06
  velocityPeak: 0.82
  spatialAxes: [scale, y, opacity]
tokens:
  surface: "#F8FAFC"
  card: "#FFFFFF"
  ink: "#0F172A"
  mutedInk: "#64748B"
  accent: "#2563EB"
  secondary: "#10B981"
  border: "#E2E8F0"
---

# Tactile SaaS Cursor Demo

> **Dimension Profile:** `2d` · **Motion Signature:** `scaleSnapLock` / `springGentle` / `magicMoveMorph` (stagger `0.08s`) · **Fonts:** Plus Jakarta Sans + Inter + JetBrains Mono

## Visual Thesis & 60-30-10 Discipline

- 60% crisp daylight canvas (`#F8FAFC`), 30% elevated white UI cards with 1px slate borders (`#E2E8F0`) and soft depth shadows, 10% electric cobalt (`#2563EB`) for active states and clicks.
- Choreograph real product actions: `PromptSearchBar`, `BrowserFrame`, `NotificationToast`, and `cursor` layers gliding smoothly to targets.
- Use `camera.camera2dPath` for macro zoom-ins on buttons and states rather than noisy 3D tilts.

## Anti-Slop Bans

- No dark-mode neon cyberpunk frames when demonstrating a clean daylight SaaS workflow.
- No unmotivated 3D floating coins, cubes, or orbit camera moves.
- No overlapping toast stacks without staggered lifetimes (`inSec`/`outSec`).
- No walls of tiny unreadable dashboard text; distill each UI screen to 1 focal action.

## Component Cheat-Sheet (`components.json`)

- `saas-window-card` (surface): Clean rounded SaaS card with subtle border, soft shadow, and header bar. Slots: headline, caption.
- `saas-command-pill` (control): Interactive search/prompt bar ready for a cursor click or typewriter query. Slots: text.
- `saas-status-toast` (callout): Compact floating toast confirming a completed workflow event. Slots: text.
- `saas-primary-cta` (control): Electric cobalt primary button target for cursor click choreography. Slots: text.
- `saas-metric-tile` (card): Compact metric tile with cobalt delta badge and crisp slate framing. Slots: text.
- `saas-feature-pill` (callout): Soft tinted cobalt capsule badge for feature kickers. Slots: text.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact radii, borders, shadows, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
