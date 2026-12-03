> **Historical research record:** the proposal below was later owner-approved and implemented in part as Phase 6. Its original “not started” and sequencing statements describe the research date, not current status. Use [`PHASE 6 - CREATIVE INTELLIGENCE.md`](PHASE%206%20-%20CREATIVE%20INTELLIGENCE.md) and [`REMAINING-WORK.md`](REMAINING-WORK.md) for current status and open items.

# Creativity Research — Model-Independent Design Intelligence

## Approval Boundary

Owner-requested research, 2026-12-01. This document investigates which phase owns creative
quality, what the wider field does about "AI slop", and proposes roadmap changes. It is
research and proposal only — no implementation is authorized by this document. The owner
will brief the Microsoft TRELLIS idea separately later; TRELLIS is parked below and no
design work should assume it.

## The Question

Which phase makes output creative **regardless of the model used** — good design, good
backgrounds, real vectors/illustration instead of loose shapes, good text, brand-faithful
colour — given that models differ in strength and the engine is supposed to *teach* the model?

## Short Answer

**No current phase owns creative quality end-to-end.** It is fragmented:

| Roadmap phase | Creative relevance | Gap |
| --- | --- | --- |
| Phase 3 — Scene Intelligence (accepted) | Measured facts for the agent | Facts without taste or vocabulary |
| Phase 4 — Vector Workbench (acceptance pending) | Real construction tools (paths, booleans, masks, symbols) | Tools without art direction |
| Phase 5 — Motion Systems (in progress, paused WIP) | Choreography machinery (keyframes, rigs, modifiers) | Motion vocabulary, not design quality |
| Phase 6 — Composition & Asset Intelligence | Components, asset library, preflight | Infrastructure, scheduled late |
| Phase 10 — Co-Director Autonomy (renumbered) | Plan/execute/observe/revise loop | The loop, but nothing to judge *against* |

The v0.07.82 creativity fixes (retired 3D stencils, creation-first contract, brand-origin
distinction) and v0.07.86 (Layout Guard, richness audit, composition contract) are down
payments. The repo's own audit already named the core diseases: **F09** prescriptive prompts
stamping one composition, **F15** unset brand conflated with authored brand, **F20** "existing
QA certifies mechanics, not creative fulfillment."

**Proposal: insert a dedicated phase immediately after Phase 5 —
"Creative Intelligence & Design Quality" — and shift current Phases 6–10 down by one.**
Phase 5 must finish first under the Phase Gate Rule; creativity machinery then builds on
Phase 5's motion vocabulary instead of inventing a parallel one.

**Decision (owner, 2026-12-02): AGREED.** This is now Phase 6 — Creative Intelligence &
Design Quality; former Phases 6–10 are renumbered 7–11 in the roadmap. Implementation
specification: `PHASE 6 - CREATIVE INTELLIGENCE.md`. Building it still requires Phase 5
completion + acceptance first, and the owner's explicit start signal for Phase 6.

## What the Field Actually Does (research findings)

### 1. Codified taste as installable "skills" (agentskills.io SKILL.md pattern)

- **elayadesign/ai-design-skills** — small, opinionated skill packs. `landing-page-design`
  splits strategy (intake → structure → conversion copy) from a *non-negotiable visual system*
  (exact type scale, spacing, radius, background, icon and motion rules). `figma-designer`
  enforces "bind, don't type": every fill/spacing bound to tokens, foundations built before
  screens, screenshot-after-each-section, self-check checklist before finishing.
- **sickn33/agentic-awesome-skills** — 3,000+ skills with catalog discovery, agent-owned
  selection and plan preview. Lesson: taste must be *addressable* — named, indexed,
  selectable units, not one giant prompt.
- Transferable pattern: **rules with exact values + workflow order + a finishing checklist**
  beat exhortations like "be creative" every time, on every model.

### 2. taste-skill (Leonxlnx) — the most complete anti-slop system found

- **House rules win over everything** (nine numbered, testable rules).
- **The brief's kind decides everything**: classify the subject first (software / product /
  service / place…), and each kind gets different composition plans, media strategy and
  effect budgets ("shader scenes only where the trade is technical; a café gets photographs").
- **Dealers, not choices**: deterministic scripts *deal* palettes (by trade), layouts and
  "moments" (one or two crafted highlights per page). The model arranges dealt cards inside
  rules instead of inventing from the global average.
- **A finish gate**: a checker runs in a real browser (layout collision, tap size,
  breakpoints, copy-lint) as a Stop hook; the agent may not declare done until it passes
  (bounded rounds + explicit waivers).
- Licensed real photography preferred over drawn renders; real full-colour icons, never
  hand-drawn substitutes.

### 3. MengTo/Skills — design-first film & illustration craft (closest to M2M)

- **Design-first workflow**: brief → facts file → plan/layouts → build with helper kits →
  **blind judging rounds** (fresh judges see shuffled stills + anchors, score against a
  rubric, never see the builder's reasoning) → fix rounds until scenes reach 8/10.
- **Illustration as named style systems**: 15 selectable illustration styles (flat, halftone
  line, isometric mono, ink sketch, vintage emblem…) — style is a *system you pick*, not
  freeform noodling.
- **A growing motion-scenes library**: `url-to-motion-design` turns admired films into
  original rebuilt scenes ("same look and motion ideas, our own words, no trace of the
  original brand") that become reusable library entries.
- Scenes are **pure functions of time anchored to narration words**; dedicated anti-slop
  audit skills run as a passive gate that *preserves art direction* instead of forcing a
  neutral redesign. Key line: "Slop is not a color, font, gradient, card, or animation. It
  is a choice made by reflex rather than for the product."

### 4. The anti-slop stack (convergent across sources)

Slop is the model's highest-probability default (Inter/Roboto, purple gradients, centered
hero, three identical cards). Models converge on the median; you escape by *constraining
the choice space in layers*, weakest to strongest:

1. **Tokens** — locked palette/type/spacing; the agent may only spend tokens, never invent.
2. **Shells/templates** — strong starting compositions instead of a blank canvas.
3. **Rules (DESIGN.md)** — explicit ban lists *plus* positive rules, in the project's own file.
4. **References** — screenshots/reference frames; "a picture beats prose."
5. **Verification** — rendered-output checkers + blind judges; the builder never grades itself.

### 5. Programmatic motion ecosystems (Remotion et al.)

Deterministic frame functions (`spring`, `interpolate`), professionally designed template
and component kits the agent *parameterizes*, safe-zone utilities, pacing/hierarchy rules —
the industry shape of "agent as art director over a strong kit, not draftsman from scratch."
M2M's canonical renderer + deterministic evaluator is already this shape; the kit layer is
what's missing.

## Why Your Templates Look Good (and agent films don't)

Your starter templates pass 100/100 because they are **dealt, not improvised**: curated
background families/presets, typography archetypes, a fixed composition grammar (title band,
artwork field, recipe label), banned-slop copy patterns enforced by `check-motion-qa`.
Agent films improvise every layer from coordinates — the exact failure the field predicts.
The fix is to give the agent the same dealt machinery the templates enjoy.

## Proposed New Phase (insert after Phase 5)

### Phase 6 — Creative Intelligence & Design Quality (new)

(current Phases 6–10 renumber to 7–11; Phase 10's autonomy loop remains the consumer of
this phase's judges and rules.)

1. **Creative Brief artifact (per project)** — a DESIGN.md-equivalent the engine drafts
   first: subject kind/audience classification, visual thesis, tokens (palette/type/spacing),
   brand origin respected (unset ≠ authored, per F15), ban list + positive rules. Locked
   before beats are built; every later edit is checked against it.
2. **Dealers (deterministic, seeded)** — composition dealers per beat role × subject kind
   (layout shells with text-safe fields), palette dealers by subject/brand, background
   dealers (existing preset families + per-beat variation rules), and "moment" dealers
   (one crafted highlight per beat, fed by Phase 5 motion vocabulary). The model art-directs
   dealt cards; it does not roll dice on the global average.
3. **Illustration construction kits** — on the Phase 4 vector engine: named illustration
   style systems (flat-spot, halftone-line, isometric-mono, ink…), semantic icon/path
   recipes, compound-illustration builders (grouped multi-part artwork with label binding,
   extending the v0.07.86 guard), and a motion-scenes library format so admired looks can be
   rebuilt as original reusable scenes.
4. **Background & typography richness engine** — scene-aware background selection with
   guaranteed text-zone clarity, per-beat variation without identity loss, typographic
   pairing/scale systems enforced as tokens (roles, not raw sizes).
5. **Copy quality** — headline/voiceover writing rules (specificity, no banned slop phrases,
   subject vocabulary), copy-lint in the agent loop, one-idea-per-beat discipline.
6. **Design verification 2.0** — extend the Layout Guard/richness audit into a scored
   creative QA: composition variety across beats, palette/brand conformance, illustration
   presence & grouping, type hierarchy, background richness, copy-lint. Plus rendered-frame
   blind judging (canonical snapshots + rubric + anchor frames; builder ≠ judge) with
   bounded fix rounds before "completed" may be claimed. This is F20's fix.
7. **Reference grounding** — owner-supplied template/film look → extracted tokens/rules
   into the Creative Brief ("principles, not copies").

### Acceptance criteria (the weak-model test)

- A fixed diverse brief set (community clinic, hand-built ceramics, agricultural education,
  quiet memorial, financial explainer, music announcement — from the repo audit) built with
  **at least two providers including a deliberately weak/cheap model**.
- Pass bar: zero reading-area collisions; every beat carries grouped illustration in a named
  style; palette/type match the Creative Brief; no two unrelated briefs share the same
  layout shell, palette and background family; blind-judge average ≥ 8/10 with human
  recognition of the intended subject (a score never substitutes for recognition).
- Full Phase Gate Rule applies: tests + fixture (a "Creative Intelligence Lab" template)
  + full verification + one acceptance handoff.

### Deliberate exclusions

No arbitrary 3D mesh generation (owner's TRELLIS brief comes later); no weakening of the
Layout Guard or safe-zone guarantees; novelty serves meaning — shared brand stays shared
when the owner authored it.

## TRELLIS — Parked

microsoft/TRELLIS generates structured 3D latents → meshes/GLB from image or text. The
plausible future fit is the asset pipeline (image/text → editable GLB entering the existing
user-GLB path, in the renumbered Composition & Asset phase). Owner will provide their own
idea later; nothing in the proposed phase depends on it.

## Sources

- github.com/elayadesign/ai-design-skills (SKILL.md packs, token binding, self-check)
- github.com/Leonxlnx/taste-skill (house rules, kind classification, dealers, finish gate)
- github.com/MengTo/Skills (design-first workflow, blind judging, illustration styles,
  motion-scenes library, anti-slop gate skills)
- github.com/sickn33/agentic-awesome-skills (skill catalog/discovery architecture)
- github.com/microsoft/TRELLIS (parked, owner to brief)
- agent-design.com anti-slop stack; Remotion template/skill ecosystems (programmatic kits)
- Repo: CREATIVITY AUDIT (F09/F15/F20), CREATIVITY FIXES v0.07.82, v0.07.86 Layout Guard,
  starter-template QA gate (`scripts/check-motion-qa.mjs`)

---

# Appendix A — Link Register (every repo/link searched or consulted)

Owner instruction 2026-12-02: keep every researched link here for reuse. Add future
research links to this register, grouped by topic.

## A1. Owner-supplied repos

| Link | What it is | Use for M2M |
| --- | --- | --- |
| https://github.com/elayadesign/ai-design-skills | SKILL.md design packs (`figma-designer`, `landing-page-design`) | Token binding discipline, intake→structure→visual-system workflow, self-check checklists |
| https://github.com/Leonxlnx/taste-skill | Anti-slop frontend skill system v2.5.1 | House rules, subject-kind classification, palette/moment "dealers", browser finish gate |
| https://github.com/MengTo/Skills | DesignCode agent skills (217+), incl. film/video/illustration | Design-first workflow, blind judging, illustration style systems, motion-scenes library |
| https://github.com/sickn33/agentic-awesome-skills | 3,000+ skill catalog, AAS Core discovery | Skill catalog/selection/plan-preview architecture |
| https://github.com/microsoft/TRELLIS | Structured 3D latents → mesh/GLB/Gaussians | Parked — owner briefs later; see Appendix B |

Key files read inside those repos:
- `skills/figma-designer/SKILL.md`, `skills/landing-page-design/SKILL.md` (elayadesign)
- `skills/taste-skill/SKILL.md` (taste-skill — house rules, page-kind plans, gate hooks)
- `agent-skills/media/url-to-motion-design/SKILL.md` (film→motion-scenes library loop)
- `agent-skills/media/html-explainer-video/`, `agent-skills/ui/no-ai-design-slop/SKILL.md`,
  `agent-skills/ui/audit-ai-design-slop/`, `agent-skills/illustration/` (15 style systems)

## A2. Anti-slop / design-taste field research

| Link | Takeaway |
| --- | --- |
| https://agent-design.com/blog/stop-ai-ui-looking-templated | The 4-layer anti-slop stack: tokens → template → DESIGN.md rules → references |
| https://agent-design.com/blog/taste-skills-anti-slop-ui-agents | Taste-skill anatomy; evaluate skills by before/after on 2+ models; don't stack overlapping skills |
| https://saascity.io/blog/stunning-frontend-designs-vibe-coding-avoid-ai-slop-2026 | Slop pattern catalog (fonts, gradients, card grids); ban-lists + named aesthetic tones |
| https://ai.engineer/talks/7GMKdpLsxwU-missing-layer-design-taste-in-ai-agents | "Hallmark" skill: named slop gates + positive themes; naming a pattern makes it actionable |
| https://superdesign.dev/blog/claude-code-ui-design | Reference grounding ("a picture beats prose"); builder must not judge its own output |
| https://agentskills.io/specification | SKILL.md frontmatter standard (referenced by elayadesign CI validation) |

## A3. Programmatic motion graphics

| Link | Takeaway |
| --- | --- |
| https://lobehub.com/skills/neversight-learn-skills.dev-remotion-templates | Remotion agent templates: components, animation presets, safe-zone utilities |
| https://github.com/Ahmedhass6140/MotionCraft | Agent skill packaging a Remotion engine + templates as one-command video creation |
| https://novapixeldev.com/blog/create-professional-motion-graphics-without-video-editor | Code-to-video blueprint: deterministic frames, brand-perfect, editable parameters |
| https://reel-stack.com/learning/daily/2026-09-19 | Industry brief: programmatic Remotion templates + model cost routing for motion graphics |

## A4. Three.js / procedural 3D / AI world-building (researched 2026-12-02)

| Link | Takeaway |
| --- | --- |
| https://www.developersdigest.tech/blog/gpt-6-threejs-world-in-minutes | Frontier model + agent builds walkable single-file Three.js worlds; generated images as textures |
| https://github.com/arrshh12/worldof3js (Orbis) | LLM → structured scene JSON → Zod validation → Three.js code; closest analog to M2M's agent architecture |
| https://github.com/jmanhype/RealmForge | LLM procedural game content (scenes/NPCs/quests) with Three.js visualization |
| https://github.com/scottstts/Threejs-Awesome-Graphics-Agent-Skills | Skill pack teaching agents production three.js graphics: procedural geometry/materials/vegetation/architecture/planets, camera direction, reference reading |
| https://procedural-planets.com | Parameterized procedural planet studio exporting to three.js projects |
| https://github.com/kieranb662/ProceduralHuman | Fully rigged three.js humans — geometry, skin weights, textures, animation clips all generated in code, zero asset files |
| https://www.meshy.ai/tutorials/make-a-3d-browser-game-with-threejs | Practical hybrid pipeline: image→low-poly GLB props/characters, auto-rig, animation library, three.js game |
| https://afk.ai/game-dev | AI auto-rigging + animation libraries exporting GLB for three.js/Babylon/PlayCanvas |
| https://github.com/sparkjsdev/spark | Advanced 3D Gaussian Splatting renderer for three.js (TRELLIS splat outputs can render on the web) |
| https://github.com/chahna-neutron/ObjectView-AI- | TRELLIS image→GLB→three.js `GLTFLoader` reference implementation (FastAPI + three.js) |
| https://www.trellis-3d.net / https://trellis-2.org / https://www.3dai.art/en/trellis | TRELLIS/TRELLIS-2 hosted generators: GLB/OBJ/FBX/USDZ/PLY + Gaussian exports, PBR, MIT weights (12–24 GB VRAM local) |
| https://digitalgarden.si/blog/procedural-threejs-assets-vs-glb/ | **Measured** procedural-code vs GLB comparison (148 navigations) — bytes ≠ startup; factories cost CPU, clones ~free, instancing equalizes both |
| https://discourse.threejs.org/t/understanding-about-webgpurenderer/86635 | WebGPU/TSL maturity notes: big instancing/procedural wins, still maturing vs WebGL |

---

# Appendix B — Three.js Research (owner request, 2026-12-02)

## B1. First fact: M2M already runs Three.js

`three@0.187.0` is a dependency; `src/stage/three/` holds the volumetric stage, SDF mesh
builder, 3D text geometry, materials and instanced worlds. The v0.07.82 policy retired
*built-in stencil assemblies from new authoring*; the renderer, user-GLB path and legacy
playback remain. Any future 3D creativity work extends this foundation — it does not start
from zero, and it must respect the audit rule: **never execute arbitrary model-authored
JavaScript**; models emit validated declarative descriptions that our code compiles.

## B2. The owner's pipeline idea, assessed

> "Create 3D props on TRELLIS, then design the same thing in Three.js — higher fidelity,
> more lightweight, because it is all code and not files."

Partially right, with one honest correction:

- **Three.js is a renderer, not a modeler.** A TRELLIS prop "in Three.js" normally means
  loading its GLB (`GLTFLoader`, standard, proven — see ObjectView-AI). The *scene around
  it* — world, lighting, terrain, sky, particles, camera, animation — is code. That hybrid
  is exactly how the best current work is built (Meshy's three.js game tutorial; the GPT-6
  single-file worlds use generated images as textures on coded geometry).
- **Rebuilding the prop itself as code** (procedural reconstruction) is real but bounded:
  geometric/constructed props (lamps, furniture, architecture, planets, vehicles) rebuild
  beautifully from primitives, lofts, sweeps, SDFs and noise fields — parametric, editable,
  deterministic. Organic forms (faces, hands, creatures) do not rebuild well in code;
  mesh/splat wins there. Notably the owner's Titanium Lamp is a *constructed* object —
  squarely in the code-friendly class.
- **"Code is lighter" needs the measured caveat** (digitalgarden study): procedural
  factories trade download bytes for CPU construction time; a ready GLB can be
  ready-to-render sooner despite more bytes. With instancing, both paths converge
  (6 draw calls at 1k and 10k instances). Verdict: code assets are lighter to *store,
  version, edit and vary*; files can be faster to *first frame*. The winning architecture
  uses code for worlds/systems and instanced/optimized GLB for hero organic props.

## B3. What models can already do in Three.js (evidence)

- **Worlds**: single-file walkable multi-room worlds with generated texture assets
  (developersdigest); Orbis turns prose/PDF/images into scene JSON → validated three.js
  code with live edits ("add a ruined tower to the north").
- **Planets/terrain/nature**: mature procedural vocab — spherical terrain, craters, biomes,
  domain-warped fields, vegetation systems, architecture grammars (Awesome Graphics skills;
  procedural-planets studio).
- **Humans**: `ProceduralHuman` generates fully rigged humans — geometry, skin weights,
  textures and animation clips — in pure code with no asset files; AI auto-rig services
  (Meshy/afk.ai) rig generated character GLBs with shared animation libraries for games.
  Code-humans are stylized; photoreal humans remain mesh/capture territory.
- **Games**: complete browser games (logic, AI in workers, rigged characters, published as
  static pages) are shipping today from agent-driven pipelines.

## B4. What this means for M2M (proposal sketch — not authorized)

1. **3D "dealers", mirroring the 2D creativity proposal**: deterministic procedural scene
   kits (environment, planet/terrain, architecture, prop grammars) parameterized by the
   agent — the model art-directs, the engine constructs. This is Phase 5's SDF/three
   foundation + the proposed Creative Intelligence pattern, extended to 3D.
2. **Declarative scene descriptions, never raw JS**: agent emits a validated scene/prop
   description (the Orbis pattern: LLM → structured JSON → Zod → compiler), compiled by
   our three.js builders. Keeps export parity (Stage/snapshot/export share one evaluator)
   and the audit's safety boundary.
3. **TRELLIS as prop supplier (when the owner briefs it)**: TRELLIS GLB → our GLB intake
   as hero props; procedural code rebuilds for constructed prop families; Gaussian splat
   outputs render via Spark if volumetric fidelity is wanted.
4. Sequencing: this belongs **after** the proposed Creative Intelligence phase (tokens,
   dealers, judges apply to 3D identically) and inside the renumbered Composition & Asset
   phase — not as a shortcut around Phase 5.


## A5. Context / continuity research (2026-12-02, Phase 5.5)

Full register lives in `CONTEXT RESEARCH - Agent Continuity and Provider Handover.md`.
Key links: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents ·
https://www.anthropic.com/engineering/managed-agents ·
https://docs.langchain.com/oss/python/langgraph/memory ·
https://www.digitalapplied.com/blog/context-engineering-agent-reliability-playbook-2026
