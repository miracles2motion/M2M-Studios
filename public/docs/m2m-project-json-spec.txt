# M2M Studio — Project JSON Specification (for AI assistants)

You are authoring a motion film as **one JSON file**. M2M Studio imports a
raw **MotionDoc** object directly (Projects → Import JSON). This is the
complete authoring contract. Do not invent fields or enum values: anything
not listed here will fail validation or be ignored.

Companion files:
- Design rules (quality gates): https://m2m-studios.vercel.app/docs/m2m-design-rules.md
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
`resolutionTier`: `720p` · `1080p` · `1440p` · `2160p` ·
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

### 1.3 `typography`
- `archetype`: `precisionGrotesk` (sharp grotesque, default for tech) · `geometricModern` · `editorialAuthority` · `swissKinetic` · `humanistCreator` · `systemsMono`
- `entranceMode`: `wordBlurRise` · `editorialMaskSlide` · `scaleSnapLock` · `focusPull`

### 1.4 `audio`
- `sfxEnabled` bool, `soundPack`: `warmTactile` · `cleanGlass` · `editorialAnalog` · `silent`
- `musicEnabled` bool, `musicBed`: `none` · `warmPulse` · `minimalPluck` · `editorialDrone` · `lofiChord` · `pianoChord` · `analogGroove` · `acousticMarimba` · `electricChill`, `musicVolume` 0–1, `bpm`: `97`·`110`·`120`·`128`
- `voiceoverEnabled` bool — set `true` only if beats carry speakable narration.
- `ttsVoice`: `onyx` `nova` `alloy` `sage` `echo` `coral` `ash` `fable` `shimmer` `aria` `brian` `emma` `ryan` `sonia` `william` `ezinne`
- `ttsEngine`: `auto` · `studioNeural` · `browserSystem` · `byokCloud`
- `voiceStyle`: `natural` · `cinematic` · `energetic` · `calm` · `documentary`
- `voiceRate` 0.65–1.45, `voicePitch` −6…6

### 1.5 `brandKit`
`{ id: "custom", name, accent, secondary, inkDark, inkLight, paperWarm, stageDark, warningAmber }` — all colours are CSS hex like `#84CC16`. Text `colorTone` resolves against these: `primary`→ink on the current ground, `accent`→`accent`, `secondary`→muted ink, `custom`→the layer's `customColor`.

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
| `voiceoverDeliveryNote` | string ≤120 | Optional delivery hint; not spoken. |
| `beatVoice` | ttsVoice enum | Optional per-beat voice override. |
| `calloutPill` | string ≤90 | Legacy single pill label; prefer real grouped pill layers. |
| `camera` | object | See §2.2 |
| `staggerMode` | enum | `manual` (honour `delaySec`) · `simultaneous` · `staggerCascade` · `sequentialHold` |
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
| `widthPct` | 8–96 [82] | Width, % of stage width. |
| `heightScale` | 0.4–3 [1] | Height multiplier. |
| `scale` | 0.25–3.5 [1], `rotationDeg` −180…180, `opacity` 0–1 | |
| `entrance` | enum §3.1 [wordBlurRise] | How it arrives. |
| `easing` | enum | `auto` `linear` `easeIn` `easeOut` `easeInOut` `springGentle` `springBouncy` `overshootSnap` `elasticBounce` |
| `entranceDurationSec` | 0.1–3.5 [0.55], `delaySec` 0–8 [0] | Stagger with `delaySec`. |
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
`ClayDominoChain` `ExpressiveClayOrb` `Text3DMonument` `none`.
Beat-level legacy `cardWidget` exists; prefer a real `widget` layer.

**`shape`** — `shapeKind`: `pillLine` `circleOrb` `frameBox` `arrowRight`
`crosshair` `highlightBlock` (marker bar behind a headline); `fillMode`: `solid` `outline` `glass`.

**`vector`** — editable SVG artwork. `vectorPrimitive`:
`path` `line` `rectangle` `roundedRectangle` `circle` `ellipse` `triangle`
`polygon` `star` `arc` `ring` `spiral` `wave` `blob` `heart` `speechBubble`
`pie` `capsule` `diamond` `trapezoid` `parallelogram` `chevron` `cross`
`cloud` `superellipse` `arrow`.
Paint: `vectorFill` / `vectorStroke` = `{ kind: "none"|"solid"|"linearGradient"|"radialGradient", color, secondaryColor, angleDeg, opacity, stops: [{offset, color, opacity}] }` — colours are CSS colours (hex), never URLs.
Geometry: `vectorViewBox` `"0 0 100 100"`, `vectorPathData` (for `path`, valid SVG path ≤24000 chars), `vectorCornerRadius`, `vectorPoints` (star/polygon), `vectorInnerRadius`, `vectorArcStart/End`, `vectorTurns`, `vectorWaves`, `vectorAmplitude`, `vectorStrokeWidth`, `vectorDashArray`, `vectorTrimStart/End` + `vectorTrimAnimated` (draw-on), `vectorRepeaterCopies` (+ rotation/scale/opacity-end), `vectorRoughness`, `vectorSeed`.
Pills/badges: `roundedRectangle` with `vectorCornerRadius: 50` + a centred text layer, same `groupId`.

**`logo`** — `logoDataUrl` (data URL only; omit if none), `logoCaption`.

**`model3d`** — `assembly3d`: `FocusCoreDome` `ClayDominoChain` `ExpressiveClayOrb` `SdfHardwarePod` `SdfMetaballSculpture` `SdfMonolithDevice` `Tower3DBars` `BouncingMarblesScatter` `Vault3DSafe` `BalanceScale3D` `MagnetAttract3D` `RocketStage3D` `ClockworkGears3D` `CoinStack3D` `FunnelDrop3D` `ToggleSwitch3D` `FloatingIslandPedestal` `ExtrudedText3D` `CustomGlb`;
`material3d`: `pixarSoftClay` `glossyVinylToy` `brushedMetal` `frostedGlass` `mattePaperCraft`;
`text3dContent` (for ExtrudedText3D/Text3DMonument), `extrudeDepth`, `bevelSize`, `roughness3d`, `metalness3d`, `rot3dX/Y`, `spinSpeed`, `castShadow3d`.

---

## 4. Composition quick reference

- Build each beat as: background/decoration (low `z`) → components (cards,
  pills: background part then label part, same `groupId`, label centred on
  its background, label `z` higher) → hero text/metric (high `z`).
- One idea per beat. 4–8 layers per beat is rich; 15+ needs care.
- Stagger `delaySec` in reading order (0, 0.15, 0.35, 0.6…).
- Full rules: m2m-design-rules.md.

## 5. Advanced motion (optional)

- `motionKeyframes`: `[{ id, timeSec (0–30, within beat), channel, value, easing }]`,
  channels: `x` `y` `scale` `rotationDeg` `opacity` `widthPct` `vectorTrimStart`
  `vectorTrimEnd` `vectorRepeaterCopies` `vectorStrokeWidth` `morphProgress`
  `rot3dX` `rot3dY` `zDepth`. Ids unique per layer.
- `motionModifiers`: `[{ id, kind: "oscillate"|"pulse"|"spin"|"drift"|"bounce", channel: "x"|"y"|"scale"|"rotationDeg"|"opacity", amplitude, frequencyHz, phaseDeg, seed }]`.
- `pathMotion`: `{ pathLayerId (same beat), startSec, durationSec, startProgress, endProgress, orientToPath, easing }`.
- Word timing: `wordTimingsSec` (seconds from entrance start) +
  `wordTimingSource: "estimated"|"provider"` on text layers — only when you
  truly have timings; never fabricate "provider" timings.

## 6. Rigs (optional, advanced)

`rigDefinitions`: `[{ id, name, kind: "character"|"object", joints: [{id, parentId?, restX, restY, restRotDeg}], parts: [{id, jointId, shape2d, primitive3d, colorSlot, sizePct}], poses: [{id, name, jointAngles}], clips: [{id, name, durationSec, loop, tracks: [{jointId, keys: [{timeSec, deg, easing}]}]}] }`.
Instantiate with a `rig_anchor` layer carrying `rig: { rigId, dimension: "2d"|"3d", poseId?, clipId?, jointAngles }`. Omit rigs unless the film needs a character/prop actor.

---

## 7. Minimal valid film (shape only — imitate the full sample for quality)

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
