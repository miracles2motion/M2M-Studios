# M2M Studio — Design Rules for AI Authors (quality gates)

> **Guide version: v0.08.33** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

A film that merely *validates* can still look poor. These are the rules that
separate a designed M2M film from a pile of layers. M2M enforces several of
them automatically (layout repair, motion floors, narration sanitising), but
a film authored to these rules arrives already good.

Spec (plain text for AI tools): https://m2m-studios.vercel.app/docs/m2m-project-json-spec.txt ·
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
  beat (two short ones max), written for the ear, under 320 chars.
- `audio.voiceAutoSyncEnabled: false` disables automatic beat-timing
  adjustment and makes authored beat durations hard playback/export caps.
  Decoded clips are clipped and browser speech is stopped at beat boundaries;
  an overlong line can be cut short. Fit each line to its beat or turn auto-sync
  on when complete narration matters more than exact runtime.

## 3. Camera variety (hard rule)

- Exactly **one** `camera.move` per beat. Vary across the film: never the
  same move 3 beats in a row; no single move on more than half the beats.
- Good rhythm for 8 beats: pushIn, panRight, pushIn, orbitLeft, tiltUp,
  panRight, pullOut, pull-out-into-CTA… Use `static` sparingly (a held beat
  before a reveal is a real choice; all-static is not).
- Match move to content: `macroCursorZoom`/`pushIn` for detail,
  `orbitLeft/Right` only when a supported 3D background, rig, bounded
  `Primitive3D`/`VoxelSwarm3D`, or human-uploaded GLB is present; use
  `whipPan…` via `transitionOut` for energy. Legacy catalog presets remain
  retired.

## 4. Entrances & motion

- Vary entrances; never stamp the same entrance on every layer. Suggested
  grammar: headlines `wordStagger`/`wordBlurRise`/`editorialMaskSlide`;
  metrics `popSpring`; cards `scaleSnapLock`/`focusPull`; pills
  `dropBounce` (sparingly — it is loud); type-led beats `typewriter` or
  `scrambleDecode`; a word to emphasise gets `highlightSweep`.
- Stagger with `inSec` in reading order (steps of 0.12–0.25s); `delaySec` is
  the legacy alias. Big builds
  (6+ layers) deserve two entrance families, not one repeated stamp.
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

## 7. Layout & safe zones

- Stage is 100×100 (%). Keep all reading content within x 8–92, y 8–92.
  Backgrounds/decoration may bleed (−30…130) — mark them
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

## 9. Sound

- Pick a `musicBed` that matches energy; `soundPack` `warmTactile` (paper/
  product), `cleanGlass` (tech), `editorialAnalog` (print/editorial).
- Leave layer `soundCue: "auto"` unless a moment deserves a named cue
  (`successChime` on the win, `counterTicks` under a counting metric).

## 10. Self-check before returning the JSON

1. Valid JSON, one object, no fences/comments inside the file.
2. Unique beat ids; unique layer ids per beat; every layer has `kind`.
3. Only enum values copied from the spec.
4. Cameras vary; no 3-in-a-row repeats; no move >50% of beats.
5. Entrances vary; `dropBounce`/`focusPull` are not the whole film.
6. Every hero number is a counting `metric` (or Odometer/Countdown widget).
7. Every pill/card/highlight: parts share `groupId`, label centred on
   background, label `z` above background.
8. Narration is spoken words only — or empty with voiceover disabled.
9. Reading content inside the safe zone; overlaps are only intended
   component stacks.
10. Beat durations sum to the requested runtime; narrated lines and generated
    clips fit their beats; verify effective playback/export duration even when
    `voiceAutoSyncEnabled` is false and overlong lines are clipped at beat boundaries.
