# M2M Studio — Art Director & Anti-Slop Taste Guide

> **Guide version: v0.14.02** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

This guide governs **visual taste, motion discipline, and component craft** for every M2M Studio film. Schema validity alone does not make a film worth watching; follow the 2-Phase Taste Lock and the 6 Anti-Slop Laws before writing JSON.

Companion files:
- Design rules (quality gates): https://m2m-studios.vercel.app/docs/m2m-design-rules.txt
- Neutral schema skeleton: https://m2m-studios.vercel.app/docs/m2m-schema-skeleton.txt
- Taste extractor (reverse-engineer references): https://m2m-studios.vercel.app/docs/m2m-taste-extractor.txt
- Standardized Taste Skills index: https://m2m-studios.vercel.app/docs/skills/index.json

---

## 1. The 2-Phase Taste Lock

Never jump straight into emitting raw beat JSON. Lock taste in two explicit phases:

### Phase 1 — Taste Lock (Plan before JSON)
Before authoring layers, lock these six decisions:
1. **Visual Thesis** — State the film's singular aesthetic identity in one sentence (e.g., *"Swiss brutalist print manifesto on stark bone stock with razor hairlines and zero gradients"*). Select a `tasteSkillId` and `dimensionProfile` (`"2d"`, `"2d+3d"`, or `"3d"`).
2. **60-30-10 Color Hierarchy** — Assign 60% ground (`surface`), 30% structural containers and primary ink (`card`, `ink`, `border`), and 10% single accent (`accent`) reserved strictly for metrics, highlights, and CTAs.
3. **Single Motion Signature** — Lock `motionSignature` at the `MotionDoc` root: `{ entrance, easing, transitionOut, staggerSec }` (and canonical `staggerStepSec` on beats). One physical grammar governs the entire film.
4. **Anti-Slop Bans** — List 3–5 concrete visual clichés forbidden in this film (e.g., no dark-mode cyan/purple glow gradients, no random 3D primitives on 2D UI films, no bouncy cartoon springs on editorial work).
5. **Layout Rhythm Map** — Assign a distinct composition geometry to every beat (e.g., Beat 1: Hero Solo → Beat 2: 60/40 Asymmetric Split → Beat 3: 3-Card Bento Grid → Beat 4: Macro Stat Callout → Beat 5: Focused CTA).
6. **Cross-Beat Continuity (`morphId`s)** — Name 1–2 persistent `morphId` anchors (such as `hero-frame`, `brand-mark`, or `primary-metric`) that carry smoothly across adjacent beats.

### Phase 2 — MotionDoc Execution
Author the `MotionDoc` JSON strictly inside your Phase 1 lock. Stamp `componentRef` recipes from the active Skill or build custom matching components that obey its exact semantic tokens.

---

## 2. The 6 Anti-Slop Laws

1. **Law 1 — One Visual Thesis, Zero Style Blending**
   Every beat must belong to the same world. Never mix editorial serif print on Beat 1, frosted glass SaaS on Beat 2, and neon cyberpunk 3D on Beat 3. Match `background.preset`, `stageMood`, `typography.archetype`, and `brandKit` to the active `tasteSkillId`.

2. **Law 2 — Strict 60-30-10 Color Hierarchy**
   60% calm ground, 30% structural ink and neutral cards, 10% accent. Never paint sibling cards in 4 competing neon colors. Maintain ≥4.5:1 text contrast on every card, pill, and dark/light surface.

3. **Law 3 — Single Motion Signature Curve**
   Cohesive motion comes from *restraint*, not variety for its own sake. Commit to one `motionSignature` (`entrance`, `easing`, `transitionOut`, `staggerSec`) and apply it across 80%+ of layers. Reserve a contrasting entrance (such as `popSpring` on a hero metric or `typewriter` on a terminal prompt) for at most one deliberate focal moment per beat.

4. **Law 4 — Enforce Explicit Anti-Slop Bans**
   - Never add 3D primitives, glowing orbs, or `orbitLeft` camera moves to a `2d` skill film.
   - Never place decorative rings, blobs, or glow shapes where they cross reading text.
   - Never repeat the same camera move or whip-pan randomly just to "add energy"; hold `static` or a restrained `pushIn` when typography or UI choreography carries the beat.
   - Never pad text with spaces to fake columns, and never put `/` in URLs (use `·`).

5. **Law 5 — Layout Rhythm Diversity**
   Avoid "centered headline + centered subtitle + centered pill" on consecutive beats. Alternate focal weight across the frame: left-anchored editorial masthead, asymmetric 2-column split, stepped diagonal cadence, dense bento grid, and negative-space hero stat.

6. **Law 6 — Cross-Beat Continuity (`morphId`)**
   Connect adjacent beats with shared `morphId` values on recurring frames, pills, or hero objects paired with `transitionOut: "magicMoveMorph"` or `"worldCameraContinuous"`. Continuity turns disconnected slides into a directed film.

---

## 3. AI Skill Component Extensibility Rule

> **For ChatGPT, Claude, Gemini, OpenCode, Cursor, and M2M Co-Director:**

When an active Taste Skill (`public/docs/skills/<id>/SKILL.md` + `components.json`) ships starter components:
1. **Direct Stamping (`componentRef`)** — You **may stamp starter component IDs directly** in any beat's `layers` array using `componentRef: "<recipe-id>"` with `(x, y)` placement, optional `text` / `headline` overrides, and `colorMode: "auto"|"light"|"dark"`. `auto` follows the beat/stage; explicit modes override it. M2M's deterministic hydrator expands `componentRef` into editable grouped `StageLayer[]` automatically; recipe coordinates are local offsets and `z` is ascending paint order.
2. **Skill-Consistent Invention** — You are **never limited** to the starter components. Whenever the story calls for a card, chart frame, ticker, split banner, or HUD element not present in `components.json`, **you may invent new matching components** as grouped `StageLayer[]` — provided they strictly follow the Skill's exact corner radii, border widths, shadows, typography pairing, `motionSignature`, and Light/Dark semantic tokens.
3. **Optional `newSkillComponent` Export** — When you invent a high-craft reusable component, you may include an optional `newSkillComponent` JSON block in your response (outside the film JSON, or in a separate code block) matching `SkillComponentRecipe` so the user can save it straight into their Library Skill:

```json
{
  "newSkillComponent": {
    "id": "custom-callout-strip",
    "name": "Callout Strip",
    "category": "callout",
    "description": "Skill-matched horizontal callout bar with left accent rule.",
    "slots": ["text"],
    "layers": [
      { "kind": "vector", "vectorPrimitive": "rectangle", "x": 0, "y": 0, "widthPct": 44, "heightScale": 0.18, "z": 1, "layerRole": "component" },
      { "kind": "text", "text": "KEY TAKEAWAY", "textRole": "monoLabel", "x": 0, "y": 0, "widthPct": 40, "z": 2, "align": "center", "layerRole": "component" }
    ]
  }
}
```

---

## 3b. Semantic Layout Compiler workflow (v0.13)

Replace manual `x/y` pixel-guessing with the compiler pipeline:

1. **Compose intent** as a `SceneTree`: `StageRoot` flow (`autoSplitToStack` for responsive split/stack), `Column`/`Row`/`Grid` for structure, `Text` nodes with `typeScale` + `maxLines` (never raw `fontSizeMu`), one `HeroCanvas` per beat for bespoke art/3D (`0..1000` local artboard, groupId `hero:<beat>:<canvas>`).
2. **Compile** (`composeBeatFromSceneTree`): safe-chrome insets from skill grid bands + `globalLayers` + watermark → flex layout with measured text heights → optical fitter (binary search, no mid-word breaks) → native layers.
3. **Lock the camera:** `enforceCameraSafe` re-projects reading text under every frame and clamps zoom/pan so nothing clips `3–97% × 4–96%`.
4. **Sanitize losslessly:** circles stay circles, numbers clamp, copy leaks scrub, duplicate ids rename — zero deletions.
5. **Look-Dev the first beat (optional, +1 call):** `generateBeatLookDevStudies` returns 2–3 genuinely distinct Beat-1 directions in ONE request; the owner picks a direction and its composition grammar carries into the batched build of Beats 2–N.
6. **Reflow** any time: `reflowFilmOrientation` recompiles SceneTree beats for the new aspect in one Undo.

Orientation laws: portrait = vertical stack (≤2 grid columns), landscape = split Row, square = compact stack. Headlines budget words tighter on `9:16` (`copyRules.maxHeadlineWordsByAspectRatio`).

## 4. Skill v2 Compiled Package Contract (`skill.json`)

Standardized Taste Skills live in `public/docs/skills/<id>/` with `SKILL.md`, `components.json`, and an optional compiled **`skill.json`** (`skillVersion: "2.0"` — reference package: `public/docs/skills/swiss-brutalist-grid/skill.json`):

- **`docPatch`** — Root `MotionDoc` defaults (`renderMode`, `dimensionProfile`, `motionSignature`, `tasteSkillId`, `background`, `typography`, `audio`, `brandKit`). Nested objects merge and patch values override Skill top-level defaults.
- **`beatDefaults`** — Per-beat motion & camera lock (`childEntrance`, `childExit`, `transitionOut`, transition timing/easing, `staggerMode`, canonical `staggerStepSec`, `camera`, `foregroundSplitZ`, `backgroundOverride`). Applies to existing beats when a Skill is applied and new editor/AI beats; explicit AI fields win on creation.
- **`chrome`** — Persistent `globalLayers` (e.g., running folio `{{beat.index}} · {{beat.total}}` and hairline rules) rendered above or below every beat.
- **`grid`** — Explicit column lookup table (`columns`, `marginPct`, `gutterPct`, `columnStartsPct`, `spanWidthsPct`, `bands: { headerY, bodyY, footerY }`).
- **`plates`** — Named beat layout blueprints (`cover`, `index`, `specSheet`, `dataPlate`, `statement`, `colophon`) with pre-aligned slot coordinates.
- **`rules` & `copyRules`** — Machine-checkable invariants (`allowedTransitions`, `forbiddenTransitions`, `forbiddenEntrances`, `glassmorphic: false|forbidden`, `maxRadiusPx`, `pillRadiusExempt`, `fontSizeMuScale`, `minContrast`, `bannedCopyPhrases`, `requireBriefNumbersOnly`). QA checks beat and global chrome; a `999` hugging pill/chip/badge/tag radius is exempt unless explicitly disabled.
- **`goldenExemplar`** — One concrete slop-vs-skill beat pair (`slopSummary` + schema-valid `skillBeatJson`).
- **`components`** — Reusable `SkillComponentRecipe[]` using native `boxStyle`, `{{placeholder}}` tokens (zero fabricated stats), and WCAG AA (`>= 4.5:1`) contrast.
