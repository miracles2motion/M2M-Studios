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
   - \`id\`: kebab-case slug (e.g. \`tokyo-editorial-noir\`)
   - \`name\`: crisp 2–4 word title
   - \`dimensionProfile\`: \`2d\` (pure lightweight 2D/UI/typography), \`2d+3d\` (hybrid 2D + Three.js 3D), or \`3d\` (3D-led). Hybrid and 3D Skills must include at least one bounded \`model3d\` component (for example \`Primitive3D\` with \`torusKnot\`, or \`VoxelSwarm3D\`).
   - \`tagline\`: 1 sentence describing the mood and visual grammar
2. **WCAG AA Color System (Light & Dark Modes)**
   - Define **60-30-10** semantic tokens for BOTH Light and Dark modes:
     - \`surface\` (60% canvas ground), \`card\` (30% elevated container), \`ink\` (primary text), \`mutedInk\` (captions), \`border\` (hairline divider), \`accent\` (10% focal color), \`secondary\` (supporting tone).
   - **Mandatory WCAG AA Rule (\`>= 4.5:1\` contrast):**
     - \`ink\` on \`surface\` and \`ink\` on \`card\` MUST be \`>= 7:1\` (AAA) or at minimum \`>= 4.5:1\`.
     - Never put white text on bright yellow, cyan, lime, or pastel accents — use dark ink (\`#111111\`) on bright accents and pure white (\`#FFFFFF\`) on deep accents.
     - Never use colored drop-shadows behind body/headline text (causes blurry haloing).
3. **Typography Pairing**
   - Pick from M2M's guaranteed offline Google Fonts (\`Inter\`, \`Space Grotesk\`, \`Bricolage Grotesque\`, \`Plus Jakarta Sans\`, \`Figtree\`, \`IBM Plex Sans\`, \`Instrument Serif\`, \`JetBrains Mono\`) or specify a custom uploaded font.
4. **Single Motion Signature & Motion DNA**
   - Pick **ONE** consistent motion grammar per Skill (no random motion salad!):
     - \`entrance\`: e.g. \`editorialMaskSlide\`, \`wordBlurRise\`, \`popSpring\`, \`scaleSnapLock\`, \`slideUp\`
     - \`easing\` (must be one of: \`auto\`, \`linear\`, \`easeIn\`, \`easeOut\`, \`easeInOut\`, \`springGentle\`, \`springBouncy\`, \`overshootSnap\`, \`elasticBounce\`)
     - \`transitionOut\`: e.g. \`baselineMaskWipe\`, \`magicMoveMorph\`, \`blurCrossfade\`, \`worldCameraContinuous\`
     - \`staggerCadenceMs\`: \`40\`–\`140\` ms
5. **Anti-Slop Bans (3–5 explicit prohibitions)**
   - Name the exact clichés forbidden in this Skill (e.g. *"No rainbow gradients"*, *"No centered totem-pole slide stacks"*, *"No generic bounce springs"*).
6. **6–10 Curated Motion Components**
   - Define the core visual building blocks the AI and \`+ Layers → Skill Kit\` should reuse:
     - \`text\` (Hero headline / kicker lockup)
     - \`card\` (Primary framed surface card with exact corner radius & border)
     - \`callout\` (Compact info/highlight strip or toast)
     - \`hud\` (Tabular-nums stat / metric readout)
     - \`control\` (Pill badge & primary CTA button)
     - \`surface\` (Progress meter / browser or device frame)
     - \`3d\` *(required for \`2d+3d\` and \`3d\` skills)*: bounded procedural hero prop / \`Primitive3D\` / \`VoxelSwarm3D\`; set \`renderPlane: above2d\` when it should sit above 2D typography.

---

## Copy-Paste Template (Output as a \`.md\` File)

\`\`\`markdown
---
id: your-skill-slug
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
palette:
  surface: "#F6F5F0"
  card: "#FFFFFF"
  ink: "#111111"
  mutedInk: "#52525B"
  accent: "#D9381E"
  secondary: "#1D4ED8"
  border: "#D4D4D8"
variableModes:
  activeMode: light
  light:
    surface: "#F6F5F0"
    card: "#FFFFFF"
    ink: "#111111"
    mutedInk: "#52525B"
    border: "#D4D4D8"
    accent: "#D9381E"
  dark:
    surface: "#0D0F14"
    card: "#161922"
    ink: "#F4F4F5"
    mutedInk: "#A1A1AA"
    border: "#27272A"
    accent: "#FF5A3D"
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

For \`2d+3d\` or \`3d\`, include a \`3d\` recipe with a real \`model3d\` layer (for example \`assembly3d: "Primitive3D"\`, \`primitiveShape: "torusKnot"\`, \`renderPlane: "above2d"\`). A bounded prop is synthesized with a warning only when no 3D component is authored. Every declared slot must occur as \`{{slot}}\` in the recipe, and every component token must be declared; global tokens such as \`{{beat.index}}\` are reserved for chrome. Chart \`values\` slots accept comma-separated finite numbers or a JSON numeric array; color slots default to the selected palette accent.

## Tip: Importing an Existing OS / Brand Design System (\`openui-1.0\`)

Already have an \`openui-1.0\` JSON file (e.g. Windows 11 Fluent, iOS, Meta, Material)? You can import the \`.json\` (plus optional \`foundations.json\`) directly via **\`+ Import Skill / Design System JSON\`** — M2M automatically compiles its Light/Dark palette, motion curves, and top 6–10 motion components into a lean Skill without bloating LLM context!
`;
