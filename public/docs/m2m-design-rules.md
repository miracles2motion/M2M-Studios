# M2M Studio — Design Rules for AI Authors (quality gates)

> **Guide version: v0.14.13** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

A film that merely *validates* can still look poor. These are the rules that
separate a designed M2M film from a pile of layers. M2M enforces several of
them automatically (layout repair, motion floors, narration sanitising), but
a film authored to these rules arrives already good.

Spec (plain text for AI tools): https://m2m-studios.vercel.app/docs/m2m-project-json-spec.txt ·
Art Director & Anti-Slop Guide: https://m2m-studios.vercel.app/docs/m2m-art-director.txt ·
Neutral Skeleton: https://m2m-studios.vercel.app/docs/m2m-schema-skeleton.txt ·
Sample: https://m2m-studios.vercel.app/docs/m2m-sample-project.txt

---

## 1. Story shape

- 6–16 beats for a 30–60s film; 4–8 layers per beat.
- Beat roles in arc order: `hook` → `premise` → `mechanism`/`rule` →
  `consequence` → `cta`. One idea per beat; one hero element per beat.
- Beat durations: 2.8–4.5s. With narration, duration ≈ spoken words ÷ 2.5
  (+0.4s breathing room). Total should match the human's requested runtime.

## 2. Narration integrity (hard rule)

- `voiceoverLine` contains **spoken words only** — the exact sentence a human
  would say aloud. Never production notes: no "Music only, no voiceover",
  no "On-screen text: …", no "[beat]", no camera directions.
- Music-only film → every `voiceoverLine` empty **and**
  `audio.voiceoverEnabled: false`. (M2M strips note-like lines and switches
  the voice off when nothing speakable remains; author it correctly instead.)
- Narrated film → `audio.voiceoverEnabled: true`, one natural sentence per
  beat (two short ones max), written for the ear, under 320 chars. “No sound
  effects” does not disable narration; “silent” disables music, SFX and voice.
  Honor explicit Skill sound choices unless the owner/Storyboard overrides them.
- `audio.voiceAutoSyncEnabled: false` disables automatic beat-timing
  adjustment and makes authored beat durations hard playback/export caps.
  Decoded clips are clipped and browser speech is stopped at beat boundaries;
  an overlong line can be cut short. Fit each line to its beat or turn auto-sync
  on when complete narration matters more than exact runtime.

## 3. Camera discipline (restrained & content-led)

- Exactly **one** `camera.move` per beat, motivated by the active Taste Skill's
  `dimensionProfile` and composition rhythm (see `m2m-art-director.txt`).
- Do **not** ping-pong camera moves just for synthetic variety. A held `static`
  frame or restrained `pushIn` lets kinetic typography and UI choreography
  breathe; vary **layout geometry** across beats rather than shaking the camera.
- Match move to content: `macroCursorZoom`/`pushIn` for UI or detail focus,
  `orbitLeft/Right` only when a `2d+3d` or `3d` film has a supported 3D
  background, rig, bounded `Primitive3D`/`VoxelSwarm3D`/`Extrude3D`/`Lathe3D`/
  `Tube3D`/`Sheet3D`/`Group3D`, or human-uploaded GLB; use `whipPanDirectional`
  via `transitionOut` only when the Skill calls for high-velocity cuts. Legacy
  catalog presets remain retired.

## 4. Entrances & Single Motion Signature

- **Lock one `motionSignature` per film** (`entrance`, `easing`, `transitionOut`,
  `staggerSec`) at the `MotionDoc` root (see `m2m-art-director.txt`). Apply that
  primary entrance and easing curve consistently across 80%+ of layers so the
  film feels directed by one studio, not assembled from a random entrance salad.
- Reserve a contrasting entrance only for a deliberate focal exception: e.g.
  `popSpring` on a counting hero metric, `typewriter`/`typewriterCursor` on a
  live terminal or search bar, or inline `==highlight==` for a contrast-safe
  brand-accent pill.
- Stagger with `inSec` in reading order using the Skill's `staggerSec` cadence
  (typically 0.06–0.16s); `delaySec` is the legacy alias.
- Give hero objects a gentle `loopMotion` (`floatIdle`, `pulseBreath`) only
  when the beat holds still; busy beats stay clean. Motion within a beat can
  also use `motionTarget` drift or explicit `motionKeyframes` (spec §5).

## 5. Numbers must move

- Hero numbers are `metric` layers with `countUp: true`, value written as
  displayed (`$100,000+`, `51M+`, `98%`) — M2M animates the real formatted
  count, commas/currency included.
- Deadlines use a `CountdownTimer` widget with
  `widgetData.values: [days, hours, minutes, seconds]`; rolling digits use
  `OdometerStat`. A plain text "100000" is a quality failure when the number
  is the point of the beat.
- Charts are widgets (`BarGrowth`, `SparklineTrend`) with real `items`/`values`.

## 6. Grouped components (hard rule)

Cards, pills, badges, highlights are **components**, built from parts that
share one `groupId`:

- Reuse is in two forms. A `componentDefinitions` entry can be stamped (a copy per beat, Phase 10) or placed as a live `componentInstances` entry (Blueprint R3). A live instance fills its definition's `slots` with `text` or `customColor` overrides, and it can nest other definitions up to 3 levels. Edit the definition, never an expanded child.
- Background part: `vector roundedRectangle` (subtle device corners use a
  small geometry-space radius; pills use `capsule` or a strongly rounded
  rectangle) or `shape highlightBlock` for marker bars; `layerRole: "component"`.
  `vectorCornerRadius` is viewBox geometry, not a percentage of rendered
  pixels; rounded-rectangle paths cap at 35 units and non-1 `heightScale` can
  stretch corners. Preview at the target aspect ratio.
- Label part: `text` at the **same centre** (`x`, `y`) as its background,
  `widthPct` slightly smaller, **higher `z`**, `align: "center"`.
- Name parts after their content ("Pill Code background", "Pill Code label")
  — M2M's repair pairs named content to named containers.
- A highlight bar sits centred **behind** its headline (same centre, lower
  `z`, width ≈ 80–100% of the headline width). A bar stranded away from any
  headline is a defect.
- Never split a component across distant positions; parts that belong
  together share a centre and a `groupId`.

### Rotating / stacked labels (carousel beats)

Never stack several pills at the same centre to show "one after another"
using only entrances — they will all remain visible and overlap. A layer is
active from `inSec` (or legacy `delaySec`) until exclusive `outSec` (default:
beat end); its exit animation runs immediately before that end. Choose a real
pattern:
- **Spread them**: distinct centres (row, column or grid, ≥14% apart), each
  component with its own `groupId`.
- **Give each one a lifetime**: for a slot [1.3s, 2.3s), set `inSec: 1.3` and
  `outSec: 2.3` on both the pill background and label; use the same values for
  each grouped component. An optional exit animation can fade/slide it before
  `outSec`.
- **Overlap with opacity keyframes**: set `inSec: 0` and give *both parts* of
  each pill identical `motionKeyframes` on channel `opacity` (`timeSec` is
  beat-local, values are absolute, ends hold): 0 before its slot, ramp to 1
  over ~0.25s, hold, ramp back to 0 exactly as the slot ends; the last pill
  holds 1. For [1.3s, 2.3s), keys are 0→0, 1.3→0, 1.55→1, 2.05→1, 2.3→0.

Same-centre parts of *one* component (its own background + label) are the
intended stack. Different components may share a centre with non-overlapping
lifetimes or deliberate opacity keyframes; overlapping lifetimes are a layout
defect that geometry repair cannot unstack.

### Decoration behind heroes

A glow ring/disc behind a metric is welcome composition (`layerRole:
"decoration"`, low `z`, translucent fill). Size it to the hero it backs and
keep it from crossing *other* text (kickers, captions) — artwork crossing
reading text is flagged as a layout error even when the hero stack itself
is deliberate.

## 7. Layout & stage bounds

- Stage is 100×100 (%). Keep reading content on stage (roughly x 5–95, y 5–95); artwork may bleed full-frame by design. There is no safe-zone fit/clamp - nothing auto-shrinks your layers.
- Prefer `autoLayout` for a card, list or row of text. Put the children in the container with `layoutParentId`, and let the container set `mode` (row, column, stack or grid), `gapPct` and `paddingPct`. Do not hand-place those children, because the container sets their positions and widths. Overflow shrinks the children, so keep the text short enough to fit.
- Put `==word==` on a single word or short phrase to get an accent pill. Use one or two per beat; the pill colour is chosen for contrast.
  Backgrounds/decoration may bleed (ordinary −30…130; marked roles or a camera2dPath world: −500…600, width up to 500; 130 is valid) — mark them
  `layerRole: "background"|"decoration"`.
- No unintended overlaps: separate text blocks by at least ~6% vertically
  unless one is the other's component background. Z-order deliberate:
  backgrounds < components < hero content.
- Text width: hero `widthPct` 72–86 centred; body 60–78. If text is long,
  shrink `fontSizeMu` before widening past 90. Never use runs of spaces to
  position left/right columns; use separate text layers with explicit
  `align: "left"` / `"right"` and place them against the component bounds.
- `heightScale` is a kind-specific multiplier on native geometry, not a
  universal `heightPx = widthPx × heightScale` rule. For vectors, export
  height is approximately width × (`viewBox` height / width) × `heightScale`
  before transforms. Keep it in the schema range 0.1–3 and check the final
  aspect ratio; wide layer widths can make even a modest height multiplier
  occupy a large pixel area.
- **2D rig sizing:** generated detail parts can be as small as the 0.5%
  `widthPct` floor, rather than being inflated to 8%. Rig offsets now use
  square-pixel units across supported aspect ratios. Preview the stamped result
  at its target ratio and review sub-pixel details at the actual export size.
- Contrast: dark ink on light grounds, light ink on dark. On dark `stageMood`
  grounds prefer `colorTone: "custom"` light colours only if brand tones
  would vanish.

## 8. Colour & brand

- Set `brandKit` from the human's brand (or invent a tight palette: one
  accent, one secondary, near-black ink, warm paper). Reuse 2–3 colours
  film-wide; accents highlight (bars, pills, metrics), ink carries text.
- Explicit text `customColor` is preserved literally in live stage and Canvas
  export. The engine does not sample the local card/phone behind the text, so
  choose a custom hex that has adequate contrast against its actual surface.
- Gradients: `vectorFill.kind: "linearGradient"` with `stops`; keep them
  inside artwork, not behind paragraphs.

## 8b. 3D scenes, lighting and camera

- `2d` forbids foreground 3D; either document or active Skill `2d` vetoes it. `2d+3d` unlocks subject-led 3D, and a fully 2D/hybrid film is valid (0% foreground 3D). `3d` expects topic-matched heroes across most beats. 3D Mode `auto` is subject-led, `2d-only` forbids foreground 3D, and `3d-featured` prefers relevant objects without inventing props. Do not stamp generic Skill sample geometry onto conceptual/software/business beats.
- `renderPlane` explicitly places a model `above2d` or `behind2d`. Without it, `z` above the beat/document `foregroundSplitZ` is `above2d`; at or below is `behind2d`. Keep foreground models clear of reading text and substantial vector cards; do not force a scene to use 3D or a foreground plane merely to meet a quota.
- Pick one `lightingRig` per film and keep it. `softboxCyclorama` is the default. Use `neonEdge` for a dark stage with an accent rim, and `flatCatalog` for even product lighting with no rim. Stage and export read the same `LIGHTING_RIG_PARAMS` table, so a rig looks the same in both.
- Use `camera.splinePoints` (2–8 points) to move the camera through one beat, or `camera3dPath` for one continuous move across the whole film. `camera3dPath` overrides the beat splines and the orbit. Keep the camera looking at the stage origin, which is where the scene is built.
- `background.postFx` adds a vignette, grain and bloom over the finished frame. Keep the vignette and grain low (0.05–0.2) so text stays readable, and keep bloom low (0.1–0.4) so highlights do not wash out text. `postFx.ssao` (screen-space ambient occlusion) darkens creases on the 3D foreground only; keep it at 0.2–0.5. Stage and export draw the same passes in the same order, so one setting looks the same in both. Still verify the rendered frame, because glow and occlusion depend on the device.
- `background.splatBackground` adds a seeded Gaussian-splat cloud behind the foreground. Use it for atmosphere only: keep `opacity` at 0.6 or below, so it never competes with text.
- `particleTier: massive` allows up to 100,000 instanced swarm particles. Use it only for backgrounds or hero shots, not for swarms that carry text. Massive swarms skip shadows, and `physicsSettle` cannot use them.
- `swarmFormation` also accepts `spiral` and `lissajous`. Both are deterministic by time and particle index.
- `splinePath3dPoints` makes a 3D object travel along a smooth curve. Keep the points inside −3…3 and the path short, so the object stays on stage.
- `materialGraph` pulses emissive or roughness on the musical grid. Tie it to `rate: beat` or `bar`, and keep `peak` at 1 or below for text-bearing surfaces.
- Parametric geometry (`Extrude3D`, `Lathe3D`, `Tube3D`) and `CSG3D` are for simple, bounded forms. Do not expect fine detail: the geometry budget is 60,000 vertices. A `CSG3D` whose subtraction removes everything is rejected, not replaced.
- `swarmFormation: physicsSettle` settles particles under a physics pre-bake. It is deterministic and cached, but it is a bounded approximation, not a converged simulation. Use `wave` when the formation only needs to read as motion.
- Do not claim a 3D effect is verified from its JSON alone. Check the rendered frame.

### Authoring mistakes from the render post-mortem (do not repeat)

See the single canonical list in the Project JSON spec, section 5c (slash line-breaks, no space-padded columns, anchor accessories to their parent, time celebrations to the cue, `heightScale` semantics, `particleBurst` hold duration, `voiceAutoSyncEnabled: false` clipping). It is not duplicated here so the two copies cannot drift.

## 9. Sound

- Pick a `musicBed` that matches energy; `soundPack` `warmTactile` (paper/
  product), `cleanGlass` (tech), `editorialAnalog` (print/editorial).
- Leave layer `soundCue: "auto"` unless a moment deserves a named cue
  (`successChime` on the win, `counterTicks` under a counting metric).

## 9b. Semantic layout, orientation & review laws (v0.13)

- **Author intent, not pixels:** when the project carries `beat.sceneTree`, edit the tree (`Column`/`Row`/`Grid`/`Text` with `typeScale`/`maxLines`, `HeroCanvas` with `0..1000` artLayers) and let the Semantic Layout Compiler emit native `x/y/widthPct/heightScale`. Never hand-guess `fontSizeMu` per aspect — the optical fitter measures and shrinks to fit (floor `1.4mu`) instead of breaking words.
- **Orientation composition laws:** `16:9` prefers a 2-column split (text | hero) via `flow: "autoSplitToStack"`; `9:16` stacks Header → Hero/Body → Footer; `Grid.columns` clamps to ≤2 on `9:16`. Reflip with 1-Click Reflow (`reflowFilmOrientation`) — ids and structure survive both directions.
- **Camera-Safe Framing:** keep reading text inside `3–97% × 4–96%` after zoom/moves. The lock clamps `camera.zoom` (floored, never rounded up) before any residual clip can slice a headline.
- **Plan-UI copy ban:** `APPROVE TO BUILD`, `END OF PLAN`, `Reject to revise`, `Approve this plan` are workflow chrome — they must never appear in titles, on-screen text or `voiceoverLine`. The sanitizer blocks them deterministically.
- **Review = one vision pass:** render the Settled contact sheet (≤1400px), run the Vision Storyboard Critic once (≤3 findings), repair via `replaceBeatAtomic` (single-Undo, auto-rollback on regression). Never loop a blind text-only Judge per beat.
- **Lossless edits only:** sanitize clamps and converts with notices — it never silently deletes a layer; unknown `componentRef`s return explicit valid-ID errors.
- **Quota-Saver batching (default ON):** build **2–3** SceneTree beats per request via `composeBeatsFromSceneTrees` (`BUILD_BATCH_SIZE` 3; **5** only with the explicit turbo opt-in — v0.14.07 moved the default down from 5). Trust the Token/Request Budget HUD (honest per-call request/token/cached counts) and stop at a daily-429 halt — never fire Beat N+1 into a dead quota.
- **Look-Dev before the batch (optional +1 call):** when the "Look-Dev Beat 1 First" toggle is on, review the 2–3 compiled Beat-1 studies and pick one direction before Beats 2–N build — the chosen study's grammar locks into the batch.

## 10. Self-check before returning the JSON

1. Valid JSON, one object, no fences/comments inside the file.
2. Unique beat ids; unique layer ids per beat; every layer has `kind`.
3. Only enum values copied from the spec.
4. Camera moves are restrained and match `dimensionProfile` (no 3D orbit on 2D films).
5. Single `motionSignature` is locked and honored across 80%+ of layers (no entrance salad).
6. Every hero number is a counting `metric` (or Odometer/Countdown widget).
7. Every pill/card/highlight: parts share `groupId`, label centred on
   background, label `z` above background.
8. Narration is spoken words only — or empty with voiceover disabled.
9. Reading content on stage; overlaps are only intended
   component stacks.
10. Beat durations sum to the requested runtime; narrated lines and generated
    clips fit their beats; verify effective playback/export duration even when
    `voiceAutoSyncEnabled` is false and overlong lines are clipped at beat boundaries.
