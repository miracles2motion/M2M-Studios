# M2M Studio — Project JSON Specification (for AI assistants)

> **Guide version: v0.08.33** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

You are authoring a motion film as **one JSON file**. M2M Studio imports a
raw **MotionDoc** object directly (Projects → Import JSON). This is the
complete authoring contract. Do not invent fields or enum values: anything
not listed here will fail validation or be ignored. Legacy foreground catalog
assemblies, 3D-widget lookalikes, and `typography.enableText3DHero: true` are
rejected. The approved bounded foreground scope includes typed `Primitive3D`
shapes, validated six-face decals, and deterministic `VoxelSwarm3D`; see §3.2.
`CustomGlb` still requires a human-uploaded model. Arbitrary AI-authored mesh
payloads and generic 3D duplicators are not supported.

Companion files:
- Design rules (plain text for AI tools): https://m2m-studios.vercel.app/docs/m2m-design-rules.txt
- Sample project (imitate its shape): https://m2m-studios.vercel.app/docs/m2m-sample-project.txt

---

## 0. Golden rules

1. Output **one JSON object**. No markdown fences inside the file, no comments.
2. Most fields are optional and have safe defaults. Set only what matters.
3. Every beat `id` is unique in the film. Every layer `id` is unique **within
   its beat**. Use readable ids: `beat-1`, `b1-hero`, `b3-pill-code-bg`.
4. Coordinates are **stage percentages**: `x` 0–100 left→right, `y` 0–100
   top→bottom; `(50, 50)` is dead centre. `widthPct` is % of stage width.
   Layers may range `x/y` −30…130 (Bleed) but keep reading content inside the
   safe zone (roughly 8–92% both axes; see design rules).
5. `z` is stage depth/order: higher = closer to camera / in front. Background
   pieces get low `z`, labels above their backgrounds get higher `z`.
6. Enums are exact and case-sensitive. Copy them verbatim from this spec.
7. Numeric ranges in this spec are **hard** (e.g. `widthPct` 0.5–96, beat
   `durationSec` 1–30, `x/y` −30…130). Small dots/nodes and generated 2D
   `rig_part` details may use the 0.5% width floor; full-bleed art is 96 wide
   and offset via `x/y`. The importer clamps supported near-miss widths,
   durations and timings into range, but enums, structure and unknown fields
   are not healed. Stay inside every documented range.

---

## 1. Document (top level)

| Field | Type | Notes |
|---|---|---|
| `title` | string (1–90) | Film title. |
| `templateId` | string | Use `"blank"`. |
| `renderMode` | enum | `2dMinimal` · `2.5dSpatial` (default) · `3dTactileClay` · `hybridCinema` |
| `format` | object | See §1.1 |
| `background` | object | Film-wide stage ground. See §1.2 |
| `typography` | object | See §1.3 |
| `audio` | object | Music, SFX, voiceover. See §1.4 |
| `brandKit` | object | Colours/logo. See §1.5 |
| `watermark` | object | `{ enabled, tier: "free"|"pro", position: "bottomRight"|"bottomLeft"|"topRight", opacity }` |
| `beats` | array (≥1) | The scenes, in playback order. See §2 |
| `rigDefinitions` | array | Advanced: rigged characters. See §6 |
| `componentDefinitions` | array | Advanced: reusable groups. Prefer per-beat `groupId` instead. |
| `constraints` | object | Optional `{ durationSec, toleranceSec }` total runtime target. |

### 1.1 `format`
`aspectRatio`: `9:16` · `4:5` · `1:1` · `5:4` · `4:3` · `16:9` ·
`resolutionTier`: `240p` · `480p` · `720p` · `1080p` · `1440p` · `2160p` (short-axis; long axis rounded to even pixels) ·
`fps`: `24` · `30` · `60` · `posterizeFps`: `0` · `8` · `12` · `seamlessLoop`: boolean

### 1.2 `background`
- `family`: `grid` · `materialStock` · `shader` · `threeWorld` · `morphIllustration` · `photo`
- `preset` (must suit the family):
  - grid: `swissHairlineGrid` `crosshairLedger` `dotMatrixMargin` `isometricBlueprint` `perspectiveHorizonGrid` `gridPulseBeams` `concentricArcs`
  - materialStock: `warmPaperClassic` `corrugatedCardboard` `cottonRagWatercolor` `japaneseWashiBacklit` `risographPrint` `wovenBookcloth` `obsidianAnodized` `brushedTitanium`
  - shader: `silkFolds` `auroraCurtains` `topographicSeismic` `flutedGlassRefraction` `volumetricGodRays` `waterCaustics` `bayerOrderedDither` `halftoneScreen` `lineEngraving`
  - threeWorld: `dotTerrainWave` `dottedGlobe3D` `architecturalSunlitBlinds` `painterlyRidgelines` `kineticMonoliths3D` `orbitalRings3D` `voxelSteps`
  - morphIllustration/photo: `morphStoryHorizon` `customPhoto` `aiGeneratedPhoto`
- `stageMood`: `warmPaper` `alabasterGrid` `obsidianInk` `editorialIvory` `mineralSlate` `brandWash` `studioCyclorama` `midnightNavy` `emeraldNocturne` `espressoVelvet` `cyberViolet` `crimsonNoir`
- `lightingRig`: `softboxCyclorama` · `macroKeyLight`
- Extras: `textZoneClearMask` bool (keep the reading zone clear of ground detail), `counterLightTone`: `sand` `sky` `sage` `brand` `none`, `floorReflection` bool, `flatSilhouetteMode` bool + `silhouetteFlashAtPct` 0–1 (a silhouette flash moment).

### 1.3 `typography`
- `archetype`: `precisionGrotesk` (sharp grotesque, default for tech) · `geometricModern` · `editorialAuthority` · `swissKinetic` · `humanistCreator` · `systemsMono`
- `entranceMode`: `wordBlurRise` · `editorialMaskSlide` · `scaleSnapLock` · `focusPull`

The legacy beveled 3D text hero toggle is retired; imports containing it set to
`true` are rejected.

### 1.4 `audio`
- `sfxEnabled` bool, `soundPack`: `warmTactile` · `cleanGlass` · `editorialAnalog` · `silent`
- `musicEnabled` bool, `musicBed`: `none` · `warmPulse` · `minimalPluck` · `editorialDrone` · `lofiChord` · `pianoChord` · `analogGroove` · `acousticMarimba` · `electricChill`, `musicVolume` 0–1, `bpm`: `97`·`110`·`120`·`128`
- `voiceoverEnabled` bool — set `true` only if beats carry speakable narration.
- `ttsVoice`: `onyx` `nova` `alloy` `sage` `echo` `coral` `ash` `fable` `shimmer` `aria` `brian` `emma` `ryan` `sonia` `william` `ezinne`
- `ttsEngine`: `auto` · `studioNeural` · `browserSystem` · `byokCloud`
- `voiceStyle`: `natural` · `cinematic` · `energetic` · `calm` · `documentary`
- `voiceRate` 0.65–1.45, `voicePitch` −6…6, `voiceBreathPause` 0.4–1.8 (pause between narrated beats), `voiceAutoSyncEnabled` bool (when true, beat timing may be adjusted to fit narration; false preserves the authored beat durations as hard playback/export caps).
- With auto-sync off, decoded voice clips are clipped at their beat boundary and browser speech is stopped at the boundary; an overlong line may be cut short. Fit each line to its authored beat or enable auto-sync when a complete line matters more than exact runtime.
- Music direction: `musicVolume` 0–1, `musicFadeInSec`/`musicFadeOutSec` 0–8, `musicFadeCurve`: `sCurve` `linear` `cinematicSwell`, `beatTransitionStyle`: `none` `subtleDip` `riserSwell`, `transitionSfxEnabled`/`autoLayerSfxEnabled`/`elementSfxEnabled` bools, `sfxVolume` 0–1, `metronomeEnabled` bool.
- Intent & human-finished fields: `musicSearchQuery` / `sfxSearchQuery` (≤120 chars — describe the track you want; the human picks it in Audio Studio), `openverseMusicUrl` + `openverseMusicTitle` (**only** when the human hands you the exact CC0 URL — never invent one), `customTransitionSfxUrl`/`customTransitionSfxTitle` (same rule). `customMusicDataUrl` is upload-only — never emit it.

### 1.5 `brandKit`
`{ id: "custom", name, accent, secondary, inkDark, inkLight, paperWarm, stageDark, warningAmber }` — all colours are CSS hex like `#84CC16`. Text `colorTone` selects `primary` (theme ink), `accent`, `secondary` (muted ink), or `custom` (the layer's `customColor`). Explicit `colorTone: "custom"` preserves its authored `customColor` literally in live stage and Canvas export; the engine does not sample the local card/phone surface. Choose a custom hex with sufficient contrast against the actual local surface.

---

## 2. Beat (one scene)

| Field | Type | Notes |
|---|---|---|
| `id` | string, required | Unique. |
| `role` | enum | `hook` · `premise` · `mechanism` · `rule` · `consequence` · `cta` |
| `displayName` | string | Editor-only label. Never rendered. |
| `durationSec` | number 1–30 | Default 3.2. Narrated beats: ≈ words ÷ 2.5. |
| `layers` | array | See §3. Reading order = composition order. |
| `layout` | enum | `autoReflow` · `solo` · `stack` · `split` · `warning` · `cta` (hint only; layers rule) |
| `isHero` | boolean | Mark the hook/CTA hero beats. |
| `transitionOut` | enum | §2.1 |
| `voiceoverLine` | string ≤320 | **Spoken words only** (see design rules). Empty if music-only. |
| `visualDurationSec` | number 0.8–30 | Optional: hold visuals this long even if narration is shorter. |
| `voiceoverDeliveryNote` | string ≤120 | Optional delivery hint; not spoken. |
| `beatVoice` | ttsVoice enum | Optional per-beat voice override. |
| `calloutPill` | string ≤90 | Legacy single pill label; prefer real grouped pill layers. |
| `camera` | object | See §2.2 |
| `staggerMode` | enum | `manual` (honour `inSec`, or legacy `delaySec`) · `simultaneous` · `staggerCascade` · `sequentialHold` |
| `staggerStepSec` | number | Step for cascade modes. |
| `childEntrance` / `childExit` | enums | Beat-wide default entrance/exit for layers. |
| `backgroundOverride` | object | `{ enabled, stageMood, family, preset }` per-beat ground change. |
| `locked` | boolean | Leave false. |

### 2.1 `transitionOut` enum
`blurCrossfade` `floodShapeMorph` `magicMoveMorph` `zPortalFlyThrough`
`whipPanDirectional` `edgeOnOrbitSwap` `hingedDepthSwing`
`verticalEditorialPush` `softScaleThrough` `splitColumnShutter`
`baselineMaskWipe` `focusRackDissolve` `worldCameraContinuous`

### 2.2 `camera`
`{ preset, move, moveAmount, moveEasing, zoom, pitchX, yawY, rollZ, dof, focalLengthMm, aperture, shutterBlur, focusDistance }`
- `preset`: `frontClean` `gentleDrift` `isometricLeft` `isometricRight` `heroTiltReveal` `dutchEditorial` `macroCursorZoom` `topDownTabletop` `orbitSweep`
- **`move` (one per beat)**: `static` `pushIn` `pullOut` `panLeft` `panRight` `tiltUp` `tiltDown` `orbitLeft` `orbitRight` `handheld` `dollyZoom`
- `moveAmount` 0–1 (0.35–0.6 reads well).
- Lens/focus: `zoom` 0.6–2.5, `pitchX` −85…85, `yawY` −360…360, `rollZ` −45…45, `focalLengthMm` 16–200 (35 default), `aperture` 1.2–16, `dof` 0–1 (depth-of-field strength), `focusDistance` 0–1, `shutterBlur` bool, `moveEasing` (layer easing enum).
- **Rack focus**: set `focusAnchorA` and `focusAnchorB` to two layer ids in the same beat plus `focusRackSec` (seconds) — focus travels from layer A's depth to layer B's across that window. Powerful on foreground/background pairs; use at most once per beat.

---

## 3. Layer (one stage element)

Common fields (defaults in brackets):

| Field | Type | Notes |
|---|---|---|
| `id` | string, required | Unique within beat. |
| `kind` | enum, required | `text` `metric` `widget` `shape` `vector` `logo` `model3d` `rig_anchor` `rig_joint` `rig_part` |
| `name` | string ≤60 | Human label, e.g. `"Pill Code background"`. Used by repair tools — name component parts after their content. |
| `layerRole` | enum | `content` (reads) · `background` · `decoration` · `component` (part of a grouped card/pill) |
| `x`, `y` | −30…130 [50] | Centre position, stage %. |
| `z` | −240…240 [0] | Depth/front order. Labels > their backgrounds. |
| `widthPct` | 0.5–96 [82] | Width, % of stage width. Small details and generated `rig_part` layers may reach 0.5. |
| `heightScale` | 0.1–3 [1] | Multiplies the layer kind's native height/geometry; not a universal `heightPx = widthPx × heightScale` formula. See §3.2. |
| `scale` | 0.25–3.5 [1], `rotationDeg` −180…180, `opacity` 0–1 | |
| `entrance` | enum §3.1 [wordBlurRise] | How it arrives. |
| `easing` | enum | `auto` `linear` `easeIn` `easeOut` `easeInOut` `springGentle` `springBouncy` `overshootSnap` `elasticBounce` |
| `entranceDurationSec` | 0.1–3.5 [0.55] | Entrance duration. |
| `inSec` | 0–30 [0] | Optional beat-local start time; `inSec` wins over the legacy `delaySec` alias. |
| `outSec` | 0–30, exclusive | Optional beat-local end time; must be later than the start and no later than `durationSec`. Exit animation runs immediately before it. |
| `delaySec` | 0–8 [0], legacy | Backwards-compatible start-time alias for `inSec`; keep for older documents. |
| `exitAnimation` | enum | `none` `fadeOut` `slideUpOut` `slideDownOut` `scaleShrinkOut` `blurDissolveOut` `zoomPopOut` |
| `loopMotion` | enum | `none` `floatIdle` `pulseBreath` `pendulumSway` `marqueeLeft` `marqueeRight`; `loopSpeed` 0.1–4 |
| `groupId` | string ≤64 | Groups layers into one component (card, pill). See design rules. |
| `cardChrome` | enum | `glass` · `solid` · `minimal` (widget/card surface) |
| `soundCue` | enum | `auto` `none` `tactileTap` `glassSelect` `mechanicalClick` `counterTicks` `softWhoosh` `riserUp` `dropDown` `successChime` `warningPulse` `notifyBell`; `soundVolume`, `soundPitch` |
| `morphId` | string ≤40 | Same `morphId` on layers in adjacent beats = magic-move morph. |
| `motionTarget` | object | `{ dxPct, dyPct, dScale, dRotDeg }` drift across the beat. |
| `motionKeyframes` | array | §5 advanced keyframes. |
| `motionModifiers` | array | §5 oscillators. |
| `particleBurst` | object | `{ kind: "confetti"|"sparkle", count, startSec, durationSec, spreadPct, seed }` |
| `locked` | boolean | Leave false. |

### 3.1 `entrance` enum
`wordBlurRise` `editorialMaskSlide` `scaleSnapLock` `focusPull` `typewriter`
`wordStagger` `letterWave` `scrambleDecode` `highlightSweep` `slideLeft`
`slideRight` `slideUp` `slideDown` `dropBounce` `popSpring` `elasticPop`
`marqueeScroll` `none`

### 3.2 Kind-specific fields

**`text`** — `text` (≤360), `textRole`: `hero` `title` `subtitle` `caption` `monoLabel`;
`align`: `left` `center` `right`; `fontSizeMu` 1.4–18 (hero ≈ 7–9, title ≈ 5.5–7,
subtitle ≈ 3–3.8, caption ≈ 2.6–3.2, monoLabel ≈ 2–2.8); `fontWeight` 300–900;
`colorTone`: `primary` `secondary` `accent` `custom` (+ `customColor` hex).
For explicit `custom` text, the authored hex is preserved literally. The
engine does not sample the local card/phone fill, so the author is responsible
for choosing a color that contrasts with the actual surface.
**Inline markup inside `text`** (rendered, use it for emphasis): wrap a word or
phrase in `*asterisks*` for the brand-accent treatment, `~tildes~` for
underline, and use `/` as an explicit line break, e.g.
`"Built for *builders* / shipped in a weekend"`. Markup markers are not
spoken if the line is ever narrated — prefer separate narration text anyway.

**`metric`** — a number that counts up: `metricValue` (≤32) **as displayed**,
e.g. `"$100,000+"`, `"51M+"`, `"98%"`, `"3.2×"`; `metricLabel` (≤80);
`countUp` bool [true]. Use `metric`, not plain text, for hero numbers.

**`widget`** — `widgetKind` (below), `widgetTitle`, `widgetData`:
`{ primaryText, secondaryText, items: string[≤12], values: number[≤16] }`.
Kinds: `TimelineKeyframes` `DualRailEasing` `StaggerBars` `JitterGrid`
`OdometerStat` (rolling digit stat) `CountdownTimer` (**`values: [days, hours, minutes, seconds]`**, ticks down live) `BeforeAfterWipe` `ProcessFlow` `LockSecurity`
`ChatSequence` (`items` = messages) `FocusSpotlight` `ToggleChoice`
`BarGrowth` (`items` labels + `values` 0–100) `SparklineTrend` (`values`)
`CodeDiffWindow` `BentoRevealGrid` `LayeredStackFan` `DeviceFrameCard`
`none`. Legacy 3D widget presets are retired and rejected by import; do not author them.
Beat-level legacy `cardWidget` exists; prefer a real `widget` layer.

**`shape`** — `shapeKind`: `pillLine` `circleOrb` `frameBox` `arrowRight`
`crosshair` `highlightBlock` (marker bar behind a headline); `fillMode`: `solid` `outline` `glass`.

**`vector`** — editable SVG artwork. `vectorPrimitive`:
`path` `line` `rectangle` `roundedRectangle` `circle` `ellipse` `triangle`
`polygon` `star` `arc` `ring` `spiral` `wave` `blob` `heart` `speechBubble`
`pie` `capsule` `diamond` `trapezoid` `parallelogram` `chevron` `cross`
`cloud` `superellipse` `arrow`.
Paint: `vectorFill` / `vectorStroke` = `{ kind: "none"|"solid"|"linearGradient"|"radialGradient", color, secondaryColor, angleDeg, opacity, stops: [{offset, color, opacity}] }` — colours are CSS colours (hex), never URLs.
Geometry: `vectorViewBox` `"0 0 100 100"`, `vectorPathData` (for `path`, valid SVG path ≤24000 chars), `vectorCornerRadius` (schema accepts 0–50; rounded-rectangle path uses viewBox units and caps at 35, while `capsule` uses its fixed 35-unit radius), `vectorPoints` (star/polygon), `vectorInnerRadius`, `vectorArcStart/End`, `vectorTurns`, `vectorWaves`, `vectorAmplitude`, `vectorStrokeWidth`, `vectorDashArray`, `vectorTrimStart/End` + `vectorTrimAnimated` (draw-on), `vectorRepeaterCopies` (+ rotation/scale/opacity-end), `vectorRoughness`, `vectorSeed`.

Vector sizing and corner radius:
- For Canvas export, the vector's untransformed width comes from `widthPct` of stage width. Its height is approximately `widthPx × (viewBoxHeight / viewBoxWidth) × heightScale`, before layer scale/rotation. Other layer kinds use their own sizing rules; `heightScale` is not a universal width-to-height formula. Keep it within the schema range 0.1–3 and check the actual aspect ratio and export.
- `vectorCornerRadius` is geometry/viewBox space, **not** a percentage of the rendered pixel box or its shorter side. A non-1 `heightScale` can stretch rounded corners vertically. Use a modest value for device frames; values near 30–35 make a strongly rounded rectangle, and values above 35 do not enlarge the rounded-rectangle path. For pills, use `capsule` or a rounded rectangle at its effective maximum, then preview it with the final `heightScale`.

Pills/badges: use `roundedRectangle` or `capsule` + a centred text layer, same `groupId`; do not treat `vectorCornerRadius: 50` as a radius equal to 50% of the rendered box.
Advanced vector fields: `vectorFillRule`: `evenodd` `nonzero` (holes in paths);
`vectorViewBox` `"minX minY w h"` — `vectorPathData` coordinates live in this
space; `vectorNodeTypes`: `{ "0": "corner"|"smooth"|"symmetric" }` per path
node index; `vectorMaskMode`: `none` `clip` `alpha` `luminance` `inverted`
with `vectorClipPathData` + `vectorMaskPaint`/`vectorMaskOpacity` (mask one
layer's artwork with another path); `vectorSymbolId` +
`vectorSymbolSourceId` (stamp a shared symbol; `vectorSourceIds` lists merged
source layers for boolean-built artwork); `vectorSemanticParts` (names of
the artwork's meaningful parts — helps the app steer your art later);
`vectorRoughness` 0–1 + `vectorSeed` (hand-drawn wobble). Path data must be
valid SVG path within 24,000 chars using absolute commands for reliability.

**`logo`** — `logoDataUrl` (data URL only — **never invent one**; if the human
has not supplied a logo file, author the layer with `logoCaption` as a named
slot, e.g. name `"LOGO SLOT — replace me"`, `logoCaption: "Drop logo in + Add"`,
and tell the human which beat holds the slot), `logoAspectRatio` 0.05–20,
`logoCaption` (≤80).

**`model3d`** supports three bounded assembly modes:

- `assembly3d: "Primitive3D"`: `primitiveShape` = `roundedCube` `sphere`
  `cylinder` `coin` `torus` `capsule` `plane` `phone`; `primitiveColor` and
  `emissiveColor` are `#RRGGBB`; `material3d` = `pixarSoftClay`
  `glossyVinylToy` `brushedMetal` `frostedGlass` `mattePaperCraft`;
  `bevelRadius` 0–0.6, `emissiveIntensity` 0–2, `transmission` 0–1.
- `faceDecals` is an object with at most six keys from `front` `back` `left`
  `right` `top` `bottom`. Each decal has `kind`: `text` `icon` or `path`;
  text is non-empty and ≤40 characters, icon slugs are limited to
  `lucide:send` `lucide:check` `lucide:trending-up` `lucide:sparkles`
  `lucide:arrow-right` `brand:solana` `brand:ethereum` `brand:usdc`, and path
  data must be a valid SVG path ≤24,000 characters. `color` and optional
  `backgroundColor` use six-digit hex; `scale` is 0.1–0.9.
- `assembly3d: "VoxelSwarm3D"`: `particleCount` 1–300,
  `particleShape3d`: `cube` `sphere` `coin`, `particlePalette`: 1–8 hex colors,
  `swarmFormation`: `wave` `vortex` `grid` `sphere` `explode`
  `coalesceToTarget`, `swarmTargetShape` uses the `primitiveShape` enum, and
  `formationProgress` is 0–1. `formationProgress` may be keyframed.
- `assembly3d: "CustomGlb"` requires a real self-contained model uploaded by
  the human. Never invent GLB data. The editor can position, orient and animate
  an uploaded model with normal layer transforms, `rot3dX`/`rot3dY`, `spinSpeed`
  and `castShadow3d`. Arbitrary AI-authored mesh payloads and generic 3D
  duplicators are not supported. The `threeWorld` background family and rig
  anchors are separate supported 3D systems.

Example primitive with a registered text decal:
```json
{ "id": "b1-coin", "kind": "model3d", "assembly3d": "Primitive3D",
  "primitiveShape": "coin", "primitiveColor": "#6C4CF1",
  "material3d": "brushedMetal",
  "faceDecals": { "front": { "kind": "text", "text": "M2M",
    "color": "#FFFFFF", "scale": 0.55 } } }
```
Example coalescing swarm (animate the same channel with `motionKeyframes`):
```json
{ "id": "b1-swarm", "kind": "model3d", "assembly3d": "VoxelSwarm3D",
  "particleCount": 120, "particleShape3d": "cube",
  "swarmFormation": "coalesceToTarget", "swarmTargetShape": "coin",
  "formationProgress": 0,
  "motionKeyframes": [
    { "id": "form-start", "timeSec": 0, "channel": "formationProgress", "value": 0, "easing": "linear" },
    { "id": "form-end", "timeSec": 2, "channel": "formationProgress", "value": 1, "easing": "easeInOut" }
  ] }
```

---

## 4. Composition quick reference

- Build each beat as: background/decoration (low `z`) → components (cards,
  pills: background part then label part, same `groupId`, label centred on
  its background, label `z` higher) → hero text/metric (high `z`).
- One idea per beat. 4–8 layers per beat is rich; 15+ needs care.
- Stagger `inSec` in reading order (0, 0.15, 0.35, 0.6…); `delaySec` is the legacy alias.
- Full rules: m2m-design-rules.txt.

## 5. Advanced motion (optional)

- `motionKeyframes`: `[{ id, timeSec (0–30, within beat), channel, value, easing }]`,
  channels: `x` `y` `scale` `rotationDeg` `opacity` `widthPct` `vectorTrimStart`
  `vectorTrimEnd` `vectorRepeaterCopies` `vectorStrokeWidth` `morphProgress`
  `rot3dX` `rot3dY` `zDepth` `formationProgress`. Ids unique per layer.
- `motionModifiers`: `[{ id, kind: "oscillate"|"pulse"|"spin"|"drift"|"bounce", channel: "x"|"y"|"scale"|"rotationDeg"|"opacity", amplitude, frequencyHz, phaseDeg, seed }]`.
- `pathMotion`: `{ pathLayerId (same beat), startSec, durationSec, startProgress, endProgress, orientToPath, easing }`.
- Parenting: `parentLayerId` (another layer in the same beat) + `parentFollow: { rotation, scale }` — the child rides the parent's transform (rig parts use this; also handy for a label glued to a moving card). No cycles; a layer cannot parent itself.
- `pathMorph`: `{ targetPathData, progress 0–1, samplePoints }` on a `path` vector — morphs the path toward the target; animate `morphProgress` with keyframes.
- `motionTarget`: `{ dxPct, dyPct, dScale, dRotDeg }` — simple whole-beat drift; prefer explicit keyframes when timing matters.
- Word timing: `wordTimingsSec` (seconds from entrance start) +
  `wordTimingSource: "estimated"|"provider"` on text layers — only when you
  truly have timings; never fabricate "provider" timings.

## 6. Rigs — characters & prop actors (one layer from you)

A rig is a skeleton (joints + parts + poses + animation clips) incarnated as
grouped layers. **You only author ONE layer per rig per beat**: a
`rig_anchor`. At import, M2M stamps the full character (anchor + joint
anchors + part layers, group `rig:<id>`, posed and clip-animated) for you.
One instance per rig family per beat. Cast a character **only** when the
human asks or the story is unmistakably character-led — never as garnish.

Anchor shape (position/size on the anchor become the character's):
```json
{ "id": "b2-pip", "kind": "rig_anchor", "name": "Pip", "x": 50, "y": 62,
  "widthPct": 30, "z": 8,
  "rig": { "rigId": "soft-character", "dimension": "2d",
           "poseId": "wave", "clipId": "sway", "jointAngles": {} } }
```
`dimension: "3d"` renders the same family as a procedural 3D hierarchy.
Optional `inSec`/`outSec` on the anchor time the whole rig; generated 2D
parts inherit the same lifetime.

**2D rig sizing/aspect:** generated `rig_part` width has a 0.5% floor, so
very tiny details can still clamp at that minimum. Rig offsets are mapped in
square-pixel units using the selected format ratio so intended dimensions
remain consistent across `1:1`, `9:16`, and `16:9`. Preview the result at the
target ratio as with any composition; the old 8% floor and equal-stage-percent
offset limitation are fixed.

Unknown pose/clip ids fall back to rest — still copy ids exactly:

| Rig id | Kind | Poses | Clips |
|---|---|---|---|
| `soft-character` | character | idle, wave, celebrate, point, hold, lookUp | sway, wave-loop, nod |
| `desk-lamp` | object | rest, lookDown, lookAt, lookUp, stretch | scan, curious-tilt |
| `robot-arm` | object | rest, reach, pick, present | scan |
| `quadruped` | character | stand, alert, sit, bow | trot, tail-wag |
| `gloss-tile` | object | rest, tilt, hero | flip |
| `gloss-coin` | object | rest, tilt | spin |
| `gloss-card` | object | rest, hero | flip |
| `phone-hero` | object | rest, showcase | bob |
| `jelly-stack` | object | rest, lean | settle, wobble |

**Custom rigs**: add `rigDefinitions`: `[{ id, name, kind: "character"|"object", joints: [{id, parentId?, restX, restY, restRotDeg (−360…360), minDeg?, maxDeg?}], parts: [{id, jointId, shape2d: "ellipse"|"circle"|"blob"|"roundedRectangle"|"capsule"|"path"|"heart"|"triangle"|"cloud", pathData2d?, primitive3d: "sphere"|"box"|"capsule"|"cylinder"|"cone"|"torus"|"none", colorSlot: "body"|"belly"|"accent"|"ink"|"paper"|"metal", offsetX, offsetY, sizePct (2–200), heightScale}], poses: [{id, name, jointAngles: {jointId: deg}}], clips: [{id, name, durationSec, loop, tracks: [{jointId, keys: [{timeSec, deg, easing}]}]}], body, belly, accent, ink (colours), defaultWidthPct? }]` (rig space is 100 units wide, centred on 0,0, y down), then anchor with your rig's id. Colour slots resolve from the definition's body/belly/accent/ink. To recolor a built-in family, define a custom rig with a new id rather than fighting the built-in palette.

## 7. Reusable components (optional)

Save a layer group once and reuse it: `componentDefinitions`: `[{ id, name, layers: [StageLayer…≤64], updatedAt }]`. Instance it in beats by
including those layers with two extra fields per layer: `componentId`
(the definition id) and `componentSourceId` (the source layer id inside the
definition). Keep each instance's `groupId` consistent so it moves as one
component, and keep ids unique per beat as always. Most films only need
per-beat `groupId` groups; reach for definitions when the identical card/
badge recurs across 3+ beats.

---

## 8. Minimal valid film (shape only — imitate the full sample for quality)

```json
{
  "title": "My Film",
  "format": { "aspectRatio": "1:1" },
  "beats": [
    {
      "id": "beat-1",
      "role": "hook",
      "durationSec": 3.5,
      "camera": { "move": "pushIn", "moveAmount": 0.45 },
      "layers": [
        { "id": "b1-hero", "kind": "text", "text": "Hello, film.", "textRole": "hero", "x": 50, "y": 45, "widthPct": 80, "align": "center", "fontSizeMu": 8 }
      ]
    }
  ]
}
```

Full worked example (4 beats, grouped pills, counting metric, countdown):
https://m2m-studios.vercel.app/docs/m2m-sample-project.txt
