/**
 * Self-contained downloadable guide that users can paste into ChatGPT, Claude,
 * Gemini, Cursor, or OpenCode to design their own custom M2M Studio Taste Skill
 * (.md or openui-1.0 JSON) and import it directly into Marketplace -> My Library.
 */
export const M2M_CREATE_SKILL_GUIDE_MD = `# M2M Studio — Create Your Own Taste Skill Guide

> Paste this entire guide into **ChatGPT, Claude, Gemini, Cursor, or OpenCode** and tell the AI what aesthetic, brand, or motion style you want. Then save the generated \`.md\` file and click **\`+ Import Skill / Design System JSON\`** in M2M Studio's **Marketplace** tab.

---

## What an M2M Taste Skill Entails

A great Taste Skill is a **focused, anti-slop visual & motion system** (~700–1,000 tokens) that teaches both M2M Studio and any AI model how to design consistent, cinema-grade motion graphics without improvising random colors, fonts, or bouncy entrances.

Every M2M Taste Skill must define **6 parts**:

1. **Identity & Dimension Profile**
   - \`id\`: kebab-case slug (e.g. \`tokyo-editorial-noir\`). It is preserved when unused; existing IDs are never overwritten silently. Optional \`skillId\` may identify the original authoring system when distinct from a copied library ID.
   - \`name\`: crisp 2–4 word title
   - \`dimensionProfile\`: \`2d\` (pure lightweight 2D/UI/typography), \`2d+3d\` (hybrid 2D + Three.js 3D), or \`3d\` (3D-led). Hybrid and 3D Skills must include at least one bounded \`model3d\` component (for example \`Primitive3D\` with \`torusKnot\`, or \`VoxelSwarm3D\`).
   - \`tagline\`: 1 sentence describing the mood and visual grammar
2. **WCAG AA Color System (Light & Dark Modes)**
   - Define **60-30-10** semantic tokens for BOTH Light and Dark modes:
     - \`surface\` (60% canvas ground), \`card\` (30% elevated container), \`ink\` (primary text), \`mutedInk\` (captions), \`border\` (hairline divider), \`accent\` (10% focal color), \`secondary\` (supporting tone).
   - Author Light and Dark independently. Do not reuse a dark palette for Light, and never swap \`accent\` and \`secondary\` to hide a contrast problem. Optional \`inkDark\` and \`inkLight\` are the authored pair used to choose readable ink on filled controls; a missing pair falls back to the mode inks, then safe black/white.
   - \`variableModes.activeMode\` is the authored default. The Inspector's **Stamp color mode** can select \`auto\`, \`light\`, or \`dark\`; \`auto\` follows an enabled beat override, then the film ground. Project mode palettes are used only when that project is already attached to the same Skill.
   - **Mandatory WCAG AA Rule (\`>= 4.5:1\` contrast):**
     - \`ink\` on \`surface\` and \`ink\` on \`card\` MUST be \`>= 7:1\` (AAA) or at minimum \`>= 4.5:1\`.
     - Never put white text on bright yellow, cyan, lime, or pastel accents — use dark ink (\`#111111\`) on bright accents and pure white (\`#FFFFFF\`) on deep accents. M2M compares the authored \`inkDark\`/\`inkLight\` pair (or safe defaults) and picks the higher-contrast ink for generated filled controls.
     - Never use colored drop-shadows behind body/headline text (causes blurry haloing).
3. **Typography Pairing**
   - Pick from M2M's guaranteed offline Google Fonts (\`Inter\`, \`Space Grotesk\`, \`Bricolage Grotesque\`, \`Plus Jakarta Sans\`, \`Figtree\`, \`IBM Plex Sans\`, \`Instrument Serif\`, \`JetBrains Mono\`) or specify a custom uploaded font.
4. **Single Motion Signature & Motion DNA**
   - Pick **ONE** consistent motion grammar per Skill (no random motion salad!):
     - \`entrance\`: e.g. \`editorialMaskSlide\`, \`wordBlurRise\`, \`popSpring\`, \`scaleSnapLock\`, \`slideUp\`
     - \`easing\` (canonical: \`auto\`, \`linear\`, \`easeIn\`, \`easeOut\`, \`easeInOut\`, \`expoOut\`, \`expoInOut\`, \`quintOut\`, \`quintInOut\`, \`springGentle\`, \`springBouncy\`, \`overshootSnap\`, \`elasticBounce\`). Legacy aliases such as \`easeOutExpo\` map to \`easeOut\` with an explicit notice; native values are preserved.
     - \`transitionOut\`: e.g. \`baselineMaskWipe\`, \`magicMoveMorph\`, \`blurCrossfade\`, \`worldCameraContinuous\`
     - \`motionSignature.staggerSec\` is in seconds; \`motionDna.staggerCadenceMs\` is in milliseconds (typically \`40\`–\`140\`). Authored motion and typography values are preserved; only omitted fields receive visible fallbacks.
5. **Anti-Slop Bans (3–5 explicit prohibitions)**
   - Name the exact clichés forbidden in this Skill (e.g. *"No rainbow gradients"*, *"No centered totem-pole slide stacks"*, *"No generic bounce springs"*).
6. **6–10 Curated Motion Components** (recommended; every listed entry is parsed)
   - Define the core visual building blocks the AI and \`+ Layers → Skill Kit\` should reuse. List exact IDs under \`## Component Cheat-Sheet\` as \`- <component-id> (category): description [slots: slot1, slot2]\`. The importer preserves those IDs and synthesizes only entries without authored JSON.
     - \`text\` (Hero headline / kicker lockup)
     - \`card\` (Primary framed surface card with exact corner radius & border)
     - \`callout\` (Compact info/highlight strip or toast)
     - \`hud\` (Tabular-nums stat / metric readout)
     - \`control\` (Pill badge & primary CTA button)
     - \`surface\` (Progress meter / browser or device frame)
     - \`3d\` *(required for \`2d+3d\` and \`3d\` skills)*: bounded procedural hero prop / \`Primitive3D\` / \`VoxelSwarm3D\`; set \`renderPlane: above2d\` when it should sit above 2D typography.
   - Synthesized headline lockups use an accent kicker at \`1.8mu\` and headline \`lineHeight: 0.96\`; controls are centered, with CTA labels at \`1.8mu\`/\`800\`. Charts use minimal chrome, a \`0.25\` border opacity and semantic muted/ink/accent series colors. Explicit authored layers and their styling are preserved instead.

---

## Copy-Paste Template (Output as a \`.md\` File)

\`\`\`markdown
---
id: your-skill-slug
skillVersion: "2.0"
name: Your Skill Name
dimensionProfile: 2d
category: editorial
autoinvoke: true
tagline: One crisp sentence defining the aesthetic and pacing.
fontPairing:
  display: Space Grotesk
  body: Inter
  mono: JetBrains Mono
motionSignature:
  entrance: editorialMaskSlide
  easing: easeOut
  transitionOut: baselineMaskWipe
  staggerSec: 0.08
motionDna:
  easingFamily: expo-out
  staggerCadenceMs: 80
  overshootRatio: 0.0
  velocityPeak: 1.4
  spatialAxes: [y]
tasteDials:
  motionIntensity: 68
  visualDensity: 58
  spatialVariance: 45
radiusPx: 12
palette:
  surface: "#F6F5F0"
  card: "#FFFFFF"
  ink: "#111111"
  mutedInk: "#52525B"
  accent: "#D9381E"
  secondary: "#1D4ED8"
  border: "#D4D4D8"
  inkDark: "#111111"
  inkLight: "#FFFFFF"
variableModes:
  activeMode: light
  light:
    surface: "#F6F5F0"
    card: "#FFFFFF"
    ink: "#111111"
    mutedInk: "#52525B"
    border: "#D4D4D8"
    accent: "#D9381E"
    secondary: "#1D4ED8"
  dark:
    surface: "#0D0F14"
    card: "#161922"
    ink: "#F4F4F5"
    mutedInk: "#A1A1AA"
    border: "#27272A"
    accent: "#FF5A3D"
    secondary: "#60A5FA"
---

# Taste Skill: Your Skill Name

## Anti-Slop Bans
- BAN: Never mix more than 2 entrance families inside one beat.
- BAN: Never use low-contrast pastel text on light surfaces (WCAG AA >= 4.5:1 required).
- BAN: Never stamp centered x=50 totem-pole text stacks on every beat.

## Component Cheat-Sheet (6–8 Components)
- \`your-skill-hero-title\` (text): Oversized display headline with kicker [slots: kicker, headline]
- \`your-skill-card\` (card): Primary framed content card with 1px hairline border [slots: badge, title, body]
- \`your-skill-callout\` (callout): Compact status/quote callout strip with left accent bar [slots: label]
- \`your-skill-metric\` (hud): High-contrast tabular-nums stat readout [slots: value, label]
- \`your-skill-pill\` (control): Compact status pill tag [slots: label]
- \`your-skill-cta\` (control): Primary action button with WCAG-checked ink [slots: cta]
- Slot rule: every slot name MUST appear as its \`{{token}}\` inside the component's layers (e.g. slot \`headline\` → layer text \`{{headline}}\`). A slot with no matching token (or a token with no slot) is a defect that shows raw \`{{tokens}}\` on the stage.

## AI Component Extensibility Rule
If a film needs a UI card, HUD, or prop not listed above, synthesize a new component that strictly inherits this Skill's Light/Dark variableModes, corner radius, typography pairing, WCAG AA contrast (>= 4.5:1), and Motion DNA.
\`\`\`

---

## Optional Authored Skill v2 JSON (Verbatim Recipes & Document Patch)

Use the following fenced blocks inside the same \`.md\` to preserve exact authored component layers and document settings. The importer reads only these labeled JSON blocks; prose and ordinary JSON fences are not treated as recipes. Authored JSON wins over Cheat-Sheet synthesis. Every authored recipe must include an ID; only Cheat-Sheet entries whose IDs have no authored recipe are synthesized, and are reported in import diagnostics.

\`\`\`json skill-components
[
  {
    "id": "your-skill-hero-title",
    "name": "Hero Title",
    "category": "text",
    "description": "Authored headline lockup.",
    "slots": ["headline"],
    "layers": [{"id":"headline","kind":"text","text":"{{headline}}","x":0,"y":0,"z":1,"widthPct":78,"entrance":"editorialMaskSlide","easing":"easeOut"}]
  }
]
\`\`\`

\`\`\`json skill-doc-patch
{
  "docPatch": { "renderMode": "2dMinimal", "background": { "stageMood": "warmPaper" } },
  "beatDefaults": { "childEntrance": "editorialMaskSlide", "transitionOut": "baselineMaskWipe", "staggerStepSec": 0.08 },
  "chrome": { "globalLayers": [] },
  "grid": { "columns": 6, "marginPct": 8, "gutterPct": 2, "columnStartsPct": [8, 23, 38, 53, 68, 83], "spanWidthsPct": { "1": 13, "2": 28, "3": 43, "6": 88 }, "bands": { "headerY": [8, 22], "bodyY": [28, 80], "footerY": [84, 94] } },
  "plates": [],
  "rules": { "maxRadiusPx": 12 }
}
\`\`\`

For \`2d+3d\` or \`3d\`, include a \`3d\` recipe with a real \`model3d\` layer. If neither a 3D Cheat-Sheet entry nor an authored 3D recipe exists, a bounded prop is synthesized with a warning. Generic props default to \`torusKnot\`; names that explicitly say cube, sphere, ring, etc. select that primitive. Optional massive dot swarms use \`VoxelSwarm3D\`, \`particleTier: massive\`, \`particleShape3d: dot\` and a bounded default of 10,000 particles with shadows disabled. Example entry for the \`skill-components\` array:

\`\`\`json
{
  "id": "your-skill-orbit-prop",
  "name": "Orbit Prop",
  "category": "3d",
  "description": "Bounded procedural hero prop.",
  "slots": [],
  "layers": [{ "id": "prop", "kind": "model3d", "assembly3d": "Primitive3D", "primitiveShape": "torusKnot", "primitiveColor": "{{palette.accent}}", "renderPlane": "above2d", "envPreset": "studioSoftbox", "envIntensity": 1, "castShadow3d": true, "shadowSoftness3d": 4, "x": 0, "y": 0, "z": 2, "widthPct": 42 }]
}
\`\`\`

A model layer may instead use \`thingInstance: { "thingId": "hero" }\` without \`assembly3d\` when a matching \`thingDefinitions\` entry is provided. For vector \`liveBlend\`, \`targetFill\` accepts either a hex string or a Paint object such as \`{ "kind": "solid", "color": "#FF7A18" }\`.

Every declared slot must occur as \`{{slot}}\` in the recipe, and every component token must be declared. Semantic palette tokens such as \`{{palette.accent}}\`, \`token:accent\`, and \`var(--skill-accent)\` are distinct from editable slots; \`{{beat.index}}\`, \`{{beat.total}}\`, and \`{{beat.sectionLabel}}\` are reserved for chrome. Bare semantic names are accepted in color fields for compatibility. Supported keys: \`surface\`, \`card\`, \`ink\`, \`mutedInk\`, \`border\`, \`accent\`, \`secondary\`, \`inkDark\`, \`inkLight\`. Unknown explicit tokens are errors with their exact nested path; authored colors remain unchanged in the recipe.

Chart \`values\` slots accept 1–64 finite numbers as comma-separated input or a JSON numeric array; a single number such as \`12\` is valid. The default chart sample is \`32, 56, 78\`; scalar metric \`value\` defaults to \`0\`. Color slots default to the selected palette accent (secondary color slots use the selected secondary).

### Recipe geometry & thumbnail parity

- Component \`x\`/\`y\` are local offsets around the stamp anchor; \`z\` is ascending paint order (background frames lower, text higher). Use explicit coordinates for composites. If no coordinates are authored, the gallery uses a safe legacy stack; hydration still defaults local offsets to zero.
- Vector \`widthPct\` is a stage-width percentage; \`vectorViewBox\` is \`minX minY width height\`; \`heightScale\` multiplies its native height. Thin rules should use a matching viewBox/path and a small width or height scale, not a full-card rectangle.
- Single controls/badges honor \`previewBg\`, \`previewInk\`, and native \`boxStyle\` (fill, border color/width, radius, padding and \`hugContent\`). Text \`customColor\` takes precedence over an accent fallback; use semantic tokens when the color must follow Light/Dark mode.
- Vector gradient stops are objects \`{ offset, color, opacity? }\`; swarm \`colorGradient.stops\` is a hex-string array. \`widgetData.itemColors\` and \`particleConfig.colors\` are also hex arrays. Duplicator \`bg\`/\`color\` and cursor \`labelBgColor\`/\`labelTextColor\` are token-aware color fields.

### Document patch, beat defaults & runtime rules

- \`docPatch\` may set \`renderMode\`, \`dimensionProfile\`, \`motionSignature\`, \`tasteSkillId\`, \`background\`, \`typography\`, \`brandKit\` and \`audio\`. Nested objects merge; authored patch values override Skill top-level defaults. A color-only background selects solid ground. Existing beat IDs, content and layers are never replaced by a Skill patch.
- \`beatDefaults\` is a whitelist: \`childEntrance\`, \`childExit\`, \`transitionOut\`, \`transitionDurationSec\`, \`transitionOverlapSec\`, \`transitionEasing\`, \`transitionBezier\`, \`staggerMode\`, \`staggerStepSec\`, \`camera\`, \`foregroundSplitZ\`, \`backgroundOverride\`. It applies to existing beats when a Skill is applied, and to editor/AI-created beats. Explicit AI beat fields win on creation; Skill application still applies its authored defaults.
- \`rules\` supports \`allowedTransitions\`, \`forbiddenTransitions\`, \`forbiddenEntrances\`, \`glassmorphic\` (\`false\` or \`forbidden\`), \`maxRadiusPx\`, \`pillRadiusExempt\`, \`loopMotion\`, \`particleBurst\`, \`shadow\`, \`fontSizeMuScale\`, \`minContrast\`, and copy bans. A \`999\` radius on a hugging pill/chip/badge/tag is exempt by default; explicit \`pillRadiusExempt: false\` keeps the cap. QA also checks global chrome and beat/layer copy.
- \`grid\` and \`plates\` are optional but recommended for repeatable composition. A plate is a named layout with slots; it is not a replacement for authored component layers. Preserve any authored Beat Blueprint / Storyboard prose: lean AI packs retain it while omitting implementation JSON fences.

## Import, Diagnostics & Round-Trip Packages

- Marketplace accepts a Markdown Skill alone, \`skill.json\` plus \`components.json\`, or a Markdown file with labeled \`json skill-components\` and \`json skill-doc-patch\` fences. You can select companions together; their IDs and versions must match.
- The importer reports exact parsed tokens, authored versus synthesized component counts, fallbacks, alias mappings, collisions, and Light/Dark WCAG contrast. If legacy \`tokens\` and canonical \`palette\` conflict, the palette wins for that key and a warning preserves both authored values. Warnings are visible; compiler errors require an explicit **Save incomplete result** choice. An existing ID offers **Save copy** (deterministic \`-2\`, \`-3\`, …) or **Update existing**; nothing is overwritten silently.
- Export includes Markdown plus both package JSON files. \`components.json\` carries \`fontPairing\`, \`motionSignature\`, palette/modes, DNA, and authored recipes so it can round-trip without losing the Skill's identity or 3D data. Downloaded Markdown preserves authored prose and appends missing implementation fences; the copied AI pack is lean and omits those JSON fences. OpenUI imports use compact encoded recipes so they can round-trip without bloating context.
- \`componentSlots\`, \`slotValues\`, and \`slots\` apply when the Inspector or AI workshop expands a \`componentRef\`; raw project import/load preserves the reference without expanding it. Precedence is \`componentSlots\` > \`slotValues\` > \`slots\`. Optional \`colorMode: auto|light|dark\` on a stamp overrides the global selection; \`auto\` follows the beat/stage.

## Tip: Importing an Existing OS / Brand Design System (\`openui-1.0\`)

Already have an \`openui-1.0\` JSON file (e.g. Windows 11 Fluent, iOS, Meta, Material)? You can import the \`.json\` (plus optional \`foundations.json\`) directly via **\`+ Import Skill / Design System JSON\`** — M2M automatically compiles its Light/Dark palette, motion curves, and top 6–10 motion components into a lean Skill without bloating LLM context!
`;
