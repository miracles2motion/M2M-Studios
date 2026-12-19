---
name: Swiss Brutalist Grid
id: swiss-brutalist-grid
skillVersion: "2.1"
description: High-contrast International Typographic Style on warm grid paper with 6-column hairlines, zero glass, and disciplined masked reveals.
autoinvoke: true
dimensionProfile: 2d
backgroundPreset: swissHairlineGrid
stageMood: warmPaper
typographyArchetype: swissKinetic
motionSignature:
  entrance: editorialMaskSlide
  easing: easeOut
  transitionOut: splitColumnShutter
  staggerStepSec: 0.06
fontPairing:
  display: Space Grotesk
  body: Inter
  mono: JetBrains Mono
motionDna:
  easingFamily: exponentialOut
  staggerStepSec: 0.06
  overshootRatio: 0
  velocityPeak: 0.88
  spatialAxes: [y, mask]
tokens:
  surface: "#F4F3EE"
  card: "#FFFFFF"
  ink: "#111111"
  mutedInk: "#575652"
  accent: "#E12D1E"
  secondary: "#1D4ED8"
  border: "#111111"
---

# Swiss Brutalist Grid (Skill v2.1)

> **Dimension Profile:** `2d` (`renderMode: "2dMinimal"`, `stageMood: "warmPaper"`, `lightingRig: "flatCatalog"`) · **Motion Signature:** `editorialMaskSlide` / `easeOut` / `splitColumnShutter` (`staggerMode: "staggerCascade"`, `staggerStepSec: 0.06`) · **Fonts:** Space Grotesk + Inter + JetBrains Mono · **Compiled Package:** `skill.json`

## Skill v2.1 — Orientation-Polymorphic Additions

This package is **`skillVersion: "2.1"`** — strictly additive over v2.0; every v2.0 field keeps its meaning.

```json
{
  "skillVersion": "2.1",
  "grid": {
    "marginPct": 8,
    "bands": { "headerY": [8, 20], "bodyY": [22, 82], "footerY": [84, 92] },
    "byAspectRatio": {
      "9:16":  { "columns": 2, "marginPct": 8, "bands": { "headerY": [8, 20], "bodyY": [22, 82], "footerY": [84, 92] } },
      "16:9":  { "columns": 6, "marginPct": 8, "bands": { "headerY": [8, 20], "bodyY": [22, 82], "footerY": [84, 92] } }
    }
  },
  "plates": [
    { "id": "cover", "flow": "autoSplitToStack",
      "byAspectRatio": { "9:16": { "headerAlign": "left", "heroPlacement": "belowHeader", "maxHeadlineWords": 6 },
                          "16:9": { "headerAlign": "left", "heroPlacement": "inline", "maxHeadlineWords": 10 } } }
  ],
  "components": [ { "id": "swiss-hero-title", "responsive": { "sizing": "fill" } } ],
  "copyRules": { "maxHeadlineWordsByAspectRatio": { "9:16": 6, "16:9": 10 } },
  "visualCriticRubric": [
    "Grid margins respected — no reading text inside the 8% margin bands.",
    "Headlines fit their column with no mid-word breaks.",
    "Global chrome (folio/telemetry) never overlaps beat text.",
    "Reading text keeps ≥4.5:1 contrast against its surface.",
    "At most one hero focal point per beat — no floating loose primitives."
  ]
}
```

- `grid.byAspectRatio` overrides `marginPct`/`bands`/`columns` per orientation; omitted aspects fall back to the v2.0 grid.
- `plates[].flow` selects the StageRoot flow the Semantic Layout Compiler uses (`autoSplitToStack`, `column`, `row`, `heroBackdrop`, `centeredStatement`).
- `components[].responsive` carries `{ sizing: "hug" | "fill" | "fixed", widthPct?, minHeightPct? }` for stamp sizing in both orientations.
- `copyRules.maxHeadlineWordsByAspectRatio` budgets headline words per orientation (9:16 is tighter).
- `visualCriticRubric` (3–5 checkpoints) feeds the single-shot Vision Storyboard Critic pass.

## Visual Thesis & 60-30-10 Discipline

- **60%** warm bone grid paper (`#F4F3EE`), **30%** crisp black hairlines (`#111111`) and stark white index cards (`#FFFFFF`), **10%** Swiss vermilion (`#E12D1E`) on folio tags and margin bars plus cobalt (`#1D4ED8`) on secondary spec accents.
- Hard `0–2px` corners (`maxRadiusPx: 4`), visible 6-column structural grid (`starts: [8, 22.3, 36.7, 51, 65.3, 79.7]`), flush-left typographic hierarchies (`fontSizeMuScale: [2.8, 4.2, 6.6, 10.5]`), and zero drop-shadow haze.
- Every element arrives on `editorialMaskSlide` with `easeOut` (`overshootRatio: 0`), static front-clean camera (`preset: "frontClean"`, `move: "static"`), and persistent `globalLayers` chrome (`{{beat.index}} · {{beat.total}}` + top hairline rule).

## Anti-Slop Bans

- No frosted glass (`glassmorphic: "forbidden"`), blurred drop shadows (`shadow: "none"`), neon glows, or multi-stop gradients.
- No rounded pill corners above `4px` (`maxRadiusPx: 4`).
- No 3D primitives, floating coins, or `orbit*` camera moves.
- No bouncy `dropBounce`, `elasticPop`, `popSpring`, or `letterWave` entrances; no `overshootSnap` easing.
- No fabricated metrics like `"98.4%"` or `"Verified fidelity"` — use brief-bound numbers only (`requireBriefNumbersOnly: true`).
- No centered-everything slide decks; use the 6 named Plates below and flush-left baselines.

## Named Plates (`skill.json#plates`)

1. **`cover`** — Asymmetric flush-left masthead with vermilion folio tag (`swiss-vermilion-stamp`), oversized `10.5mu` headline, and `4.2mu` subtitle.
2. **`index`** — Top double-hairline masthead (`swiss-masthead-strip`) above a 2-column `swiss-index-card` grid.
3. **`specSheet`** — Asymmetric 2:4 split pairing a left-rail cobalt spec header with structured right-column copy.
4. **`dataPlate`** — Three-column tabular `swiss-kpi-cell` ledger band with brief-bound counting metrics.
5. **`statement`** — Single manifesto thesis anchored by `swiss-statement-block` and generous negative space.
6. **`colophon`** — Closing headline, solid black `swiss-cta-bar`, and bottom hairline metadata.

## Golden Exemplar (Slop vs. Skill)

- **Slop (Forbidden):** Centered frosted-glass card (`fillMode: "glass"`, `radiusPx: 24`), `orbitLeft` camera on a 2D beat, mixed `dropBounce` + `elasticPop` entrances, neon gradient pill, and fake `"98.4% Verified fidelity"` readout.
- **Skill (Canonical):** `frontClean` + `static` camera, `staggerMode: "staggerCascade"`, `staggerStepSec: 0.06`, `transitionOut: "splitColumnShutter"`, vermilion `boxStyle` folio tag (`radiusPx: 0`, `#E12D1E` fill / `#FFFFFF` ink), and flush-left `10.5mu` headline on column 1 (`x: 8` start, `editorialMaskSlide` / `easeOut`). Full JSON lives in `skill.json#goldenExemplar`.

## Component Cheat-Sheet (`components.json`)

- `swiss-index-card` (card): Zero-radius bordered index card with cobalt spec numeral header (`#1D4ED8`) and bold flush-left title. Slots: `indexCode`, `headline`.
- `swiss-vermilion-stamp` (callout): Hard-edged hug-content vermilion folio tag (`#E12D1E`) using native `boxStyle` (`radiusPx: 0`). Slots: `folioTag`.
- `swiss-kpi-cell` (card): Bordered tabular metric cell with cobalt top rule (`#1D4ED8`) and brief-bound counting readout. Slots: `metricValue`, `metricLabel`.
- `swiss-masthead-strip` (hud): Top folio strip with double hairline rule and uppercase folio metadata. Slots: `mastheadText`.
- `swiss-statement-block` (text): Heavy grotesque statement anchored by a vertical vermilion margin bar (`#E12D1E`). Slots: `statement`.
- `swiss-cta-bar` (control): Solid black hug-content action bar using native `boxStyle` (`radiusPx: 2`) with white uppercase monospace label. Slots: `ctaLabel`.

## AI Component Extensibility Rule

ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director may **stamp any starter component above directly** via `componentRef: "<id>"` at any `(x, y)` with optional `text` / `headline` overrides. You are **not limited** to these starters: whenever the beat needs a new layout, chart frame, or callout, **invent new matching components** using this Skill's exact `0–2px` radii, hairline borders, `boxStyle` surfaces, typography pairing, and Light/Dark semantic tokens, and optionally return a `newSkillComponent` JSON block so the user can save it into their Library Skill.
