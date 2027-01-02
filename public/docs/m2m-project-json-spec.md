# M2M Studio — Project JSON Specification (for AI assistants)

> **Guide version: v0.17.05** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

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
- Deterministic point-cloud storyboard (four importable beats): https://m2m-studios.vercel.app/docs/examples/point-cloud-storyboard.json

---

## 0. Golden rules

1. Output **one JSON object**. No markdown fences inside the file, no comments.
2. Most fields are optional and have safe defaults. Set only what matters.
3. Every beat `id` is unique in the film. Every layer `id` is unique **within
   its beat**. Use readable ids: `beat-1`, `b1-hero`, `b3-pill-code-bg`.
4. Coordinates are **stage percentages**: `x` 0–100 left→right, `y` 0–100
   top→bottom; `(50, 50)` is dead centre. `widthPct` is % of stage width.
   Ordinary layers may range `x/y` −30…130 (bleed). Reading content should sit on
   stage (roughly 5–95% both axes); role-marked `background`/`decoration` and
   layers in a `camera2dPath` world beat may use `x/y` −500…600.
   The agent Build guard fits unlocked ordinary reading content within safe margins (6–94% X, 9–91% Y); locked groups, backgrounds and decorations are preserved. Ordinary import does not auto-shrink artwork.
5. `z` is stage depth/order: higher = closer to camera / in front. Background
   pieces get low `z`, labels above their backgrounds get higher `z`.
6. Enums are exact and case-sensitive. Copy them verbatim from this spec.
7. Numeric ranges in this spec are **hard** (e.g. ordinary `widthPct` 0.5–96,
   beat `durationSec` 1–30, ordinary `x/y` −30…130). Small dots/nodes and
   generated 2D `rig_part` details may use 0.5%; wide `background`/`decoration`
   roles or a `camera2dPath` beat allow `widthPct` up to 500 (130 is valid
   for bleed). The importer heals near misses without shrinking role-marked
   widths; enums and structure stay hard errors.

---

## 1. Document (top level)

| Field | Type | Notes |
|---|---|---|
| `title` | string (1–90) | Film title. |
| `templateId` | string | Use `"blank"`. |
| `tasteSkillId` | string (≤80) | Optional active Taste Skill id (e.g. `"swiss-brutalist-grid"`). Locks visual/motion grammar across beats. |
| `dimensionProfile` | enum | Optional: `2d` · `2d+3d` · `3d`. `2d` forbids foreground 3D and `orbit*`; `2d+3d` unlocks subject-led 3D (0% is valid); `3d` expects topic-matched heroes. Either document or active Skill `2d` vetoes 3D; otherwise `3d` wins across either source. |
| `threeDMode` | enum | Optional: `auto` (subject-led) · `2d-only` (forbids foreground 3D) · `3d-featured` (prefers topic-relevant 3D; never invents props). Featured is unavailable when either document or Skill is `2d`. |
| `motionSignature` | object | Optional root motion lock: `{ entrance, easing, transitionOut, staggerSec }`; `staggerSec` is 0–1.5 seconds (0 suppresses implicit staggering). `easing` uses the layer enum below; non-`auto` layer values win, then document signature, then Skill. Canonical beat cascade uses `staggerStepSec`. |
| `renderMode` | enum | `2dMinimal` · `2.5dSpatial` (default) · `3dTactileClay` · `hybridCinema` |
| `format` | object | See §1.1 |
| `background` | object | Film-wide stage ground. See §1.2 |
| `typography` | object | See §1.3 |
| `audio` | object | Music, SFX, voiceover. See §1.4 |
| `brandKit` | object | Colours/logo. See §1.5 |
| `watermark` | object | `{ enabled, tier: "free"\|"pro", position: "bottomRight"\|"bottomLeft"\|"topRight", opacity 0.2..1 [0.68] }` (v0.14.27: a disabled watermark heals `opacity` up to the 0.2 floor on import) |
| `beats` | array (≥1) | The scenes, in playback order. See §2 |
| `rigDefinitions` | array | Advanced: rigged characters. See §6 |
| `componentDefinitions` | array | Advanced: reusable groups. Prefer per-beat `groupId` instead. |
| `globalLayers` | array (≤16) | Optional document-level persistent overlays drawn over/under every beat. See §5b. |
| `foregroundSplitZ` | number −240..240 | Optional document-wide z split for `model3d` versus 2D; a beat may override it. Without an explicit layer `renderPlane`, `z` above the effective split is `above2d`; at or below it is `behind2d`. |
| `thingDefinitions` | array | Optional reusable 3D object definitions instantiated via `thingInstance` layers. See §11. |
| `packDependencies` | array | Optional Pack v1 install requirements: `[{ packId, minRevision }]` (`minRevision` ≥1). Consumed at render by Pack hydration: an installed Pack satisfying the pin hydrates its assets; a missing Pack degrades referenced `assetRef` layers to Smart Placeholders (never a hard failure). See the create-a-pack guide. |
| `constraints` | object | Optional `{ durationSec, toleranceSec }` total runtime target. |
| `camera3dPath` | object `{ points }` | Optional film-wide 3D camera path: `points` is 2–8 `{ x, y, z }` each −12…12. Overrides the per-beat `camera.splinePoints` and the orbit. Progress is film time over total beat duration. Optional `lookAt` (2–8 `{ x, y, z }`) spline companion and `focalMm` (2–8 numbers 16–200) focal ramp; both default to the static lookAt / beat focal length. Optional `cameraSpace` (`"world"` default, or `"localToLayer"` with required `spaceLayerId`) resolves the path in a layer's local frame — object-agnostic rigging; `spaceInheritRotation` (default `true`) keeps or strips the layer's rotation. |

Taste Skills: `tasteSkillId` is a project reference, not a Marketplace listing. Discover shows only published Skills; imported Skills remain in My Library until deleted there. Deleting a library entry does not rewrite existing films; re-import the Skill if a film still needs its recipes. Legacy built-in IDs remain available for compatibility, even when not published in Discover. A Skill `docPatch` may set `dimensionProfile`, `motionSignature` and `tasteSkillId`; patch values take precedence over top-level Skill defaults. Beat defaults apply to existing beats when the Skill is applied and to new editor/AI beats; explicit AI beat fields win on creation.

### 1.1 `format`
`aspectRatio`: `9:16` · `4:5` · `1:1` · `5:4` · `4:3` · `16:9` ·
`resolutionTier`: `240p` · `480p` · `720p` · `1080p` · `1440p` · `2160p` (short-axis; long axis rounded to even pixels) ·
`fps`: `24` · `30` · `60` · `posterizeFps`: `0` · `8` · `12` · `seamlessLoop`: boolean

### 1.2 `background`
- `family`: `solid` · `grid` · `materialStock` · `shader` · `threeWorld` · `morphIllustration` · `photo`
- `customBgColor`: optional exact six-digit `#RRGGBB` for flat ground. Set `family: "solid"` / `preset: "solidColor"`; a color alone also selects solid when neither family nor preset is supplied. Without a custom color, solid uses the stage mood base color. An explicit non-solid family/preset keeps its normal ground; the color is not applied to it.
- `preset` (must suit the family):
  - solid: `solidColor` (flat color, no pattern)
  - grid: `swissHairlineGrid` `crosshairLedger` `dotMatrixMargin` `isometricBlueprint` `perspectiveHorizonGrid` `gridPulseBeams` `concentricArcs`
  - materialStock: `warmPaperClassic` `corrugatedCardboard` `cottonRagWatercolor` `japaneseWashiBacklit` `risographPrint` `wovenBookcloth` `obsidianAnodized` `brushedTitanium`
  - shader: `silkFolds` `auroraCurtains` `softAuroraEdge` `topographicSeismic` `flutedGlassRefraction` `volumetricGodRays` `waterCaustics` `bayerOrderedDither` `halftoneScreen` `lineEngraving`
  - threeWorld: `dotTerrainWave` `dottedGlobe3D` `architecturalSunlitBlinds` `painterlyRidgelines` `kineticMonoliths3D` `orbitalRings3D` `voxelSteps`
  - morphIllustration/photo: `morphStoryHorizon` `customPhoto` `aiGeneratedPhoto`
- `stageMood`: `warmPaper` `alabasterGrid` `obsidianInk` `editorialIvory` `mineralSlate` `brandWash` `studioCyclorama` `studioCycloramaWhite` `studioCycloramaDark` `midnightNavy` `emeraldNocturne` `espressoVelvet` `cyberViolet` `crimsonNoir`
- `lightingRig`: `softboxCyclorama` (default) · `macroKeyLight` · `neonEdge` (strong accent rim on a dark stage, low fill) · `flatCatalog` (even fill, soft key, no rim). Stage and export use the same numbers.
- **Wave 3A colour engine (v0.14.8):** `toneMapping`: `agx` (default) · `aces` · `neutral` · `none` (optional). One pure resolver maps it to `renderer.toneMapping` in Stage **and** MP4 export: `agx` = Blender AgX filmic highlight roll-off (the default for new/PBR scenes; ACES was crushing saturation into neon cyan/magenta on gold + sky), `aces` = legacy, only when a doc explicitly authored it, `neutral` = Khronos PBR Neutral (colour-pipeline-safe), `none` = raw linear. `exposure` 0.2–3 (default 1) maps straight onto `renderer.toneMappingExposure`. The per-layer `exposure3d` 0.4–2.2 (absent = legacy 1.06 exposure / 2.15 key) keeps precedence inside the renderers.
- **`toneMappingLook` (v0.15.0):** `base` (default = legacy multipliers, byte-identical) · `punchy` — inside the same pure resolver: AgX punchy = exposure ×1.07, saturation ×1.18, contrast ×1.06 (toe-lift + saturation calibrated for mobile screens); non-AgX curves take the gentler ×1.03 / ×1.08 / ×1.03. The 2D grade resolver mirrors the ×1.06 contrast lift. With `postFx.ssao > 0`, occlusion is additionally attenuated (×0.45) on directly key-lit bright dielectric faces only (indirect-only AO — crevices keep full occlusion) so the key light no longer greys out heroes. The `softboxCyclorama` fill is also slightly warmer/brighter (`fillTint` `#FFE9D2`, 1.04) and resets to white on every rig switch. Stage and export agree.
- **Wave 3A shadows & SSAO (v0.14.8):** the directional shadow frustum is fitted to the visible layer bounds × `1.15` instead of one fixed frame, so hero-scale parts keep a crisp contact shadow; `ssao` is hero-scaled — `rangeWorld` = clamp(`0.05 × heroRadius`, `0.03 × r` … `0.08 × r`), `radiusUv` 0.008–0.026, bias 0.012, intensity 0.35–0.85, 12 samples (16 max), with `heroRadius` = half the rendered bounding-box diagonal and a **24** world-unit fallback that reproduces the legacy `1.2` look exactly.
- **Wave 3A/3B transmission fast-path (v0.14.8–v0.14.9):** a material with `pbr.transmission <= 0.25` (a watch's 7 ruby jewels at `0.2`) never opts into Three.js's full-scene opaque re-render — it gets a Beer's-Law Fresnel tint + full clearcoat + IOR 1.77 specular instead. Only hero glass (`transmission > 0.25`: `sapphire-crystal` at `0.96`, `glass`, `fresnelGlass`) actually refracts, so the second scene pass runs once, not per gem.
- **`physicalSky` never gets painted over (v0.14.9):** when the effective `envPreset` is `physicalSky`, the Rayleigh/Mie dome renders behind the 3D foreground **even when `backgroundOverride.family` is `"solid"`** — a solid-colour background pass stays transparent instead of painting an opaque wall over `bgScene`, and the flat ceramic/plate key light is dimmed ×0.9 for AgX roll-off.
- `envBounceColor` (optional exact `#RRGGBB`, case-insensitive) and `envBounceIntensity` (optional number `0..2`, default `0.6`) tint a soft rear/lower HDRI card for chrome/glass; `0` disables the card. Omit color to retain the original neutral/preset room. Also valid on an enabled beat `backgroundOverride` and per `model3d` layer; each field inherits independently (layer > enabled beat override > document). Legacy `reflectionEnv: "none"` disables reflections unless a layer explicitly selects an `envPreset`.
- Extras: `textZoneClearMask` bool (keep the reading zone clear of ground detail), `counterLightTone`: `sand` `sky` `sage` `brand` `none`, `floorReflection` bool, `flatSilhouetteMode` bool + `silhouetteFlashAtPct` 0–1 (a silhouette flash moment).
- `floorMode`: `auto` · `none` · `shadowCatcher` · `reflectiveStudio` (optional; see §11). `"shadowCatcher"` is a radial-alpha shadow-only catcher with zero visible plane edge over shader/splat backdrops.
- `postFx` (optional): `{ vignette 0–1, grain 0–1, bloom 0–1, bloomThreshold 0.5–3 [1.25], ssao 0–1 }`, the first four default 0 (`bloomThreshold` optional, default 1.25), plus Phase 7 optical fields (all optional): `filmLook` (`neutral` default = identity, `kodak2383Warm`, `fujiEternaSoft`, `bleachBypass`, `cyberHalation`), `halation` 0–1 (default 0, warm highlight fringe), `chromaticAberration` 0–1 (default 0, radial channel shift), `temperature`/`tint` -1–1 (default 0), `contrast` 0–2 (default 1), `overlayFx` (`none` default, `caustics`, `warmLightLeak`, `subtleScanlines`; seeded, time-animated, no wall-clock). `vignette` and `grain` are a radial vignette and seeded film grain over the finished frame. `bloom` is a soft glow over the frame (blurred copy, screen-blended, drawn under the vignette and grain). `ssao` is screen-space ambient occlusion on the 3D foreground only; it has no effect on 2D films. `bloomThreshold` is the HDR gate — only linear radiance **above** it enters the glow (default 1.25, range 0.5–3; the legacy `0.78 − 0.22×bloom` cut into midtones and produced a grey haze), and the glow intensity plan is `0.15 + 0.2 × min(1, bloom)`, i.e. the 0.15–0.35 band. Stage and export read the same plan values; the film grade shares exact pixel math, while the Stage grade/halation CSS and the CA edge-fringe canvas are documented approximations of the export reference.
- `splatBackground` (optional): a procedural Gaussian splat cloud behind the foreground, drawn with Spark. `{ count 200–20000 (default 4000), seed 0–999999 (default 7), spread 2–12 (default 6), opacity 0–1 (default 0.6) }`. The cloud is generated from the seed, with no file or URL load. It draws in any background family, and Stage and export build it from the same specs.

### 1.3 `typography`
- `archetype`: `precisionGrotesk` (sharp grotesque, default for tech) · `geometricModern` · `editorialAuthority` · `swissKinetic` · `humanistCreator` · `systemsMono`
- `entranceMode`: `wordBlurRise` · `editorialMaskSlide` · `scaleSnapLock` · `focusPull`
- `displayFont` / `bodyFont` (optional, opt-in): verified Google Fonts allowlist faces (66 curated motion/editorial families). Unknown or offline names fall back to the archetype stack, so Stage and export always agree and offline renders never break.

The legacy beveled 3D text hero toggle is retired; imports containing it set to
`true` are rejected.

### 1.4 `audio`
- `sfxEnabled` bool, `soundPack`: `warmTactile` · `cleanGlass` · `editorialAnalog` · `silent`
- `musicEnabled` bool, `musicBed`: `none` · `warmPulse` · `minimalPluck` · `editorialDrone` · `lofiChord` · `pianoChord` · `analogGroove` · `acousticMarimba` · `electricChill`, `musicVolume` 0–1, `bpm`: `97`·`110`·`120`·`128`
- `voiceoverEnabled` bool — set `true` only if beats carry speakable narration. A Skill’s explicit `musicBed: "none"` / `soundPack: "silent"` is honored unless an owner or Storyboard directive explicitly overrides it. “No sound effects” disables SFX, not narration; “silent” disables music, SFX and voiceover.
- `ttsVoice`: `onyx` `nova` `alloy` `sage` `echo` `coral` `ash` `fable` `shimmer` `aria` `brian` `emma` `ryan` `sonia` `william` `ezinne`
- `ttsEngine`: `auto` · `studioNeural` · `browserSystem` · `byokCloud`
- `voiceStyle`: `natural` · `cinematic` · `energetic` · `calm` · `documentary`
- `voiceRate` 0.65–1.45, `voicePitch` −6…6, `voiceBreathPause` 0.4–1.8 (pause between narrated beats; 0.45 default, 0.4–0.5 recommended for tight pacing), `voiceAutoSyncEnabled` bool (default true: measured speech is authoritative for unlocked beats; false preserves authored beat durations as hard playback/export caps).
- With auto-sync off, decoded voice clips are clipped at their beat boundary and browser speech is stopped at the boundary; an overlong line may be cut short. Fit each line to its authored beat or enable auto-sync when a complete line matters more than exact runtime.
- `voiceCrossBeatOverflow` bool [false, v0.15.0] — fixed-timing beats only (auto-sync off or locked): a decoded voice clip may finish *past* the beat cut instead of hard-chopping, clamped 40 ms before the next beat's voice onset with a 40 ms fade-out (22 ms inside the beat). Leave false for hard cuts.
- Music direction: `musicVolume` 0–1, `musicFadeInSec`/`musicFadeOutSec` 0–8, `musicFadeCurve`: `sCurve` `linear` `cinematicSwell`, `beatTransitionStyle`: `none` `subtleDip` `riserSwell`, `transitionSfxEnabled`/`autoLayerSfxEnabled`/`elementSfxEnabled` bools, `sfxVolume` 0–1, `metronomeEnabled` bool.
- Intent & human-finished fields: `musicSearchQuery` / `sfxSearchQuery` (≤120 chars — describe the track you want; the human picks it in Audio Studio), `openverseMusicUrl` + `openverseMusicTitle` (**only** when the human hands you the exact CC0 URL — never invent one), `customTransitionSfxUrl`/`customTransitionSfxTitle` (same rule). `customMusicDataUrl` is upload-only — never emit it.

### 1.5 `brandKit`
`{ id: "custom", name, accent, secondary, inkDark, inkLight, paperWarm, stageDark, warningAmber }` — all colours are CSS hex like `#84CC16`. Text `colorTone` selects `primary` (theme ink), `accent`, `secondary` (muted ink), or `custom` (the layer's `customColor`). Explicit `colorTone: "custom"` preserves its authored `customColor` when it meets WCAG AA (4.5:1) against the local surface; otherwise Stage and Canvas use a readable dark/light ink. Local backing includes grouped/vector/shape/widget surfaces and native text boxes. The authored hex remains in the document unless an unlocked agent auto-fix is applied.

Optional `variableModes: { activeMode: "light"|"dark", light?: { surface, card, ink, mutedInk?, border?, accent, secondary?, inkDark?, inkLight? }, dark?: { ... } }` stores project mode palettes. Skill stamps use the active Skill's own Light/Dark tokens; a project palette overrides only when the project is attached to that same Skill. `inkDark`/`inkLight` are the authored pair for contrast-checked filled controls.

---

## 2. Beat (one scene)

| Field | Type | Notes |
|---|---|---|
| `id` | string, required | Unique. |
| `role` | enum | `hook` · `premise` · `mechanism` · `rule` · `consequence` · `cta` |
| `displayName` | string | Editor-only label. Never rendered. |
| `durationSec` | number 1–30 | Default 3.2. An approved Implementation Plan duration is a pre-voice estimate. With auto-sync on, no document constraints and no beat lock, synthesized speech sets duration to `ceil((voiceoverDurationSec + 0.55) × 10) / 10` (2.8–30s); a valid clip is never discarded because it exceeds the estimate. For unplanned narration, ≈ words ÷ 2.5 is a starting point. |
| `layers` | array | See §3. Reading order = composition order. |
| `layout` | enum | `autoReflow` · `solo` · `stack` · `split` · `warning` · `cta` (hint only; layers rule) |
| `isHero` | boolean | Mark the hook/CTA hero beats. |
| `transitionOut` | enum | §2.1 |
| `voiceoverLine` | string ≤320 | **Spoken words only** (see design rules). Empty if music-only. |
| `visualDurationSec` | number 0.8–30 | Optional: visual baseline restored when voiceover is turned off; a measured clip can tighten an unlocked beat. |
| `visualDurationLocked` | boolean | Optional: explicitly fixes the authored beat duration; auto-sync neither tightens nor extends it. |
| `foregroundSplitZ` | number −240..240 | Optional beat override of the document 3D/2D stacking split. |
| `lighting2d` | array ≤4 | v0.16.2 cel-lighting passes: `{ id, enabled, targetGroupIds? (≤8), targetLayerIds? (≤32), compositeZ? (default max matched z), ambientShadow? { color [#2D1E4A], opacity [0.45], blendMode: "multiply"|"normal" }, keyLights: [≤4] { id, kind: "windowBeam"|"directionalHalfPlane"|"spotCone"|"pathGobo", angleDeg [−38], positionPct [64, 52], widthPct 2–200 [38], featherPx 0–80 [4], color [#FFE8DC], intensity 0–2, shadowPunch 0–1 [0.95], blendMode: "screen"|"overlay"|"add"|"normal", goboPathData?, parallaxDepth −2..2 [0.25], keyframes? (≤32: [{ id, timeSec 0–30, channel: "posX"|"posY"|"angleDeg"|"widthPct"|"intensity"|"featherPx", value, easing [easeInOut] }]) }, rimLight? { enabled, angleDeg [−40], widthPx [3], blurPx [1.5], color [#FFF0E6], opacity [0.75], blendMode: "screen"|"add"|"normal" [screen] }, innerOcclusion? { enabled, radiusPx [8], color [#140B26], opacity [0.32] }, excludeDarkInkLuma 0–0.25 [0.06] }`. Matched layers composite as a lit group at `compositeZ`; untargeted layers below stay behind, above stay untouched. Ink protection keeps dark linework (#0C0815) from lifting. Absent = unlit beat. |
| `coordinateSpace` | enum | `stageNormalized` (default, legacy) · `worldMeters` (v0.15.0): 1 unit = 1 m; `model3d` layers place via `worldPosition`/`worldScaleMeters` with no 1.6-unit rescale. See §14. |
| `worldFloorY` | number −100..100 [0] | Floor plane Y (meters) for `worldMeters` beats; `groundSnap: "floorPlane"` rests soles here (+ `groundOffsetM`). |
| `voiceoverDeliveryNote` | string ≤120 | Optional delivery hint; not spoken. |
| `beatVoice` | ttsVoice enum | Optional per-beat voice override. |
| `calloutPill` | string ≤90 | Legacy single pill label; prefer real grouped pill layers. |
| `camera` | object | See §2.2 |
| `staggerMode` | enum | `manual` (honour `inSec`, or legacy `delaySec`) · `simultaneous` · `staggerCascade` · `sequentialHold` |
| `staggerStepSec` | number 0.05–2.0 | Canonical stagger step (seconds) for cascade modes; an explicit beat step takes precedence over a document/Skill signature cadence. `manual`, `simultaneous` and `sequentialHold` preserve authored timing. |
| `childEntrance` / `childExit` | enums | Beat-wide default entrance/exit for layers. |
| `backgroundOverride` | object | `{ enabled, stageMood, family, preset, customBgColor, envPreset, envIntensity, envBounceColor, envBounceIntensity }` per-beat ground/environment change; `{ enabled: true, customBgColor: "#123456" }` selects solid for that beat. Disabled overrides inherit the global ground. Bounce color and intensity inherit independently; `envBounceIntensity: 0..2` defaults to `0.6`. |
| `locked` | boolean | Leave false. |

Studio's Plan / Agreements labels are assigned from beat order, starting at 1 (maximum 128); they are not MotionDoc beat IDs. In raw JSON, supply unique `id` values and keep `beats` in playback order; do not add a display-number field.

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
- **`movePreset` (optional, v0.14.16)**: one of `ORBIT` `WHIP` `PUSH_INTO` `LOW_HERO_SYMMETRIC` `POINT_PULLBACK_WHIP` `SMEAR_WHIP_REVEAL` `TOPDOWN_SPIN_ROLL` `TOPDOWN_GRAPHIC` `CORRIDOR_PUSH_INTO` `CRANE_OVER_FOLLOW` `FACE_PUSH_TO_EXTREME`. It compiles deterministically into the SAME `camera.splineStops` list the unified sampler already consumes — there is no second camera system. **Precedence: `camera.splineStops` always wins**; `movePreset` is only compiled when `splineStops` is absent. An unknown name warns once and falls back to the beat's default pose instead of throwing. See §13.4.
- Lens/focus: `zoom` 0.6–2.5, `pitchX` −85…85, `yawY` −360…360, `rollZ` −45…45, `focalLengthMm` 16–200 (35 default), `aperture` 1.2–16, `dof` 0–1 (depth-of-field strength), `focusDistance` 0–1, `shutterBlur` bool, `moveEasing` (layer easing enum), `lookAt` optional `[x, y, z]` 3D target. Macro fields (v0.13.5): `nearPlane` 0.002–1 and `farPlane` 5–500 (omitted → legacy 0.1/60; macro shots with `focusTarget` or a stop list auto-tighten to `0.005` and `near × 8000`), `splineStops` (2–16 per-beat macro stops), `focusTarget`/`lookAtTarget` as `{ "layerId": …, "partId"?, "lagSec"? }` (live-tracked layer/part frames — `partId` is a Group3D part id or a CustomGlb node name; `lagSec` 0–0.5 smooths the rack; for a static world aim use stop-level `lookAt: [x, y, z]`), and `cameraSpace`/`spaceLayerId`/`spaceInheritRotation` as on `camera3dPath`. Studio UI + agent parity below (v0.13.7).
- **Rack focus**: set `focusAnchorA` and `focusAnchorB` to two layer ids in the same beat plus `focusRackSec` (seconds) — focus travels from layer A's depth to layer B's across that window. Powerful on foreground/background pairs; use at most once per beat.
- **Cursor follow-zoom**: `cursorFollowZoom: { enabled, amount 0–0.6 [0.18], focusRadiusPct 4–40 }` — off by default. When enabled, the camera eases toward each zoom-enabled cursor click and relaxes after ~0.9 s. Per-waypoint `zoom` overrides choreography `autoZoom`, which overrides this beat flag. Bounded and subtle by design; Stage and MP4 export evaluate the same frame.
- **`camera2dPath`** (optional, 2–8 stops): `[{ atPct: 0..1, zoom: 0.35..5 [1], panXPct: -500..500 [0], panYPct: -500..500 [0], rotYDeg: -24..24 [0], rotXDeg: -45..45, rotZDeg: -45..45, followTarget: "<layerId>", focusZ: −240..240, easing: <layer easing> [easeInOut], bezier?, spring? }]` — choreographed pan-zoom UI moves in Stage and Export. `rotXDeg` tilts the 2D plane (pitch), `rotZDeg` rolls it, and `followTarget` damped-follows a named layer (screen offset = `50 - layer.x`, `50 - layer.y`). A stop's `focusZ` racks the 2.5D focal plane across the path (interpolated; absent stops inherit the beat `dof2d`/`camera2dParallax` focusZ). See §10.
- **2.5D camera parallax (v0.16.0):** `camera2dParallax { enabled [false], focusZ −240..240 [20], depthStrength 0–4 [1], focalLengthMm 18–200 [50], preserveRestFraming [true], tiltParallaxGain 0–2 [0.6] }` — Z-coupled multi-plane parallax for 2D beats, resolved by ONE shared evaluator (`camera2dParallax.buildCamera25dContext` / `evaluateLayer25dCameraTransform`) wired identically into Stage, the showcase player and MP4 export. Per-layer `parallaxWeight` (0–3; 0 = pinned HUD layer) replaces the auto depth factor. Disabled/absent = legacy uniform `camera2dPath` for every layer.
- **2.5D depth of field (v0.16.0):** `dof2d { enabled [false], focusZ −240..240 [20], aperture 1.2–22 [2.8], maxBlurPx 0–48 [18], nearBlurScale 0–2 [1.2], farBlurScale 0–2 [1] }` — thin-lens circle-of-confusion blur by layer z (near layers scale by `nearBlurScale`, far by `farBlurScale`, capped at `maxBlurPx`); `dofExempt: true` layers stay sharp. Inactive/absent settings leave every transform and pixel untouched.
- **CameraRig v2 (v0.14.8 — one unified pure evaluator, `src/stage/cameraRigV2.ts`):**
  - `splineTiming`: `arcLength` | `perSegment` (optional; **absent = legacy `perSegment`**). `arcLength` re-parameterizes `camera.splineStops` by uniform arc length through a 256-sample LUT so a multi-stop macro flythrough glides at constant speed instead of braking at every interior waypoint; per-segment CV stays ≤ the authored per-segment CV.
  - `inheritFromPreviousBeat`: bool (optional, default off) — inherit Beat N's exit pose/velocity and C1-blend into this beat.
  - `frameTarget` (beat-level, resolved **before** interpolation; also valid per `splineStops[]` stop, where it wins over authored `lookAt`): `{ "layerId": 1–60 chars, "partId"?: 1–60 chars, "fillPct"?: 0.3–0.95 [0.72], "azimuthDeg": -180..180, "elevationDeg": -89..89, "rollDeg"?: -45..45 }` — semantic auto-framing: place the camera at `azimuthDeg`/`elevationDeg` around the named layer/part's bounding sphere at `distance = radius / sin(min(vHalf, hHalf)) / fillPct` (24 mm sensor, clamped 0.05–400) so the subject fills `fillPct` of the frame. No camera positions to author.
  - `screenOffset`: `[x, y]`, each **-40..40** stage percent (optional) — Rule-of-Thirds composition offset applied after the aim resolves.
  - `handheldRig`: `{ "intensity": 0..1 (required), "frequency"?: 0.1..8 [1.6], "seed"?: integer 0..999999 [1] }` — deterministic seeded 3-octave fBm 6-DOF micro-drift (offset ≤ ±0.05 × intensity, two decorrelated axes). Absent or `intensity: 0` returns exactly `[0, 0, 0]`; the same `(intensity, frequency, seed, t)` always yields the same offset, so scrubbing is seek-stable.
  - `collisionAvoidance`: `off` (optional, default) | `pushOut` — camera-vs-mesh clearance guard (`minClearance` 0.05 world units). With `off` the evaluator **reports** a `camera_collision` diagnostic (`kind: "camera_collision"`, `{ code, partId, clearance, timeSec, suggestion }`) instead of moving the camera; `pushOut` slides the camera out along the nearest radial, idempotently, in well under 2 ms for ~300 parts × 40 calls.
  - `focusBreathing`: 0..1 (optional) — subtle focus breathing while racking focal length.
  - **12-tap causal `lagSec`:** `lookAtTarget` / `focusTarget` accept `lagSec` 0–0.5 s. The same schema applies **per stop**: `camera.splineStops[].lookAtTarget` / `camera.splineStops[].focusTarget` also accept `lagSec` 0–0.5 s (v0.14.12 — the stop-level schema used to strip it on import). `causalExpLag` runs a **fixed 12-tap** (`CAUSAL_LAG_TAPS`) strictly-causal exponential lookback over `[t − 3×lagSec, t]` (`CAUSAL_LAG_HORIZON` 3), trapezoid-weighted; `lagSec: 0` is the identity and a constant target converges to 1e-9 — never samples past `t`, so scrubbing is deterministic.
  - **Thin-lens macro DOF (v0.14.9):** when the beat authors `nearPlane` 0.002–1 **and** `farPlane` 5–500, background/foreground blur comes from a real circle of confusion over those planes and the resolved focus distance (the `focusTarget` world distance, else `nearPlane + (farPlane − nearPlane) × focusDistance`), projected onto the frame height and capped at 10% of it, scaled by `dof` — the same pixels in Stage and Storyboard PNG/MP4 export. Without an authored macro frustum the legacy planar estimate (`dof` × aperture gain) applies unchanged, so `dof: 0` is still exactly sharp.
- **OneTake continuous spline (C1 Catmull-Rom)**: per-beat `camera.splinePoints` (2–8 `{ x, y, z }`) rides a C1 spline across the beat; optional `camera.splineLookAt` (2–8 `{ x, y, z }`) and `camera.splineFocalMm` (2–8 numbers 16–200) ride with the same progress. A doc-level `camera3dPath` film spline overrides both. Stage preview and MP4 export sample the same spline math; without any path the frame is exactly the legacy move.
- **Macro camera stops (v0.13.5)**: `camera.splineStops` (2–16, strictly increasing `atPct`) is a centripetal Catmull-Rom through authored `{ atPct, position, focalLengthMm?, rollDeg?, aperture?, dof?, focusDistance?, lookAtTarget?, focusTarget?, easing?, bezierControlPoints? }` stops; progress maps segment-by-segment through each destination stop's easing (default `easeInOut`) and lands exactly on every `atPct`. Per-stop `focalLengthMm` (16–200) drives the fov (`35mm` ≈ 38° vertical); per-stop `lookAtTarget`/`focusTarget` override the beat lookAt for that segment. Precedence: film `camera3dPath` > beat `splinePoints` > orbit; `splineStops` wins within its source. Stage and MP4 export sample the identical pure function.
- **Macro lens Studio UI + agent parity (v0.13.7)**: the Camera tab's Advanced Engine gains a CAMERA SPACE row (world / local-to-layer with space-layer picker + inherit-rotation toggle — switching to local seeds `spaceLayerId` from the first `model3d` layer, honoring the superRefine that requires it), LOOK AT / FOCUS TARGET pickers (layer → Group3D `partId` or CustomGlb node name read from the uploaded bytes, plus `lagSec` 0–0.5), and a typed MACRO SPLINE STOPS editor (2–16 stops; add/reorder/remove; `atPct` clamped to stay strictly increasing on commit; position/lookAt ±12, lens 16–200, roll ±45, aperture, dof, focus, easing) beside the near/far rows. The Props tab gains a live EXPLODE PROGRESS slider with a "Keyframe 0→1" action (appends `explodeProgress` `motionKeyframes`), a PBR · MeshPhysicalMaterial panel (`anisotropy`/`ior`/`thickness`/`attenuationColor`/`dispersion`), SURFACE PATTERN machined presets (9 kinds + primary/secondary/scale/seed), and a GLB SCENE GRAPH tree listing the uploaded model's real node names + clips: `+Override` appends a `glbNodeOverrides` entry, `LookAt`/`Focus` bind the beat camera targets to that node, clip buttons toggle `glbClipName`. Every field stays editable through the Zod-validated Raw JSON inspector with Undo/Redo; the new rows wrap safely at ≤520px.
- **Agent read op (v0.13.7)**: `inspectLayer [layerId]` (or `options.layerId`) is read-only — it returns kind/assembly, part ids, keyframe channels, explode state, node overrides and, for CustomGlb, the REAL node + clip names parsed from the data URL (`src/ai/glbMetadata.ts`, never guessed), pushed as JSON into the operation notes; `setMotionKeyframes` accepts the `explodeProgress`/`glbClipProgress` channels.

---

### 2b. `sceneTree` — declarative layout AST (optional, v0.13)

`beat.sceneTree` is an optional, reversible layout AST. When present, the Semantic Layout Compiler re-derives `beat.layers` for the active orientation (used by 1-Click Reflow and `composeBeatFromSceneTree`); without it, beats stay raw/manual and are never mutated by reflow.

```json
"sceneTree": {
  "node": "StageRoot",
  "flow": "autoSplitToStack",
  "gap": "normal",
  "safeChromeMargin": true,
  "children": [
    { "node": "Column", "gap": "normal", "children": [
      { "node": "Text", "id": "b1-kicker", "typeScale": "caption", "text": "CHAPTER ONE", "align": "left" },
      { "node": "Text", "id": "b1-headline", "typeScale": "display", "text": "One honest headline", "align": "left", "maxLines": 3 },
      { "node": "Text", "id": "b1-body", "typeScale": "body", "text": "Body copy measured to fit.", "align": "left" }
    ] },
    { "node": "HeroCanvas", "id": "b1-hero", "minHeightPct": 26,
      "artLayers": [ { "id": "glyph", "kind": "vector", "vectorPrimitive": "path", "vectorPathData": "M20 100 L180 100", "vectorViewBox": "0 0 200 200", "x": 500, "y": 500, "width": 520, "z": 1 } ] }
  ]
}
```

- **Node kinds:** `StageRoot` (`flow`: `autoSplitToStack | column | row | heroBackdrop | centeredStatement`; `gap`: `none | tight | normal | relaxed | airy`; `padding`; `align`; `justify`; `safeChromeMargin`), `Column`, `Row`, `Grid` (`columns`, `gap`), `Stack`, `Text` (`typeScale`: `display | headline | title | subtitle | body | mono | caption`; `maxLines`; `align`: `left | center | right`; `boxStyle`), `Metric`, `Widget`, `SkillComponent` (`componentRef` resolved against the active skill catalog — unknown refs surface explicit valid-ID errors), `HeroCanvas`.
- **`HeroCanvas` local artboard:** `artLayers` positions/sizes live in `0..1000` local coordinates (`(500,500)` = center; `width` in local units) and project aspect-preserving into the compiler-allocated rectangle. All emitted hero layers share `groupId: "hero:<beatId>:<canvasId>"`; compiled text layers share `groupId: "scene:<beatId>"`.
- **Optical typography:** `typeScale` maps to `fontSizeMu` (portrait display sizes step down); `measureTextBox` binary-searches down to a `1.4mu` floor until `lineCount ≤ maxLines` and no mid-word break. Text height is always measured — never stretched (`heightScale` distortion is forbidden on text/metric).
- **Sanitizer guarantees (always runs, never destructive):** `boxStyle.radiusPx >= 500` or `vectorCornerRadius >= 50` on a square box normalizes to `vectorPrimitive: "circle"`/`"ellipse"` — never `roundedRectangle`; `heightScale` clamps to `0.1..3`, `vectorCornerRadius` to `≤50`, `inSec` below duration; duplicate layer ids are renamed (`-dup2`) so both survive; Plan-UI phrases are scrubbed from copy while the layer is kept.

## 3. Layer (one stage element)

Common fields (defaults in brackets):

| Field | Type | Notes |
|---|---|---|
| `id` | string, required | Unique within beat. |
| `kind` | enum, required | `text` `metric` `widget` `shape` `vector` `logo` `media` `model3d` `icon` `duplicator` `cursor` `connector` `adjustment` `rig_anchor` `rig_joint` `rig_part` `rig2d` |
| `assetRef` | string | Optional Pack v1 asset reference `"<packId>/<kind>/<assetId>"` (e.g. `"deskbot-studio/prop3d/deskbot-arm"`). Hydrated at render from the installed Pack; a missing Pack renders a Smart Placeholder. On a `model3d` layer, omit `assembly3d` (Pack geometry replaces the built-in preset). See the create-a-pack guide. |
| `assetOverrides` | object | Optional per-instance Pack overrides for an `assetRef` layer (colour/material/visibility tweaks — never geometry). See the create-a-pack guide. |
| `name` | string ≤60 | Human label, e.g. `"Pill Code background"`. Used by repair tools — name component parts after their content. |
| `layerRole` | enum | `content` (reads) · `background` · `decoration` · `component` (part of a grouped card/pill). `background`/`decoration` unlock wide bounds; a beat with two or more `camera2dPath` stops also unlocks them for all layers. |
| `x`, `y` | −30…130 [50]; wide −500…600 | Centre position, stage %. Wide roles/world beats may extend beyond the ordinary bleed. |
| `z` | −240…240 [0] | Depth/front order. Labels > their backgrounds. |
| `widthPct` | 0.5–96 [82]; wide 0.5–500 | Width, % of stage width. `130` is valid for explicit `background`/`decoration` or a `camera2dPath` world beat; ordinary content stays ≤96. Small details and generated `rig_part` layers may reach 0.5. |
| `heightScale` | 0.1–3 [1] | Multiplies the layer kind's native height/geometry; not a universal `heightPx = widthPx × heightScale` formula. See §3.2. |
| `anchorX`, `anchorY` | −1..2 [0.5] | v0.16.0: custom pivot for 2D layers — the authored `x/y` is the anchor point and rotation/scale/rot3d pivot around it identically in Stage, the showcase player and MP4 export. 0.5/0.5 = legacy centre pivot, byte-identical. |
| `parallaxWeight` | 0–3 | v0.16.0: per-layer 2.5D parallax override (0 = pinned HUD exempt from camera parallax; replaces the auto depth factor from `camera2dParallax`). See §2.2. |
| `dofExempt` | boolean | v0.16.0: keeps the layer sharp under `camera.dof2d` circle-of-confusion regardless of its z. See §2.2. |
| `scale` | 0.25–3.5 [1], `rotationDeg` −180…180, `opacity` 0–1 | |
| `entrance` | enum §3.1 [wordBlurRise] | How it arrives. |
| `easing` | enum | `auto` `expoOut` `expoInOut` `quintOut` `quintInOut` `linear` `easeIn` `easeOut` `easeInOut` `springGentle` `springBouncy` `overshootSnap` `elasticBounce` `step` `stepEnd` (v0.13.5: hold-at-0 / hold-at-1 jumps) |
| `entranceDurationSec` | 0.1–3.5 [0.55] | Entrance duration. |
| `inSec` | 0–30 [0] | Optional beat-local start time; `inSec` wins over the legacy `delaySec` alias. |
| `outSec` | 0–30, exclusive | Optional beat-local end time; must be later than the start and no later than `durationSec`. Exit animation runs immediately before it. |
| `delaySec` | 0–8 [0], legacy | Backwards-compatible start-time alias for `inSec`; keep for older documents. |
| `exitAnimation` | enum | `none` `fadeOut` `slideUpOut` `slideDownOut` `scaleShrinkOut` `blurDissolveOut` `zoomPopOut` |
| `loopMotion` | enum | `none` `floatIdle` `pulseBreath` `pendulumSway` `marqueeLeft` `marqueeRight`; `loopSpeed` 0.1–4 |
| `groupId` | string ≤64 | Groups layers into one component (card, pill). See design rules. |
| `parentLayerId` | string ≤120 | Same-beat parent; nested children ride parent motion and may use `containerCoordinates: "local"`. Global-to-global references also work. |
| `containerCoordinates` | enum | `global` (legacy stage percentages) · `local` (x/y/width are relative to the parent inner box and padding). Omit for legacy parent links. |
| `layoutParentId` | string ≤120 | Same-beat auto-layout parent; child x/y/width follow layout. See §5d. |
| `layoutWeight` | number 0.1–12 | Remaining row/column space is distributed proportionally across weighted children after fixed sizes and gaps/margins; stack weights scale relative to the maximum. |
| `alignSelf` | enum | `auto` · `start` · `center` · `end` · `stretch`; overrides parent alignment. |
| `margin` | object | `{ top?, right?, bottom?, left?, unit?: "pct"\|"mu" }`, 0–50 per edge; parent-percent by default, or MU (1 MU = 1% of the shorter stage edge). |
| `autoContrastOnBeatGround` | boolean | Optional: adapt global text/metric chrome to the current beat ground; automatic for folio/counter/watermark/chrome IDs or names. |
| `trackMatte` / `hideMatteSource` | object / boolean | `{ sourceLayerId, mode: "alpha"\|"alphaInverted"\|"luma"\|"lumaInverted" }` masks content through a same-beat source; set `hideMatteSource: true` on the source to hide it from normal rendering while keeping it available to its matte. Stage previews text/native vector and shape sources, including grouped descendants; Canvas also supports raster media. |
| `cardChrome` | enum | `glass` · `solid` · `minimal` (widget/card surface) |
| `soundCue` | enum | `auto` `none` `tactileTap` `glassSelect` `mechanicalClick` `counterTicks` `softWhoosh` `riserUp` `dropDown` `successChime` `warningPulse` `notifyBell`; `soundVolume`, `soundPitch` |
| `cursorChoreography` | object | Optional on `cursor` layers; replaces the single glide. `{ waypoints: [{ tSec, xPct, yPct, click?, label? (≤40), keys? (≤24, e.g. "Enter"), zoom? }] (1–32), style: arrow\\|dot\\|hand, autoZoom?, labelVisible?, labelBgColor? (#RRGGBB), labelTextColor? (#RRGGBB) }` — label colours default to brand-accent fill + WCAG-checked ink }`. Clicks fire the ripple + tactileTap/mechanicalClick foley. |
| `frameAssetLayerId` etc. | widgetData | Optional on `BrowserFrame`/`DeviceFrameCard`: `frameAssetLayerId` (sibling media/logo layer id, same beat) or `frameMediaUrl` (user-upload bytes only) + `frameMediaKind` (image\|gif\|video) + `frameMediaFit` (cover\|contain\|fill) renders live media inside the frame in Stage and export. |
| `morphId` | string ≤40 | Same `morphId` on layers in adjacent beats = magic-move morph. |
| `motionTarget` | object | `{ dxPct, dyPct, dScale, dRotDeg }` drift across the beat. |
| `motionKeyframes` | array | §5 advanced keyframes. |
| `explodeProgress` | number 0–1 | Exploded-assembly factor for Group3D parts carrying `explode` (v0.13.5); keyframeable channel, default `0` = rest pose, `1` = full explode. Object-agnostic: no explode config → no effect. |
| `glbClipProgress` | number 0–1 | Normalized position on a procedural GLB layer's first clip (v0.13.5, Phase 2 contract); keyframeable, default `0`. |
| `motionModifiers` | array | §5 oscillators. |
| `particleBurst` | object | `{ kind: "confetti"\|"sparkle", count, startSec, durationSec, spreadPct, seed }` |
| `textRangeAnimator` | object | Optional unified per-unit kinetic type animation (see §5): `{ preset: baselineMaskRise\|trackingPull\|wordStagger\|charWave, unit: character\|word\|line, origin: leading\|center\|edges\|randomSeeded, shape: rampUp\|triangle\|smooth, startPct 0–1, endPct 0–1, offsetPct −1–1, letterSpacingEm −0.2–0.5, seed }`. Explicit fields override the preset; absent = legacy entrance. |
| `letterSpacingEm` | number −0.2–0.5 | Optional extra tracking (em) added to the archetype spacing in Stage and export; also a keyframeable `motionKeyframes` channel. |
| `lineHeight` | number `0.7..2.4` | Optional exact em multiplier for `kind: "text"`; overrides legacy `lineHeightOverride` and the `heightScale` leading multiplier. Omit to retain archetype-based legacy leading (including its 1.25 Stage/Canvas floor). Used for `/` lines and wrapping in Stage, `measureTextBox`, auto-layout and MP4 Export. |
| `locked` | boolean | Leave false. |
| `componentRef` | string ≤120 | Optional Taste Skill recipe id. The hydrator expands this layer into editable grouped layers from the skill's components (text/headline overrides honoured). Recipe `x`/`y` are local offsets around the stamp anchor; ascending `z` controls paint order. See art-director §3. Absent/unknown id = layer kept as-is. |
| `colorMode` | enum | Optional on a `componentRef` stamp: `auto` · `light` · `dark`. `auto` follows an enabled beat background override, then the film ground; an explicit stamp mode overrides the global selection. |
| `componentSlots` / `slotValues` / `slots` | record<string,string> | Optional recipe-token overrides for `componentRef`. Precedence: `componentSlots` > `slotValues` > `slots`; values bind `{{slot}}` recursively. Semantic palette tokens such as `{{palette.accent}}`, `token:accent`, and `var(--skill-accent)` are separate from editable slots. Overrides apply only when the Skill hydration flow expands the reference (Inspector stamping or the AI workshop); raw project import/load preserves the reference without expanding it. |
| `vectorModifiers` | array | Optional on `kind:"vector"` layers. Exact schema in §3.3. |
| `worldPosition` | [x,y,z] meters | v0.15.0: authored origin (m) for `model3d` on `worldMeters` beats (x/z −500…500, y −100…100). Direct placement — no stage-% conversion. See §14. |
| `worldScaleMeters` | number 0.01–1000 | v0.15.0: uniform scale so the layer's resting height equals this many meters. Omit = authored units already meters (×1). Pack `group3d` assets inherit theirs on hydration. |
| `groundSnap` | enum | `off` (default) · `floorPlane` (soles → `worldFloorY + groundOffsetM`) · `surfaceRaycast` (vertical ray vs `collider:"floor"` boxes; highest top in [sole−1.0, sole+0.5] m, else the floor plane). One pure solver — Stage = Export = CLI (§14.1). |
| `groundOffsetM` | number −5…5 [0] | Lift above the snapped surface. |
| `splinePath3dOrient` | object | `{ mode: "none"‖"tangentY"‖"tangentFull" [none], yawOffsetDeg −180…180, bankGain 0–1, smoothingSec 0–0.5 [0.08] }` — heading from spline velocity (yaw `atan2(vx, vz)`, bank ≤ ±15°). See §14.2. |
| `walkDriver3d` | object | `{ enabled [true], strideLengthM 0.1–10 (inherits Pack `walkJoints.strideLengthM`), legSwingDeg ≤65 [28], armSwingDeg [20], pelvisBobM [0.03], settleIdleSec 0.05–1.5 [0.25], joints: { legL, legR, armL?, armR?, head?, accessoryBounce? } }` — stride-locked gait (phase = 2π·s(t)/stride from the same arc-length LUT as position/heading; settles to rest). See §14.2. |
| `collider` / `colliderPaddingM` | enum / number | `none` (default) · `solid` · `floor` on Group3D parts **and** on `model3d` layers; padding 0–2 [0] inflates the AABB. See §14.3. |
| `actorCollision` | object | `{ mode: "off"‖"warn"‖"stop"‖"slide" [warn], radiusM 0.05–5, heightM 0.1–10, stepHeightM [0.28] }` — capsule vs authored AABBs at fixed 60 Hz micro-steps; deterministic under scrub. See §14.3. |

### 3.1 `entrance` enum
`wordBlurRise` `wordFocusDim` `editorialMaskSlide` `scaleSnapLock` `focusPull` `typewriter` `typewriterCursor`
`wordStagger` `letterWave` `scrambleDecode` `highlightSweep` `slideLeft`
`slideRight` `slideUp` `slideDown` `dropBounce` `popSpring` `elasticPop`
`marqueeScroll` `none`

### 3.2 Kind-specific fields

**`text`** — `text` (≤360), `textRole`: `hero` `title` `subtitle` `caption` `monoLabel`;
`align`: `left` `center` `right`; `fontSizeMu` 1.4–18 (hero ≈ 7–9, title ≈ 5.5–7,
subtitle ≈ 3–3.8, caption ≈ 2.6–3.2, monoLabel ≈ 2–2.8); `fontWeight` 300–900;
`colorTone`: `primary` `secondary` `accent` `custom` (+ `customColor` hex).
`lineHeight` is optional and exact in em units (`0.7..2.4`, e.g. `1.05` for a tight two-line headline). It takes precedence over `lineHeightOverride` and `heightScale` for leading; omit it to preserve the previous archetype-based leading and 1.25 floor. `/` is an explicit line break; normal wrapping uses the layer width.
**Variable font axes** (optional, animate the typeface itself): `fontAxisWeight`
100–900, `fontAxisWidth` 50–200 (percent), `fontAxisSlant` −15–15 (degrees).
Unset means "use `fontWeight` / the static instance", so omitting them is always
safe. Only the bundled variable families honour them — Inter, Plus Jakarta Sans,
Figtree, Space Grotesk, Bricolage Grotesque and JetBrains Mono; Bricolage is the
only one with a width axis and Figtree the only one with a slant axis. Static
faces (Instrument Serif, IBM Plex Sans) ignore the fields. The same three fields
are accepted on `states` entries, so weight can punch on a stressed syllable
through the same sub-beat state machine that drives scale, opacity and rotation.
For explicit `custom` text, readable authored ink is preserved literally. If it falls below 4.5:1 against a local surface, Stage and Canvas use the stronger dark/light Studio ink. The metric label follows the same local-contrast rule. Authored parent/group backing and opaque native text-box fills outrank coarse bounds from a legacy explicit `above2d` model without a split; unrelated overlapping shapes do not replace an opaque grouped backing. Explicit document/beat `foregroundSplitZ` still takes precedence.
**Inline markup inside `text`** (rendered, use it for emphasis): wrap a word in
`*asterisks*` for brand-accent text, `~tildes~` for underline, or `==double equals==`
for a rounded brand-accent background pill with contrast-safe text. Use `/` as an
explicit line break, e.g. `"Built for ==builders== / shipped in a weekend"`.
Markup markers are not spoken if the line is ever narrated — prefer separate
narration text anyway. For `typewriter`, set `cursorStyle` (`bar` · `block` · `underscore`)
and optional `cursorColor` hex.

**`metric`** — a number that counts up: `metricValue` (≤32) **as displayed**,
e.g. `"$100,000+"`, `"51M+"`, `"98%"`, `"3.2×"`; `metricLabel` (≤80);
`countUp` bool [true]; `rollStyle`: `linear` [default] or `slotBlur`. Use `metric`, not plain text, for hero numbers.

**`widget`** — `widgetKind` (below), `widgetTitle`, `widgetData`:
`{ primaryText, secondaryText, items: string[≤12], values: number[≤16] }`.
Kinds: `TimelineKeyframes` `DualRailEasing` `StaggerBars` `JitterGrid`
`OdometerStat` (rolling digit stat) `CountdownTimer` (**`values: [days, hours, minutes, seconds]`**, ticks down live) `BeforeAfterWipe` `ProcessFlow` `LockSecurity`
`ChatSequence` (`items` = messages) `FocusSpotlight` `ToggleChoice`
`BarGrowth` (`items` labels + `values` 0–100) `SparklineTrend` (`values`)
`CodeDiffWindow` `BentoRevealGrid` `LayeredStackFan` `DeviceFrameCard`
`DonutRingChart` (`values` = non-negative segment sizes, normalized to shares; `items` = segment labels; `primaryText` = centre value) `CandlestickChart` (`values` = flat OHLC groups `[open,high,low,close,…]`, up to 16 candles; impossible candles are skipped) `TabIndicator` (`items` = tabs; optional `values` = start seconds per tab) `NotificationToast` (`primaryText` title, `secondaryText` delta, `items[0]` caption)
`PromptSearchBar` `CodeCollabWindow` `BrowserFrame` `ComposerPromptCard` (expanding composer prompt: attachment slot, typed prompt, thread items, mic + send; intrinsic hug height; see §5d)
`none`. Optional style props: `widgetCornerRadius` (`0–48`), `widgetPadding` (`4–32`), `widgetBgColor` / `widgetBorderColor` (`#hex`), `widgetBorderOpacity` (`0–1`), `widgetAreaFill` (bool for `SparklineTrend`), `widgetArcSpanDeg` (`90–360` for `DonutRingChart`). Legacy 3D widget presets are retired and rejected by import; do not author them.
Beat-level legacy `cardWidget` exists; prefer a real `widget` layer.

**`shape`** — `shapeKind`: `pillLine` `circleOrb` `frameBox` `arrowRight`
`crosshair` `highlightBlock` (marker bar behind a headline) `particleBurst` (with `particleConfig` — see §10; also available as the separate layer-level `particleBurst` object in §3 common fields); `fillMode`: `solid` `outline` `glass`.

**`vector`** — editable SVG artwork. `vectorPrimitive`:
`path` `line` `rectangle` `roundedRectangle` `circle` `ellipse` `triangle`
`polygon` `star` `arc` `ring` `spiral` `wave` `blob` `heart` `speechBubble`
`pie` `capsule` `diamond` `trapezoid` `parallelogram` `chevron` `cross`
`cloud` `superellipse` `arrow`.
Paint: `vectorFill` / `vectorStroke` = `{ kind: "none"|"solid"|"linearGradient"|"radialGradient"|"conicGradient"|"meshGradient", color, secondaryColor, angleDeg, opacity, stops: [{offset, color, opacity}] }` — colours are CSS colours (hex), never URLs.
Geometry: `vectorViewBox` `"0 0 100 100"`, `vectorPathData` (for `path`, valid SVG path ≤24000 chars), `vectorCornerRadius` (schema accepts 0–50; rounded-rectangle path uses viewBox units and caps at 35, while `capsule` uses its fixed 35-unit radius), `vectorPoints` (star/polygon), `vectorInnerRadius`, `vectorArcStart/End`, `vectorTurns`, `vectorWaves`, `vectorAmplitude`, `vectorStrokeWidth` 0..24 (0 hides stroke; validator ceiling is 1,000,000 for transformed SVG), `vectorNonScalingStroke` (optional boolean; preserves authored stroke width), `vectorDashArray`, `vectorTrimStart/End` + `vectorTrimAnimated` (draw-on; explicit dashes are retained when the trim reveals only part of a path), `vectorRepeaterCopies` (+ rotation/scale/opacity-end), `vectorRoughness`, `vectorSeed`.

Vector sizing and corner radius:
- For Canvas export, the vector's untransformed width comes from `widthPct` of stage width. Its height is approximately `widthPx × (viewBoxHeight / viewBoxWidth) × heightScale`, before layer scale/rotation. Other layer kinds use their own sizing rules; `heightScale` is not a universal width-to-height formula. Keep it within the schema range 0.1–3 and check the actual aspect ratio and export.
- `vectorCornerRadius` is geometry/viewBox space, **not** a percentage of the rendered pixel box or its shorter side. A non-1 `heightScale` can stretch rounded corners vertically. Use a modest value for device frames; values near 30–35 make a strongly rounded rectangle, and values above 35 do not enlarge the rounded-rectangle path. For pills, use `capsule` or a rounded rectangle at its effective maximum, then preview it with the final `heightScale`.

Native `svg` input is bounded and compiled into editable grouped vector layers (paths/rect/circle/ellipse/line/polyline/polygon and `g` transforms); styles, paint, opacity and group transforms are preserved. Nested transforms accumulate for stroke width (geometric mean for nonuniform scale); `vector-effect="non-scaling-stroke"` preserves the authored width in Stage and export. The public `vectorMacro` set is `exactRoundedCard` (`w`, `h`, `radius`), `radialTicks` (`count`, `majorEvery`, `innerR`, `outerR`, optional `viewBoxSize`), and `nodeConnectorArc` (`fromX`, `fromY`, `toX`, `toY`, `curveHeight`). Tick radii are ordered and fitted proportionally inside the viewBox (including rectangular viewBoxes); minor ticks stay visible even when radii coincide. The first tick is major; later major ticks use `majorEvery`. The root retains its stable ID; additional contours receive IDs prefixed with it. Editing that root prunes only stale generated same-group children; other artwork and locked contours are protected. An owner-approved replacement may replace artwork, but a nonempty complete set is required when saved artwork exists.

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
Living 2.5D ink + anchors (v0.16.0, additive — absent fields render byte-identical legacy artwork):
- **Custom anchors:** every 2D layer accepts `anchorX` / `anchorY` (−1..2, default 0.5 = legacy centre pivot). The authored `x/y` is the anchor point; rotation/scale/rot3d pivot around it identically in Stage, the showcase player and MP4 export.
- **Stroke profiles:** `vectorStrokeProfile` on vector layers: `{ kind: "uniform"|"taperBoth"|"taperStart"|"taperEnd"|"calligraphic"|"pressureCurve", minWidthRatio [0.08], maxWidthRatio 0.1–4 [1], taperPower [1.2], nibAngleDeg [35], pressureStops: [{ t, widthRatio }] (2–24, Fritsch–Carlson monotone), samplesPerSegment [12], miterLimitRatio [2.5], trimRemapPressure [true] }`. Arc-length ribbon expansion with round caps; absent stacks over the legacy `strokeTaper` untouched. Deterministic (seeded hash cache, budget halving) — Stage ≡ Export.
- **Vector brushes:** `vectorBrush { kind: "cleanInk"|"dryCharcoal"|"softAirbrush"|"risographEdge", grainAmount 0–1 [0.35], grainScale 0.5–8 [2], edgeFeatherPx 0–12 [0], grainSeed int 0..999999 [1], boilFps 0–24 [0] }` — seeded lattice-grain pixel pass (Canvas2D/export exact; SVG filter approximation on Stage), scrub-exact per (grainSeed, boilFps, timeSec). Absent/`cleanInk` = no pass, byte-identical legacy.
- **Mesh-gradient paint:** `vectorFill`/`vectorStroke` with `kind: "meshGradient"` + `meshGradient: { cols, rows (2–6), nodes (=== cols×rows, { u, v, color, opacity }), colorSpace: "oklab"|"srgb", interpolation: "bicubic"|"bilinear" }` — Coons patch evaluated identically on GPU (pooled WebGL2) and CPU fallback.
- **2.5D camera:** see §2.2 (`camera2dParallax` + `dof2d` with per-stop `focusZ` rack focus; layer `parallaxWeight`/`dofExempt` in §3 common fields).

**`rig2d`** — deformable 2D mesh skinning (v0.16.1, Pack v1.1). A layer `{ kind: "rig2d", meshRig2d: { viewBox: [w, h], params: [{ id, label?, min: −1000..1000, defaultValue, max }], warpDeformers?, rotationDeformers?, parts: [...], physics2d?, faceRig?, posePresets? } }` or via Pack `assetRef: "<packId>/rig2d/<id>"` (hydrated inline at import; store only `assetOverrides: { pose?, colorSlots?, rig2dParamValues? }` per beat).
- **Parts:** `{ id, sourceKind: "vectorPaths"|"imageUrl", vectorLayers? (≤16, pathData ≤24000, fill/stroke paints incl. strokeProfile/brush/blur), imageUrl?, bounds: [x,y,w,h], drawOrder −240..240, deformerId?, clipMaskPartIds? (≤4, intersected; invertClipMask), visibilityRanges? (≤4: { paramId, min?, max?, maxInclusive [true], feather 0..0.5 [0 = razor cel snap] }), meshSubdivision 2–16 [6], blendMode: "normal"|"multiply"|"screen"|"overlay"|"add", opacity, colorSlot?, textureSizePx 64–2048 [512], zOffset −40..40 }`. Visibility ranges are inclusive at `min`, exclusive (or inclusive) at `max` — blink cel swap: open eye `max: 0.82, maxInclusive: false`, closed lash `min: 0.82`.
- **Warp deformers:** `{ id, parentDeformerId?, cols/rows 2–6 [3], bounds, paramIds (1–3), keyforms (2–27) { paramValues, controlPoints (flat, === cols×rows×2), opacityMul?, drawOrderOffset? } }` — multilinear over complete keyform corners, inverse-distance blend otherwise; Catmull-Rom tensor surface.
- **Rotation deformers:** `{ id, parentDeformerId?, pivot: [x, y], paramIds (1–2), keyforms (2–9) { paramValues, angleDeg, dx, dy, scaleX, scaleY } }` — chains walk part → parents bottom-up.
- **Physics2d chains (rig namespace — distinct from the ballistic layer `physics2d`):** `{ id, preRollSec 0–3 [0.5], inputs (1–4) { paramId, weight −2..2, kind: "position"|"angle" }, pendulums (1–4) { length 0.1–10, stiffness 1–200 [36], damping 0.05–0.99 [0.84], mass 0.1–10, maxAngleDeg 1–90 [24] }, wind? { amplitude, frequencyHz, gustSeed }, outputs (1–4) { pendulumIndex, targetParamId, scale −4..4 } }`. Fixed 60 Hz integration warm-started at −preRollSec with 0.5 s checkpoints: scrubbing is bit-identical to playback (diff === 0.0); seeded 2-octave value-noise wind.
- **Face auto-binding:** layer `faceRig` (wordTimings/mouthCues/blinkSeed/blinkIntervalSec/visemeMode) routes deterministic viseme + seeded blink tracks onto rig params via `meshRig2d.faceRig.paramMap` (defaults mouthOpen/mouthForm/eyeBlinkL/eyeBlinkR). Blink is a hard cel (0/1) so ≥0.82 visibility swaps snap with zero ghosting — identical in Stage, export and CLI.
- **Per-layer drive:** `rig2dParamValues` (record), `rig2dParamKeyframes` ({ id, timeSec, paramId, value, easing — `step` snaps with zero bleed }), `rig2dParamModifiers` (≤32: { id (required), kind: "oscillate"|"pulse"|"drift", paramId, amplitude [1], frequencyHz [0.5], phaseDeg [0], seed [1] }). All layers respect the scrub-exact `(doc, beatId, timeSec)` contract — zero Math.random/Date.now.
- **Rendering:** parts bake to premultiplied textures (≤2048px, LRU by content hash), stencil clip masks (alpha > 0.05), stable draw-order sort, overlay via ping-pong composite; ONE pooled WebGL2 context app-wide (≤2 total) with Canvas2D reference fallback — Stage ≡ Export.

Connected-component tracing (opt-in, default stays merged): Vector Trace Engine v2 (`traceImageToVectors`) emits one merged path per color unless connected-components mode splits each color into its regions (2–16 vector layers, area-ordered, specks dropped, each path within the 23,000-char / 1,900-node auto-budgets). Trace mode `semantic25d` (v0.16.2) layers semantic bands on the celArt segmentation: backdrop group at low z, subject regions with a fitted 3×3/4×4 OKLab mesh-gradient fill, and dark ink barriers (mean luma < 0.08) hoisted to the top z with a medial-axis stroke-width estimate.
Vector booleans + Sheet3D relief: `vector:union|subtract|intersect|exclude` fuse selected vectors (also toolbar buttons in Vector Studio); the `liftVectorsToSheet3d` studio operation lifts 1–16 vector layers into `Sheet3D` relief `model3d` layers directly above their sources on the same beat (options `hideSource` default true, `extrudeDepth` 0–2 default 0, `material3d` default `fresnelGlass`; sources hidden, never deleted).

### 3.3 `vectorModifiers[]` — exact JSON schema (copy-pasteable)

Ordered non-destructive stack on `kind:"vector"` layers. Discriminator field is **`kind`** (not `type`). Every modifier requires `id` (string 1-120); `enabled` defaults `true`. Only fields listed for that `kind` have any effect; unknown keys are rejected by the validator - author exactly these keys.

```json
{
  "vectorModifiers": [
    { "id": "m1", "kind": "liveBoolean", "operation": "union", "operandPathData": "M 60 10 L 90 50 L 30 50 Z", "operandX": 50, "operandY": 50, "operandScale": 1 },
    { "id": "m2", "kind": "mirror", "axis": "x" },
    { "id": "m3", "kind": "roundCorners", "radius": 6 },
    { "id": "m4", "kind": "offsetPath", "distance": 3 },
    { "id": "m5", "kind": "sketchBoil", "boilFps": 8, "amount": 1.2, "seed": 7 },
    { "id": "m6", "kind": "liveBlend", "targetPathData": "M 10 90 C 30 10 70 10 90 90 Z", "targetFill": { "kind": "solid", "color": "#FF7A18" }, "steps": 12 },
    { "id": "m7", "kind": "copyToPoints", "stamp": "dot", "copyMode": "curve", "count": 24, "spacing": 1, "jitter": 0.2 },
    { "id": "m8", "kind": "envelopeWarp", "warpMode": "wave", "warpAmplitude": 0.3, "warpPeriods": 2 }
  ]
}
```

| `kind` | Fields (all optional except `id`+`kind`; defaults shown) |
|---|---|
| `liveBoolean` | `operation`: `union`/`subtract`/`intersect`/`exclude` [`union`]; `operandPathData` (SVG path, max 24000 chars); `operandX` -100..200 [50]; `operandY` -100..200 [50]; `operandScale` 0.05..8 [1] |
| `mirror` | `axis`: `x`/`y`/`radial` [`x`] - flip about viewBox centre; `radial` doubles with a 180-degree turn |
| `roundCorners` | `radius` 0..50 [4] (viewBox units) |
| `offsetPath` | `distance` -100..100 [3] (viewBox units; negative = inward) |
| `sketchBoil` | `boilFps` 1..24 [8]; `amount` 0..20 [1.2]; `seed` int 0..999999 [1] - deterministic stepped displacement |
| `liveBlend` | `targetPathData`; `targetFill` (paint object, section 3.2, or a legacy hex string); `steps` int 4..80 [12] ghost paths, OKLab fill ramp base to target |
| `copyToPoints` | `stamp`: `tick`/`arrow`/`dot`/`diamond` [`tick`]; `copyMode`: `curve`/`grid` [`curve`]; `count` int 2..256 [12]; `spacing` 0.25..4 [1]; `jitter` 0..1 [0.2] (seeded, deterministic) |
| `envelopeWarp` | `warpMode`: `arc`/`flag`/`wave`/`perspectiveQuad` [`arc`]; `warpAmplitude` 0..1 [0.3]; `warpPeriods` int 1..8 [2] |

Related vector fields (exact):
- `vectorMaskMode`: `none` (default), `clip`, `alpha`, `luminance`, `inverted`; with `vectorClipPathData` (SVG path), `vectorMaskPaint` (paint object), `vectorMaskOpacity` 0..1.
- Gradient paints: `vectorFill`/`vectorStroke` accept `colorSpace: "srgb"|"oklab"` (default `srgb`); `oklab` interpolates stops perceptually. Paint shape: `{ kind: "none"|"solid"|"linearGradient"|"radialGradient"|"conicGradient"|"meshGradient", color, secondaryColor, angleDeg, opacity, stops: [{offset, color, opacity}] }`.

**`logo`** — `logoDataUrl` (data URL only — **never invent one**; if the human
has not supplied a logo file, author the layer with `logoCaption` as a named
slot, e.g. name `"LOGO SLOT — replace me"`, `logoCaption: "Drop logo in + Add"`,
and tell the human which beat holds the slot), `logoAspectRatio` 0.05–20,
`logoCaption` (≤80).

**`model3d`** supports these bounded assemblies:

- `assembly3d: "ParametricScript3D"` (v0.14): `parametricScript3d` (string ≤40,000) holds a
  compact one-expr-per-line script compiled by the parametric kernel (Worker + manifold WASM):
  constructors `box/cyl/sphere/torus/gear/thread/revolve/extrude2d/loft/sweep/deform`,
  combinators `add/cut/intersect/join/mirror/group(path, members, pivot)/inst`, part ops
  `move/rot/scale/bevel/shell/smooth/mat`, `def f(...) = …` functions, `_${name}`-private
  variables (no `var`/`let`, no `id` argument), ternaries and `#` comments — exact grammar,
  argument order and a verified 15-line example: §3.2b below. Named parts become GLB nodes
  usable by `glbNodeOverrides` (explode/spin/coupling); the assembly is fitted uniformly to
  max-extent 1 and centered. Pre-flight validation runs before render and reports `near_miss`
  (gap below tolerance), `missed_cut` (boolean that removed nothing) and `open_at`
  (non-watertight boundary) — resolve warnings before a Vision Critic pass. The layer JSON
  key is `pbr` (TypeScript type `PbrOverrides`; never `pbrOverrides` in JSON) and adds
  zero-texture material control: `preset` (**24**: Gulbrandsen conductors steel/chrome/gold/
  brass/copper/aluminum/brushed_steel, Beer's-Law `glass`/`water` via `depth`, wood/oak/
  walnut/marble/concrete/fabric/alpine/windows/neon/ceramic/plastic/rubber, plus the
  Wave 3A faceted-gem presets `gemstone` `ruby` `sapphire` — IOR 1.77, clearcoat 1,
  transmission 0.9, Beer's-Law attenuation depth 0.02, linear-sRGB body colour),
  `pattern` (12 procedural GLSL patterns), realism
  `wear`/`dirt`/`roughVar`/`brush`/`plank`/`bump`/`patternScale`/`color2`; `envPreset:
  "physicalSky"` installs a Rayleigh/Mie sky + studio rig. Stage and export share one
  material path, so Storyboard PNG/MP4 match the Stage render exactly.
- `assembly3d: "Primitive3D"`: `primitiveShape` = `roundedCube` `sphere`
  `cylinder` `coin` `torus` `torusKnot` `capsule` `plane` `phone`; `primitiveColor` and
  `emissiveColor` are `#RRGGBB`; `material3d` = `pixarSoftClay`
  `glossyVinylToy` `brushedMetal` `frostedGlass` `fresnelGlass` (translucent rim-lit glass with `depthWrite: false`) `mattePaperCraft` `foliageSSS` (backlit leaves and petals; an approximation, not subsurface scattering);
  `bevelRadius` 0–0.6, `emissiveIntensity` 0–2, `transmission` 0–1, `tipFade` 0–1 (used by `fresnelGlass` to fade alpha toward `UV.y = 1`), `tubeTaper` 0–1 (smoothly tapers `Tube3D` radius toward the tip).
- `deform3d` (`Primitive3D`, `Extrude3D`, `Lathe3D`, `Tube3D`, `CSG3D`, `Group3D` parts, optional): `bend` `cup` `twist` `windStrength` `radialPulse` `travelingWave` 0–1, `windSpeed` 0.2–3, `phaseOffset` (−6.28…6.28 rad),
  `anchor` `bottom` `top` `left` `right`. The anchored edge stays still; deform turns toon ink off.
- `assembly3d: "Group3D"` + `parts3d` (1–256 parts since v0.15.02) + optional `partTemplates3d` (`{ <templateId>: { kind, tubePoints / latheProfile / ..., material3d, primitiveColor, deform3d, ... } }`): builds a multi-part 3D assembly in one shared 3D coordinate space (so `Lathe3D`, `Tube3D`, `Primitive3D`, `Extrude3D`, and `CSG3D` parts attach cleanly at exact `[x, y, z]` positions without per-part re-centering; `rotation` is in degrees `[rx, ry, rz]`, `kind` is inferred from geometry fields if omitted, and parts inherit the layer's `material3d`, `tipFade`, and `deform3d` when omitted). A part can set `templateId` to inherit geometry/material/deform from `partTemplates3d`, `radialArray: { count 2–48, radius, phaseStep, yOffset?, tiltOutDeg?, jitterSeed? }` to spawn radially arranged phase-staggered instances around Y (keep `position: [0, y, 0]` centered), and `oscillate: { ampY?, ampScale?, speed?, phaseOffset? }` for cyclic surge/pulse motion. Each part also supports `id`, optional `parentPartId`, `opacity`, `tipFade`, `renderOrder` (`-10..50`), `doubleSided`, `scale` `[x, y, z]` each 0.01..1000 since v0.15.02 (a 20 m plaza slab is scale ≈11.9 on the 1.68 base; tiny positive values heal up to the 0.01 floor on import), and `pointWeight` (`0..1`, optional minimum fraction of a Group3D swarm budget; floors are clamped and normalized when their sum exceeds 1). `kind` also supports `Sheet3D`, `Text3D` (part fields `text3dString`, `text3dFontFamily`, `text3dFontSize`, `text3dFontWeight`, `text3dLetterSpacingEm`, `text3dFontStyle`) and `Pivot3D`. Macro 3D (v0.13.5) part fields: `explode: { offset: [x, y, z] (each −6…6), rotDeg −360…360, scaleMul 0.1…3, startPct 0…0.95, endPct 0.05…1 (start < end; an `endPct` just below 0.05 that still follows `startPct` heals up to 0.05 on import), easing }` exploded-assembly motion driven by the layer's `explodeProgress`; part-level `motionKeyframes` (`{ id, timeSec, channel, value, easing }` with channels `posX` `posY` `posZ` `rotX` `rotY` `rotZ` `scale` `opacity` `spinSpeed`, values bounded per channel, times within the beat); and gear coupling `coupledToPartId` (must name a sibling part; missing → document rejected) + `gearRatio` (−32…32, default 1) + `couplingAxis` (`"x"` `"y"` `"z"`, default `"y"`) — a child's rotation is driven by its parent's keyframes × ratio and recouples exactly to the authored pose. The entire assembly is fitted uniformly on `stageNormalized` beats; on `worldMeters` beats the fit is skipped entirely — authored coordinates are metres verbatim (v0.15.02, §14.3). Parts may also set `collider: "solid"|"floor"` + `colliderPaddingM` 0–2 (v0.15.0, §14.3); alternatively a `model3d` layer sets `collider` for its whole assembly.
- `faceDecals` is an object with at most six keys from `front` `back` `left`
  `right` `top` `bottom`. Each decal has `kind`: `text` `icon` or `path`;
  text is non-empty and ≤40 characters, icon slugs are limited to
  `lucide:send` `lucide:check` `lucide:trending-up` `lucide:sparkles`
  `lucide:arrow-right` `brand:solana` `brand:ethereum` `brand:usdc`, and path
  data must be a valid SVG path ≤24,000 characters. `color` and optional
  `backgroundColor` use six-digit hex; `scale` is 0.1–0.9.
- `assembly3d: "VoxelSwarm3D"`: `particleCount` integer 1–100,000 (default 96; `particleTier: "standard"` default caps at 300; `"massive"` allows 100,000). `particleShape3d`: `cube` (default), `sphere`, `coin`, `dot` (`dot` renders circular-SDF `THREE.Points`); `particleSize` 0.004–0.15 (default 0.025); `particlePalette`: 1–8 hex colors (default `#84CC16`, `#8B5CF6`).
  `swarmFormation`: `wave` (default), `vortex`, `grid`, `sphere`, `explode`, `coalesceToTarget`, `physicsSettle`, `spiral`, `lissajous`. `formationProgress` 0–1 (default 0) can be keyframed; `coalesceToTarget` interpolates from the wave to the selected target, so use `formationProgress: 1` to show a static source geometry or animate 0→1 to reveal it. Other formations use their own procedural source positions.
  `swarmSource`: `primitive` (default), `Extrude3D`, `Sheet3D`, `Lathe3D`, `Tube3D`, `CSG3D`, `Text3D`, `Group3D`, `earthContinents`. `primitive` uses `swarmTargetShape` (not `primitiveShape`): `roundedCube` (default), `sphere`, `cylinder`, `coin`, `torus`, `torusKnot`, `capsule`, `plane`, `phone`. Supply `geometryPathData` for Extrude/Sheet, `latheProfile` for Lathe, `tubePoints` for Tube, `csgOperation`/base/tool for CSG, `text3dString` (or `text`) for Text, and `parts3d` for Group; these fields are siblings of `swarmSource`. For a Group swarm, each part may set `pointWeight` 0–1 (optional minimum budget fraction; floors are clamped/normalized).
  `pointSamplingMode`: `auto` (default), `lattice`, `poisson`, `random`. `auto` is lattice for spherical/`earthContinents`, primitive analytical targets except torusKnot, and Lathe/Tube; it is Poisson for Extrude/Sheet/CSG/Text/Group and torusKnot. `vectorSeed` integer 0–999999 (default 1; swarm seed 0 uses the legacy 1).
  Dot material: `pointOpacity` 0–1 (default 1), `pointFresnelBoost` 0–2 (default 0.35), `edgeEmphasis` 0–1 (default 0), `depthFade` 0–1 (default 0), `backfaceOpacity` 0–1 (default 1), `earthSilhouetteDots` boolean (default false). `colorGradient` optional `{ stops: [2–5 hex colors], axis: "y"|"x"|"z"|"diagonal"|"normal" }` (axis default `diagonal`) produces a continuous 3D dot gradient; without it, dot colors cycle through `particlePalette`. See §9 for the full optical and masked-sphere rules.
- `assembly3d: "Extrude3D"`: `geometryPathData` (required; closed SVG path data ≤24,000 characters, or a safe static `<svg>` containing path/contour elements), `extrudeDepth` 0–2 (default 0.25), `geometrySegments` 8–128 (default 32). Contours are recursively classified across the entire SVG: nesting alternates solid/hole/solid, independent islands stay separate, and winding order does not change topology. The SVG y-axis is flipped so the artwork reads upright; oversized design coordinates normalize to the shared 1.6 frame before depth/bevel, keeping walls uniform across islands. The result is centred and fitted to 1.6.
- `assembly3d: "Lathe3D"`: `latheProfile` (required; 2–64 points `{ r: 0–1, y: -1…1 }`, bottom to top, radius must be non-negative), `geometrySegments` 8–128. Fit size as for Extrude3D.
- `assembly3d: "Tube3D"`: `tubePoints` (required; 2–128 points `{ x, y, z }` in −3…3). Adjacent points must be distinct except an explicit final repeat of the first point (at least three unique controls), which closes the spline and joins the tube seam. `tubeRadius` 0.005–0.3 (default 0.06), `geometrySegments` 8–128. The tube follows a centripetal spline through the points.
- `assembly3d: "Text3D"`: bounded procedural extruded type, distinct from retired `Text3DMonument`. Top-level fields are `text3dString` (≤48; falls back to `text`), `text3dFontFamily` (≤120), and `text3dFontSize` (16–400, default 120); `fontWeight`/`fontAxisWeight`, `letterSpacingEm` and `fontStyleOverride` are shared top-level style fields. `text3dFontWeight`, `text3dLetterSpacingEm` and `text3dFontStyle` are Group3D part fields, not top-level aliases.
- `assembly3d: "CSG3D"`: a boolean of two fixed base and tool shapes (`box`, `sphere`, `cylinder`, `torus`). `csgOperation` is `union`, `subtract` or `intersect`. Base and tool shapes are `csgBaseShape` and `csgToolShape`. `csgToolOffset` is three values, each ±0.6, and `csgToolScale` is 0.2–1.2. An empty result is rejected at render time with `userData.geometryError`; it is never replaced by a fallback shape.
- `frameId` (optional string on `Extrude3D`, `Lathe3D`, `Tube3D`, `CSG3D`): layers in the same beat sharing one `frameId` are centred and scaled together from their union bounds so multi-part 3D assemblies keep their relative placement.
- Parametric geometry is bounded: at most 60,000 vertices, 24 extrude sub-shapes and 384 tube segments. Over-budget or invalid input is rejected when the document is parsed; it is never silently simplified. The surface uses `material3d`, `primitiveColor`, `emissive*`, `transmission` and `castShadow3d`. `bevelRadius` and `faceDecals` apply to `Primitive3D` only.
- Auto-layout (optional): a container layer carries `autoLayout` and children name it with `layoutParentId` in the same beat; the container is the source of truth. Use `containerCoordinates: "local"` with `parentLayerId` to author nested positions; legacy parent links remain stage-global. Canonical weighted layout, padding, margins and per-axis sizing are in §5d.
- `splinePath3dPoints` (optional, 2–32 points `{ x, y, z }` with x/z −500…500 and y −100…100 since v0.15.02; legacy stage-normalized authoring sat inside −3…3) with `splinePath3dDurationSec` (0.5–30, default 4): the object rides a centripetal Catmull-Rom curve in its own 3D frame. Progress is layer-local time over the duration, then it holds at the last point. It works on procedural 3D layers only (`Primitive3D`, `VoxelSwarm3D`, `Group3D` or a parametric geometry mode) — including Pack `assetRef` `model3d` layers and `thingInstance` layers, which omit `assembly3d` entirely (hydration supplies the geometry); on any other layer (e.g. `CustomGlb`, `Scene3D`, `ShaderStage3D`, or a 2D kind) it is rejected. Since v0.15.01 one shared gate (`isProceduralOrReferencedModel3d`) covers this field plus `splinePath3dOrient`, `walkDriver3d`, `actorCollision`, `worldPosition`, `worldScaleMeters`, `groundSnap`, `groundOffsetM`, `collider` and `colliderPaddingM`. It is separate from `camera.splinePoints`, which moves the camera. Since v0.15.03, on `worldMeters` beats these points are **unscaled world metres**: they are offset by the layer's `worldPosition` only and are never multiplied by `worldScaleMeters` (or the derived uniform scale `s = worldScaleMeters / authoredHeight`), in both the renderer and the 60 Hz collision solver — a `worldScaleMeters: 1.25` actor authored 2.90 units tall (`s ≈ 0.4311`) starts at exactly the first authored point and walks true metres (arc length included). On `stageNormalized` beats the legacy scaled-local behaviour is unchanged. See §14.3.
- `materialGraph` (optional, any procedural 3D layer): a strict allow-list with two named nodes only. `emissive` `{ color hex, peak 0–2, rate: half|beat|bar }` pulses from 0 to `peak` on the musical grid (`audio.bpm`; `beat` = one pulse per beat, `half` = every two beats, `bar` = every four beats, peaking on the downbeat). `roughness` `{ base 0–1, depth 0–0.5, rate }` swings around `base`. Any other key is rejected. Presets without `materialGraph` render exactly as before.
- `swarmFormation: "physicsSettle"`: particles start on a bounded grid and settle under a Rapier rigid-body bake (2–300 particles, 2.4 s, fixed seed). The bake is computed once per particle count and seed, then cached. Playback only samples it and never steps physics, so Stage and export read the same data. A floor guard lifts any particle that reaches the floor surface, so the result is bounded, not a converged simulation. Use `wave` for the simpler, unsimulated formation.
- Frame snapshot (tool and agent use only, not a file format): `frameSnapshotTelemetry(doc, beatIndex)` returns each layer's estimated box, whether it is off stage, and any safe-zone violations. It uses geometry only and does not capture pixels.
- `assembly3d: "CustomGlb"` requires a real self-contained model uploaded by
  the human. Never invent GLB data. The editor can position, orient and animate
  an uploaded model with normal layer transforms, `rot3dX`/`rot3dY`, `spinSpeed`
  and `castShadow3d`. Arbitrary AI-authored mesh payloads and generic 3D
  duplicators are not supported. The `threeWorld` background family and rig
  anchors are separate supported 3D systems.
- **Deterministic GLB clips + named sub-mesh overrides (v0.13.6):** CustomGlb
  layers accept `glbClipName` / `glbClipIndex` (0-based; default `animations[0]`),
  `glbClipProgress` (0–1, keyframeable channel), `glbClipMode`
  (`"keyframed" | "playOnce" | "loop" | "pingPong"`; default `keyframed` when a
  progress value exists, else `loop`) and `glbClipSpeed` (−4…4, default 1 —
  drives the time-based modes; keyframed progress is authoritative). Clips are
  seeked with absolute mixer time, never delta-accumulated, so forward scrub,
  reverse recoupling (progress 1→0), Storyboard PNG and MP4 export are
  frame-exact. `glbNodeOverrides` (max 64 entries) exposes named sub-meshes:
  `{ nodeName, explode?: PartExplodeConfig, spinAxis?: x|y|z, spinSpeed? −8…8,
  coupledToPartId? + gearRatio −32…32 (must name a sibling override entry),
  oscillate? (Group3D 6-DOF schema), motionKeyframes? (per-node posX posY posZ
  rotX rotY rotZ scale opacity spinSpeed), visible?, opacity? 0…1, pbr?
  (advanced PbrOverride incl. anisotropy/ior/thickness/dispersion) }`. Each
  node's rest position/quaternion/scale is cached once; every frame recomputes
  `rest + oscillate + explode + keyframes` with zero cumulative drift, and the
  model's normalization stays fixed from the rest pose (exploding never
  rescales or shifts the model). Every GLB `nodeName` is a valid
  `camera.lookAtTarget` / `focusTarget` `partId`.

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
  "swarmFormation": "coalesceToTarget", "swarmSource": "primitive", "swarmTargetShape": "coin",
  "formationProgress": 0,
  "motionKeyframes": [
    { "id": "form-start", "timeSec": 0, "channel": "formationProgress", "value": 0, "easing": "linear" },
    { "id": "form-end", "timeSec": 2, "channel": "formationProgress", "value": 1, "easing": "easeInOut" }
  ] }
```

### 3.2b ParametricScript3D — exact grammar & signatures

Live truth = `src/parametric/parse.ts` + `src/parametric/eval.ts` + the
`phase4Wave2ParametricParse/Eval/Generators/KernelPrimitives/Ops` suites (v0.14.1+). One
statement per logical line; `#` starts a comment; a leading `|` or an open bracket/paren
continues the previous logical line. There is **no `var`/`let`** and **no `id` first
argument** — constructors take geometry positionals only.

**Line syntax**

| Form | Exact syntax | Notes |
|---|---|---|
| Assignment | `name = expr` / `_name = expr` | `_`-prefix = private: never exported as a GLB node |
| Function | `def f(a, b = 0) = expr` | body is one pipeline expression |
| Pipe | `expr \| f(a) \| g(b)` | the piped value becomes the FIRST positional argument |
| Call args | positionals first, then `kw=value` | e.g. `bevel("top_rim", 0.05, segs=2)` |
| Numbers | `12` `0.5` `1e-3` + units `mm cm dm m` (length) / `deg rad` (angle) | `units("mm")` scales bare length literals (never counts) |
| Strings / bools / tuples | `"steel"` `true` `(x, y, z)` | tuples are vectors/points |
| Lists / comprehension | `[a, b]`, `[p for i in range(4) for p in pts if i > 0]` | multiple `for` clauses flatten |
| Logic / math | `x if c else y` · `and or not` · `< > <= >= == !=` · `+ - * / %` · `**` · unary `-` | precedence low → high exactly as listed |

**Transforms, booleans & assembly** (piped form — the target part is always the first,
piped, argument)

| Call | Signature | Notes |
|---|---|---|
| `move` / `translate` | `move(x = 0, y = 0, z = 0)` or `move((x, y, z))` | e.g. `part \| move(1, 0, 0)` |
| `rot` / `rotate` | `rot(rx = 0, ry = 0, rz = 0, origin = null)` | degrees; `origin=(x, y, z)` pivots about a point |
| `scale` | `scale(s)` uniform · `scale(sx, sy, sz)` non-uniform | components must be > 1e-9 |
| `mirror` | `mirror("x" \| "y" \| "z")` | unions the part with its reflection |
| `bevel` / `chamfer` / `fillet` | `bevel(selector = "all", w = 0.1, segs = 1)` (fillet default `segs = 4`) | selector ∈ `sharp all convex concave vertical horizontal top top_rim bottom bottom_rim outer_rim rims rim` |
| `add` / `cut` / `intersect` | `cut(tool)` — aliases `union`, `subtract`/`difference` | `at=` / `rot=` / `z0=` place the TOOL; a non-touching tool is a `missed_cut` warning, not an error |
| `join` | `join(a, b, …)` variadic | mesh concatenation, no boolean |
| `group` | `group(path, members, pivot = null)` | `group("drive", ["drive1","drive2"], pivot=(0,0,0.75))` → GLB node tree |
| `inst` | `inst(source, at, rot = null, scale = null, name = "")` | `at` = one point or list ≤ 256; copies become `name_0…` (default name = source variable, `_` stripped); `rot`/`scale` accept a triple or a per-copy list |
| `mat` | `mat(name?, …kwargs)` | kwargs `color=(r, g, b)` `metallic` `roughness` `shader` `emission` … |

**Constructors** (positional order; aliases in parentheses; `P` = also accepts placement
kwargs `z0=`, `rot=(rx, ry, rz)`, `at=(x, y, z)`)

| Call | Signature | Constraints |
|---|---|---|
| `box` (`cube`) P | `box(sx, sy = sx, sz = sy)` | all > 0 |
| `cyl` P | `cyl(r = 0.5, h = 1, segs = 32, axis = "z")` | r, h > 0; axis `x`/`y`/`z`; segs 3–4096 |
| `sphere` (`uvsphere`) P | `sphere(r = 0.5, segs = 32, rings = max(segs/2, 12))` | r > 0; segs 4–4096; rings 3–2048 |
| `torus` P | `torus(R = 1, r = 0.25, segs = 32, rings = max(segs/2, 12))` | R, r > 0 |
| `gear` P | `gear(teeth, module = 1, h = 1, pressure_angle = 20, bore = 0)` — aliases `m`, `height`, `pa` | teeth integer 4–200; pa 5–45°; `0 ≤ bore < root radius` |
| `thread` (`helix`) P — gate-checklist "threadedBolt" | `thread(r_minor, r_major = 1.15·r_minor, pitch = 0.3·r_minor, turns = 4, segs = 28)` — aliases `r_min`/`r`, `r_out`/`r1`, `p`, `n`, `segments` | `r_major > r_minor`; pitch > 0; turns > 0.25; starts at z = 0 (height = pitch·turns) |
| `revolve` (`lathe`) — "revolved" | `revolve(profile, segs = 32)` | profile ≥ 2 `[x, z]` points |
| `extrude2d` (`prism`) — "extruded" | `extrude2d(pts, z0 = 0, z1 = 1, holes = [])` | polygon ≥ 3 points; `holes` = list of rings |
| `loft` — "lofted" | `loft(sections, segs = 24, t = 0, align = true)` | ≥ 2 sections as `(z, profile)` pairs or 3D rings with equal point counts; **no placement kwargs** |
| `sweep` — "swept" | `sweep(path, profile, scale = null, twist = 0, closed = false, up = true)` | path ≥ 2 points; profile ≥ 3 points; `scale` = number or per-point list; **no placement kwargs** |
| `deform` | `deform(mode, path = [], axis = "z", angle = 45, factor = 0.5, subdivs = null, steps = null, corners = null)` | mode ∈ `curve` `bend` `twist` `taper` `lattice`; `curve` needs ≥ 2 path points; `lattice` needs 8 `corners`; **no placement kwargs** |

**Exact JSON keys** — on a `model3d` layer the key is **`pbr`**, never `pbrOverrides`
(that is only the TypeScript schema name `pbrOverridesSchema`):

```json
{ "id": "hero", "kind": "model3d", "assembly3d": "ParametricScript3D",
  "parametricScript3d": "…", "pbr": { "preset": "steel", "pattern": "checker", "brush": "spun" } }
```

`pbr` also appears on `parts3d[]` (Group3D) entries and inside every `glbNodeOverrides[]`
entry; **`glbNodeOverrides` is a model3d layer key** (array ≤ 64 of `{ nodeName, explode,
spinAxis, spinSpeed, coupledToPartId, gearRatio, oscillate, motionKeyframes, visible,
opacity, pbr }`).

**Live runtime rules (v0.14.6 → v0.14.9)** — the contracts external authors actually hit:

1. **Z-up → Y-up happens at fit time, inside the bridge.** The kernel emits METRES / **Z-up**
   (Bob conventions); `buildParametricGroup` bakes the −90° X rotation `(x, y, z) → (x, z, −y)`
   (det +1, winding preserved) **before** the uniform max-extent-1 fit, then centers the result.
   So `z` is up in your script and `y` is up on stage. Every `at=(…)`, `move(…)` and `rot(…)` you
   write is interpreted in script (Z-up) space — do **not** pre-rotate to compensate, and do not
   compare script coordinates against stage `x/y/z` without the swap.
2. **`glbNodeOverrides[].spinAxis` pivots about the part's rest-pose bbox centre.** The kernel
   bakes `at=(…)` into the vertex coordinates while the mesh origin stays `(0,0,0)`, so a naive
   rotation would orbit the part around the assembly origin (Beat 2's `spec_gold` / `spec_copper` /
   `spec_marble` used to swing through each other around the plinth). The bridge measures the
   rest-pose bounding-box centre **once** (cached with the rest pose) and applies
   `−centre → rotate → +centre`, so the part spins in place. An explicit
   `group(path, members, pivot=(x, y, z))` sets the pivot instead; a node that is already
   pivot-centred is untouched. `spinSpeed`/`spinAxis` still integrate as `rest + deltas` per frame,
   with zero drift.
3. **Material precedence is strictly `glbNodeOverrides[].pbr` > script `mat(…)` > layer `pbr` > built-in default** (`resolvePartMaterialSource` → `node` | `script` | `layer` | `default`). The layer-level
   `pbr` block is only a **fallback**: it must never clobber a script `mat(...)` — any `mat(...)` call
   wins, by name, colour or explicit knob, whether or not the name resolves to a known preset — nor a
   per-node `pbr` override.
4. **`envPreset: "physicalSky"` renders visibly under a solid override.** The Rayleigh/Mie dome +
   studio rig is installed whenever the effective `envPreset` is `physicalSky` and is drawn behind
   the 3D foreground even when `backgroundOverride.family` is `"solid"` — a solid-colour background
   pass stays transparent instead of painting an opaque wall over `bgScene`.

**Verified 15-line example** (parses with zero errors and compiles on the live kernel):

```
# §3.2b verified example — 15 lines; parses + compiles on the live v0.14 kernel
smooth(35)
_off = 0.05                   # private helper: never exported as a GLB node
plate = box(4, 2, 0.4, z0=0) | bevel("top_rim", _off, segs=2) | mat("steel", roughness=0.3)
plate = plate | cut(cyl(0.5, 0.6, segs=48, z0=-0.1))
boss = cyl(0.12, 0.55, segs=24, z0=0.4) | mat("chrome")
_posts = cyl(0.08, 0.3, segs=16, z0=0.4)
inst(_posts, at=[(1.2, 0.7, 0), (-1.2, 0.7, 0), (1.2, -0.7, 0), (-1.2, -0.7, 0)], name="post")
drive1 = gear(24, m=1, h=0.5, bore=0.3, z0=0.75) | mat("brass")
drive2 = gear(12, m=1, h=0.5, bore=0.2, z0=0.75) | rot(0, 0, 15) | move(2.4, 0, 0) | mat("copper")
arm = box(2.9, 0.3, 0.2, at=(1.2, 0, 1.15)) | mirror("y") | mat("aluminum")
tag = extrude2d([(-0.6, 0), (0.6, 0), (0.6, 0.3), (-0.6, 0.3)], 0, 0.08) | move(0, -1.3, 0.05) | mat("gold")
group("drive", ["drive1", "drive2", "arm"], pivot=(0, 0, 0.75))
light("area", at=(-3, -4, 5), power=900, size=3)
camera((6, -5, 4), (0, 0, 0.5), fov=35)
```

---

## 4. Composition quick reference

- Build each beat as: background/decoration (low `z`) → components (cards,
  pills: background part then label part, same `groupId`, label centred on
  its background, label `z` higher) → hero text/metric (high `z`).
- One idea per beat. 4–8 layers per beat is rich; 15+ needs care.
- Stagger `inSec` in reading order (0, 0.15, 0.35, 0.6…); `delaySec` is the legacy alias. The motion floor spreads implicit signature/Skill cascades over 40–65% of the available VO window, groups authored component parts, and skips locked, blank and `entrance: "none"` layers. Explicit layer timing is preserved.
- Full rules: m2m-design-rules.txt.

## 5. Advanced motion (optional)

- `motionKeyframes`: `[{ id, timeSec (0–30, within beat), channel, value, easing }]`,
  channels (exact `motionChannelSchema` order): `x` `y` `scale` `rotationDeg`
  `opacity` `widthPct` `blurPx` `vectorTrimStart` `vectorTrimEnd`
  `vectorRepeaterCopies` `vectorStrokeWidth` `morphProgress` `rot3dX` `rot3dY`
  `rot3dZ` `zDepth` `perspectivePx` `formationProgress` `letterSpacingEm`
  `scrollX` `scrollY` `heightPct` `cornerRadiusPx` `explodeProgress`
  `glbClipProgress` (last two v0.13.5, both 0–1). Ids unique per layer. An `auto` keyframe easing inherits the layer/document/Skill; authored explicit keyframe easing stays intact. The native TypeScript motion floor enriches still heroes with restrained motion without WASM or a Python sandbox.
- **Unified text range animator (`textRangeAnimator`)**: one shared evaluator drives per-unit (`character` | `word` | `line`) `opacity`, rise, `blurPx`, `scale`, `rotationDeg` plus `letterSpacingEm` over the entrance window. Cascade order comes from `origin` (`leading` first-to-last, `center` center-out, `edges` edges-in, `randomSeeded` deterministic shuffle by `seed`); per-unit weight shape comes from `shape` (`rampUp` linear rise, `triangle` up-down wave, `smooth` eased). `startPct`/`endPct` bound the cascade window, `offsetPct` shifts it; every unit settles by the window end with defaults. Presets: `baselineMaskRise` (overflow-cropped word risers), `trackingPull` (wide-to-settled tracking pull), `wordStagger` (classic word cascade), `charWave` (character triangle wave). Applies on `wordStagger` / `wordFocusDim` / `letterWave` / `none` (and any non-cascade entrance); `typewriter`, `scrambleDecode` and `highlightSweep` keep their legacy cascades. Stage preview and MP4 export evaluate the same poses.
- `motionModifiers`: `[{ id, kind: "oscillate"|"pulse"|"spin"|"drift"|"bounce", channel: "x"|"y"|"scale"|"rotationDeg"|"opacity", amplitude, frequencyHz, phaseDeg, seed }]`.
- `pathMotion`: `{ pathLayerId (same beat), startSec, durationSec, startProgress, endProgress, orientToPath, easing }`.
- Parenting: `parentLayerId` (another layer in the same beat) + `parentFollow: { rotation, scale }` — the child rides the parent's transform (rig parts use this; also handy for a label glued to a moving card). Set `containerCoordinates: "local"` when child x/y/width are parent-inner-box percentages; omit it for legacy stage-global placement. Global layers may parent other global layers, never beat layers. No cycles; a layer cannot parent itself.
- `pathMorph`: `{ targetPathData, progress 0–1, samplePoints }` on a `path` vector — morphs the path toward the target; animate `morphProgress` with keyframes.
- `motionTarget`: `{ dxPct, dyPct, dScale, dRotDeg }` — simple whole-beat drift; prefer explicit keyframes when timing matters.
- Word timing: `wordTimingsSec` (seconds from entrance start) +
  `wordTimingSource: "estimated"|"provider"` on text layers — only when you
  truly have timings; never fabricate "provider" timings.

## 5b. Next-gen primitives (optional, bounded)

- **Deterministic motion blur:** document `motionBlur` and per-layer override use `{ enabled, shutterAngleDeg: 0..360, samples: 4..12 }` (default `180`, `8`). Legacy samples 13..16 remain valid and are capped to 12 at render time. Stage/export sample actual keyframes, parent motion, entrance and `motionTarget` drift (`dxPct`/`dyPct`/`dScale`/`dRotDeg`; aliases `dx`/`dy`/`dRot` are accepted) at document FPS. Layer `enabled: false` overrides a document default.
- **2D frame clipping and 3D transforms:** `clipContent: true` clips a layer frame; `cornerRadiusPx` (0..256, optional) rounds it, falling back to legacy `glassmorphic.cornerRadius`. `vectorClipPathData` plus `vectorMaskMode` (`clip`, `alpha`, `luminance`, `inverted`; a path alone implies `clip`) masks the frame in `vectorViewBox` coordinates. Ordinary 2D layers now honor static and keyframed `rot3dX`/`rot3dY`/`rot3dZ`; `perspectivePx` (120..4000, default 960) is also keyframeable.
- **3D environment:** `background.envPreset: "studioSoftbox" | "highContrastChrome" | "warmEditorial" | "darkNeon" | "luxuryStripStudio" | "physicalSky"` (`physicalSky` = Rayleigh/Mie sky + studio rig; see §3.2) and `background.envIntensity: 0..2` (default 1) drive deterministic PMREM HDRI in Stage/export. `background.reflectionEnv` legacy `studio|city|sunset|neon|none` remains valid; `envPreset` wins when both exist. Optional model3d `envPreset`/`envIntensity` override the background for that layer. Beat `backgroundOverride` may set these fields plus `envBounceColor`/`envBounceIntensity`. A valid bounce color is exactly `#RRGGBB`; intensity is `0..2` (default `0.6`, `0` disables). Precedence is layer > enabled beat override > document, independently per bounce field. Omission preserves the neutral/preset HDRI; a legacy `reflectionEnv: "none"` remains a reflection opt-out unless the layer selects an `envPreset`. `Primitive3D` adds `primitiveShape: "torusKnot"`, `knotP`/`knotQ` integers 1..12 (defaults 2/3), and shared `tubeRadius` 0.005..0.5 (default 0.06; Tube3D legacy default unchanged). Group3D primitive parts support the same knot fields and tube radius range; Tube3D retains its legacy effective radius clamp (0.01–0.3). Advanced `pbr` fields (type `PbrOverrides`, v0.13.5): `anisotropy` 0–1, `anisotropyRotation` 0–6.283, `ior` 1–2.5, `thickness` 0–5, `attenuationColor` exact `#RRGGBB`, `attenuationDistance` 0.01–10, `dispersion` 0–1 — all optional, omitted → legacy shading.
- **Wave 3A/3B colour & optics (v0.14.8–v0.14.9):** `background.toneMapping` (`agx` default · `aces` · `neutral` · `none`) plus `background.exposure` 0.2–3 (default 1) resolve through ONE pure function (`resolveToneMapping`) so Stage preview and MP4 export share the mapping; per-layer `exposure3d` 0.4–2.2 still wins inside the renderers. `background.postFx.bloomThreshold` 0.5–3 (default 1.25) gates the HDR bloom and its glow intensity stays in the 0.15–0.35 band. Shadow frustums fit the visible layer bounds ×1.15 and `ssao` scales with the hero bounding radius (`rangeWorld` ∈ [0.03r, 0.08r], 12 samples / 16 max, radius fallback 24). `pbr.transmission <= 0.25` takes the low-transmission gem fast-path (no full-scene transmission re-render); `> 0.25` is hero glass and does refract. `envPreset: "physicalSky"` keeps its Rayleigh/Mie dome visible under `backgroundOverride.family: "solid"` (the solid colour never paints an opaque wall over it).
- **3D/2D stacking:** model3d `renderPlane: "behind2d" | "above2d"` (default `behind2d`). Optional document/beat `foregroundSplitZ` (−240..240) places implicit `model3d` layers with `z > foregroundSplitZ` in the above pass; explicit `renderPlane` overrides that classification. The above pass is inserted after 2D layers with `z <= foregroundSplitZ` and before higher-z 2D layers; without a split, it is above all beat 2D. Persistent `aboveBeat` global layers and post-FX remain above every 3D pass. `shadow: "elevated"` or a custom object is an alpha-derived soft drop shadow directly under the above-2D WebGL artwork in Stage and MP4 Export; it is independent of ground `castShadow3d`.
- `globalLayers` (document level, max 16, unique `id`s): persistent overlays drawn over or under every beat in `beatRange: [from, to]` (1-based, inclusive; omitted = every beat). `placement: "aboveBeat"` (default) or `"belowBeat"`. Text may use `{{beat.index}}`, `{{beat.total}}`, `{{beat.sectionLabel}}`, `{{format.fps}}` and `{{doc.title}}`. Counter/FPS chrome reflects the project FPS. Global-to-global parent references and nested auto-layout are supported; descendants inherit parent placement/range eligibility. Overlays are non-interactive, cannot use 3D or rig kinds, and cannot parent or path-follow beat layers.
- `states` (per layer, max 8): timed sub-beat changes `{ atSec 0–30, durationSec 0–4, easing, text?, customColor?, scaleMul 0.25–3.5?, opacity 0–1?, rotateDeg -180–180? }`. Numbers ease from the previous state; text and colour swap when the state starts.
- `shadow`: `"none" | "softCard" | "elevated" | "glowAccent"`, or `{ x: -60..60 [0], y: -60..60 [8], blur: 0..120 [24], color: "#RRGGBB" | "accent" ["#000000"], opacity: 0..1 [0.25] }`. `elevated` = x 0, y 16, blur 40, black, opacity 0.32; `softCard` = 0/6/18/black/0.18; `glowAccent` = 0/0/36/accent/0.6. Above-2D `model3d` shadows are derived from rendered alpha, not a rectangular box. `blurPx` (0–60, animatable channel), `backdropBlurPx` (0–40, frosted glass behind the layer), `blendMode`: `normal | multiply | screen | overlay | add`.
- `easingBezier`: `[x1, y1, x2, y2]` cubic-bezier for entrance motion (overrides the named `easing` for the entrance). Drift curves still use the named easing.
- Musical timing: beat `durationBeats` (0.25–128) sets `durationSec` from `audio.bpm`; layer `delayBeats` (0–64) sets `inSec` and is authoritative when present. Seconds remain the stored source of truth.
- `iconSlug`: `lucide:<name>` (built-in glyphs: arrow, bolt, check, chart, cloud, globe, heart, lock, mail, play, search, send, shield, star, user), `ticker:<SYMBOL>` and `brand:<name>` (text badges; no logo bundle).
- Duplicator layer: `duplicatorItems` (max 60, `{ label, icon?, bg?, color? }`), `duplicatorDistribution`: `grid` (uses `duplicatorColumns`) · `radial` · `sphere3D` (a bounded projection with depth scale and opacity; `duplicatorOrbitSpeed` turns per second, `duplicatorDepthBlur`) · `orbitRing` (elliptical orbit; `orbitAngularSpeedDegPerSec` takes precedence over `duplicatorOrbitSpeed`, `radiusXPct`/`radiusYPct`, perspective Z-sort/scale) · `masonryGrid` · `path` (Phase H: items arc-length-spaced along sibling vector layer `duplicatorPathLayerId`'s `vectorPathData` in its `vectorViewBox`; `duplicatorPathLoop` wraps last→first, `duplicatorPathOrient` rotates items to the tangent, `duplicatorOrbitSpeed` turns/sec drifts along the path; missing/invalid path layer falls back to `grid`). Size with `duplicatorItemSizePct`.
- Cursor layer: `cursorTargetLayerId` (must be in the same beat), `cursorArriveSec` (0–30), `cursorClick`. It glides from its own `x`/`y` to the target's centre and clicks after arriving. With `cursorChoreography` it instead glides through timestamped waypoints with click ripples, floating labels, keystroke HUD hints, per-waypoint or choreography-level camera zoom, and alternating tactileTap/mechanicalClick foley — deterministic in Stage and MP4 export.
- Connector layer: `connectorFromLayerId` and `connectorToLayerId` (same beat), `connectorPulse`, `connectorWidthPx` (1–12). It draws a straight line between the two layer centres and hides itself when an endpoint is missing.
- Shot Recipe Presets (1-click demo choreography via the `stampShotRecipe` studio operation with `recipeId`): `hookReveal` `bentoProof` `uiZoomTour` `logoResolve` `clickthroughTour`. Each stamps a grouped (`groupId: "shot"`) frame + cursor choreography + labels sequence onto a beat (re-stamping replaces it); `uiZoomTour` also enables beat `cursorFollowZoom`, `logoResolve` adds a gentle `pushIn`.

- `camera.splinePoints` (optional, per beat, 2–8 points `{ x, y, z }` each −12…12): the 3D camera follows a centripetal spline across the beat, from the first point at beat start to the last point at beat end. Without it the orbit pose (`pitchX`/`yawY`/`zoom`) applies unchanged. The camera looks at `lookAt` (a world point) or `lookAtTarget` (a layer/part frame) when authored, otherwise the stage origin.

### 5c. Authoring notes from the v0.08.30 render post-mortem

- `/` is a visual line break except recognized technical/API paths; use `\/` for an explicit literal slash. Do not put a URL in a text layer as `site.com/path` if a readable label is preferred; write `site.com · path` or use a separate layer.
- Do not pad a string with spaces to make two columns. Use two text layers with `align: left` and `align: right`.
- Keep an accessory on its parent. A floating badge or icon placed away from the object it belongs to reads as a bug. Anchor it inside the parent's box or group it with the parent.
- Time a celebration to the moment it is cued. Confetti or a flash that starts after the payoff has already landed misses the beat. Start it on the beat's `inSec` or on the event it marks.
- `heightScale` multiplies the layer kind's own native height. It is not "relative to stage height". Size a wide button with `widthPct` 16–28 and `heightScale` 0.4, and for a sleek device frame use `vectorCornerRadius` 8–10 (viewBox space, not a percent of the rendered box).
- Accessories (hats, bouquets, badges) must be aligned to the rendered bounds of the character they sit on. Do not place them at guessed coordinates.
- A `particleBurst` that starts at 0.35 s with a short duration leaves the stage empty during the hold. Use `startSec: 0.1` with `durationSec: 2.2`, or longer, so the burst is visible.
- `voiceAutoSyncEnabled: false` keeps authored beat durations exactly: playback and the mix clip overlong narration at each beat's end and add no tail time. Document `constraints`, beat `locked: true` and `visualDurationLocked: true` are explicit timing boundaries. Ordinary Implementation Plan beats are pre-voice estimates, not locks; auto-sync tightens or expands them to measured speech plus 0.55s, rounded up to 0.1s. Fixed beats may reject overflow and disclose it without extending the cut.

## 5d. Layout, components, audio and effects (v0.08.35)

- **Auto-layout (`autoLayout` on a container layer).** `{ mode: row | column | stack | grid, gapPct 0–20 (default 2), paddingPct 0–25 (default 0), paddingXPct?/paddingYPct? 0–25, padding?: {top?,right?,bottom?,left?,unit?: "pct"|"mu"}, justify: start | center | end | between, align: start | center | end | stretch, columns 1–6 (default 2, grid only), fillWidth (row only), sizing: "fixed" | "hug" (default "fixed"), widthMode?/heightMode?: "fixed"|"hug"|"fill" }`. Children set `layoutParentId` to the container's `id`. The container is the source of truth: its `x`, `y` and `widthPct` place it, and children's `x`, `y` and `widthPct` follow layout. Set `containerCoordinates: "local"` plus `parentLayerId` for explicit parent-relative geometry, including nested labels inside a non-layout frame. `layoutWeight: 0.1–12` shares remaining row/column space after fixed sizes, gaps and margins; in a stack, positive weights scale relative to the maximum. Child `alignSelf: auto|start|center|end|stretch` overrides container alignment; `margin: { top?,right?,bottom?,left?,unit?: "pct"|"mu" }` supports 0–50 per edge. `padding` and `margin` use parent-percent by default; `unit: "mu"` converts against the shorter stage edge. Legacy `paddingPct` remains stage-percent; `paddingXPct`/`paddingYPct` are parent-percent. Hug expands to content; fixed overflow shrinks proportional to fixed children (minimum width 0.5). Child heights use `measureTextBox` and the safe-zone box model. Nesting resolves recursively. Rejections: missing parent, self-parent, parent without `autoLayout`, cycle, or more than 24 children.
- **Native Text Pill / Card Box (`boxStyle` on `text` layers).** `{ fill?, borderColor?, borderWidthPx?: 0–16, radiusPx?: 0–999, paddingXMu?: 0–10, paddingYMu?: 0–10, backdropBlurPx?: 0–32, hugContent?: boolean }` draws a hug-content card/pill directly around the measured text box identically in Stage and export, eliminating separate-layer shape/text drift. Short pills hug/center and are widened when necessary; words are never split at line wraps, including range/character animation. Short pills that wrap or split a word (`EVERYWHE / RE`) are reported as `short_pill_wrap` and healed; intentional slashes such as `API / REST` stay intact. An indivisible word wider than its box is reported as `mid_word_break` and unlocked agent artwork widens or shrinks its font in 10% steps. Empty/unfilled text slots do not paint a fallback title or a box.
- **GLSL Shader 3D (`assembly3d: "ShaderStage3D"` on `model3d` layers).** `{ shaderPreset: "liquidChrome" | "liquidGlass" | "volumetricAurora" | "flutedGlass" | "causticsField" | "sdfMetaballs" | "particleRibbon" | "custom", customFragmentShader?: string (<=4000 chars), shaderIntensity?: 0–2, shaderSpeed?: 0–3 }` runs deterministic WebGL `ShaderMaterial` presets or custom GLSL fragment shaders synced to `(uTime, uAudio, uIntensity, uAccent, uSecondary, vUv, vNormal, vViewPos)` identically in Stage and export.
- **Dynamic & Decomposable Widgets (`cardChrome: "glass" | "solid" | "minimal" | "none"`).** Set `cardChrome: "none"` for frameless floating charts/flows without SaaS boxes. `widgetData` accepts `{ primaryText, secondaryText, items, values, itemColors, revealStartSec, revealDurationSec, itemStaggerSec }` for per-item colors and explicit timing, and any widget can be detached into editable `autoLayout` + `text` + `shape` layers in the Inspector.
- **2-Bone IK & Follow-Through Physics.** `rig.ikTargets` (`[{ rootJointId, midJointId, endJointId, targetX, targetY, poleDir?: 1 | -1 }]`) drives analytic 2-bone IK limbs on `rig_anchor` layers. Keyframes accept `bezier: [x1, y1, x2, y2]` for custom speed-graph curves, and `parentFollow.lagSec` (`0–0.6s`) adds deterministic secondary follow-through delay to child layers.
- **Component instances (nested components with rich override slots).** Save the layers once in `componentDefinitions` (the Phase 10 store) with two optional fields. `slots: [{ id, layerId, field }]` names the child layers that an instance may override; supported fields are `text`, `customColor`, `primitiveColor`, `emissiveColor`, `emissiveIntensity`, `material3d`, `opacity`, `rotationDeg`, `z`, `widthPct`, `spinSpeed`, `deform3d`, `loopMotion`, and `entranceDelaySec`. `instances: [{ id, componentId, x, y, scale, overrides }]` nests other definitions (at most 4 per definition). Place a definition on a beat with `componentInstances: [{ id, componentId, x 0–100, y 0–100, scale 0.2–3, overrides: { <slotId>: { ... }, "<nestedId>/<slotId>": {…} } }]` (at most 24 per beat). Definition coordinates are local: the origin (0, 0) is the instance point, and the layers are in stage-percent units scaled by the instance `scale`. Expansion runs when the doc is normalised. Expanded children get `layerRole: "component"` and the id `<instanceId>.<childId>`, and they are regenerated on every normalisation. **Edit the definition or an override, not an expanded child.** Limits: nesting depth 3, 96 layers per instance tree, and cycles rejected. A bad instance is dropped and reported (lint shows the reason). An override key that matches no slot is reported too.
- **3-band Audio Reactivity (`audioReactive: { amount 0–0.5, band?: "full" | "bass" | "transient", targetChannel?: "scale" | "y" | "opacity" | "rotationDeg" | "vectorStrokeWidth" }`).** Analyses the full master mix (both the generated synth score and decoded custom music/sprites/voiceovers) into `full`, `bass` (≤180 Hz), and `transient` onset envelopes, driving `scale`, vertical lift (`y`), `opacity`, `rotationDeg`, or `vectorStrokeWidth` identically in Stage and export.
- **Massive swarms (`particleTier: "massive"`).** Lifts the `VoxelSwarm3D` particle cap from 300 to 100,000 (instanced). Standard swarms still stop at 300. Massive swarms skip shadow casting for frame cost. `physicsSettle` is limited to 300 and cannot use the massive tier.
- **Swarm formations.** `swarmFormation` also accepts `spiral` and `lissajous`. Both are deterministic by particle index and time.
- **Bloom, SSAO and the splat background** are described under §1.2 (`postFx`, `splatBackground`).
- **Post-effect order (Stage and export).** Foreground 3D (with SSAO) → bloom → vignette → grain. Export never skips bloom. Where the canvas supports `filter` the glow is a blurred copy; where it does not (Safari before 18) export shrinks the frame and draws it back up to blur it by a similar radius. Stage uses a CSS backdrop filter. The two glows are close but not pixel-identical, and visual confirmation is still open.
- **Duplicators.** `duplicatorDistribution: sphere3D` (shipped) places items on a rotating sphere, sorted back to front. `orbitRing` additionally supports `orbitAngularSpeedDegPerSec` (deg/sec, takes precedence over `duplicatorOrbitSpeed`), elliptical `radiusXPct`/`radiusYPct`, and perspective Z-sort/scale in Stage and export. `path` (Phase H) samples the sibling path by arc length — see the Duplicator layer entry.
- **Commercial primitives.** Widget kind `ComposerPromptCard` (expanding composer prompt: attachment slot, typed prompt, thread items, mic + send action; intrinsic hug height). Layer `frameDecoration: none|selectionHandles|cornerRegistrationDots|crosshairTicks` draws Figma-style boxes/corner dots/crosshair ticks in Stage and export. Layer `revealEffect: none|thermalDiffusion|convergeField` (plus `revealSeed`) plays a seeded thermal stipple reveal or an imploding monospace-token field identically in Stage and export.
- **Vector modifiers, OKLab gradients, hug/fill.** `vectorModifiers[]` on vector layers is an ordered non-destructive stack (`liveBoolean|mirror|roundCorners|offsetPath|sketchBoil|liveBlend|copyToPoints|envelopeWarp`; exact JSON schema section 3.3), dirty-hash cached, evaluated at frame time in Stage and export without touching the base path. `liveBlend` interpolates geometry plus an OKLab fill ramp between the base path/fill and `targetPathData`/`targetFill` over `steps` (4–80) ghost paths, clamping to the 24k-char/2048-node caps; `copyToPoints` scatters a `stamp` (`tick|arrow|dot|diamond`) along the base curve (tangent-aligned) or a `grid` with seeded `count`/`spacing`/`jitter`, likewise clamped. Gradient paints accept `colorSpace: srgb|oklab` (default `srgb` = legacy behavior); `oklab` interpolates stops perceptually. `autoLayout` accepts per-axis `widthMode|heightMode: fixed|hug|fill`; absent modes behave exactly as before.
- **Living 2.5D showcase (`living-25d-showcase-16x9`).** Beat 1 mounts a `kind: "rig2d"` portrait (head-turn warp deformer, cel blink visibility swaps at `eyeBlink >= 0.82`, iris clip masks, physics2d hair/earring sway, word-timed `faceRig`) under a beat `lighting2d` window-beam pass with `camera2dParallax` + `dof2d`; Beat 2 is a mesh-gradient still life with tapered pressure strokes and a seeded charcoal brush. Open it from the starter gallery to pose the rig in the Rig2d Studio.
- **Export frame profile.** The MP4/WebM recording path records per-frame render milliseconds and adds a warning when frames exceed the 1000 ÷ fps budget. Reporting only; the output is unchanged.

- **Rich-text highlights (`==word==`) and OS selection (`[[word]]`).** Wrap words in `==` to draw a highlight pill in the accent colour. The text on the pill is contrast-checked to 4.5:1. Wrap words in `[[ ]]` to draw a native OS text-selection box (translucent blue fill plus edge handles). Stage and export use the same parser and draw the same pill/selection box, including typewriter, word-stagger and letter-wave entrances. Visual confirmation of the rendered frame is still open.
- **Starter showcases and fixtures.** `singularity-cognitive-spike`, `longest-war-335-years`, `saas-launch-16x9`, `tactile-clay-1x1`, `sdf-hardware-3d-9x16`, and `swiss-metric-4x5` appear under **Curated Films** in the Templates hub; `m2-next-gen-showcase-16x9`, `alien-3d-next-gen-swarm-16x9`, the `m2-vector-*` showcases, and the `alien-3d-*` / phase labs are grouped under **Labs & Fixtures**.
- **Project asset library (R7).** Uploaded GLB, image and font files are tracked per project. The library de-duplicates by content fingerprint, keeps version history, and supports archive, trash and restore. It is stored on the project record and shown in the Studio assets panel. Not built: cloud sync. Browser QA of the panel is still open, and uploads are a human action.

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

Save a layer group once in `componentDefinitions` (max 32 definitions): `[{ id, name, layers: [StageLayer…1–64], updatedAt, slots?, instances? }]`. An expanded instance tree is capped at 96 layers, and nesting at depth 3. There are two ways to use a definition:
- **Stamp** (Phase 10): copy its layers into a beat, adding `componentId` and `componentSourceId` to each copied layer. The copy is independent, and `groupId` keeps it moving as one unit.
- **Instance** (Blueprint R3, see §5d): place it live with a beat `componentInstances` entry (up to 24 per beat). Its children are generated from the definition, and `slots` support overrides for `text`, `customColor`, `primitiveColor`, `emissiveColor`, `emissiveIntensity`, `material3d`, `opacity`, `rotationDeg`, `z`, `widthPct`, `spinSpeed`, `deform3d`, `loopMotion`, and `entranceDelaySec`. Use an instance when the same card, badge, or 3D prop recurs across beats or radially and must stay in sync with one definition.

Reach for definitions when an identical card or badge recurs across 3+ beats. Most films need only per-beat `groupId` groups.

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

---

## 9. V4 Global Engine Capabilities

- **Flat Solid Studio Grounds (`background.stageMood`):** `studioCycloramaWhite` (`#FFFFFF`) and `studioCycloramaDark` (`#0B0D12`) provide pure texture-free flat studio grounds in both Stage and MP4 Export.
- **Uniform Point-Cloud Surface Sampling (`VoxelSwarm3D`):** `pointSamplingMode` (`"auto" | "lattice" | "poisson" | "random"`, default `"auto"`), `pointOpacity` (`0..1`, default `1`), `pointFresnelBoost` (`0..2`, default `0.35`), `edgeEmphasis` (`0..1`, default `0`; rounded fraction reserved for sharp creases/open boundaries, `1` = edges only when edges exist), and `earthSilhouetteDots` (`boolean`, default `false`). Spherical and masked sources use the full, area-balanced sphere in every mode; `auto` is lattice for spherical masks and primitive spheres. Masked land dots never leak into oceans; optional independent silhouette dots reserve 15% of the total, rounded down (at least one land dot is retained), at alpha `0.22`; land sampling is identical to a standalone land-only cloud with the remaining budget. `depthFade` (`0..1`, default `0`) normalizes against the object's own view-space depth bounds; `backfaceOpacity` (`0..1`, default `1`) controls back-facing dot visibility. `pointFresnelBoost` is also object-local; smooth spheres do not acquire artificial edges. `edgeEmphasis` applies to procedural/Group3D geometry and to non-sphere primitive dot targets when explicitly enabled. See §3.2 for source/shape enums and formation behavior.

Deterministic point-cloud layer examples (copy any object into a beat's `layers`; each is a complete layer). The linked four-beat storyboard uses the same sources and seeds:
https://m2m-studios.vercel.app/docs/examples/point-cloud-storyboard.json

<!-- point-cloud-examples:start -->
```json
[
  { "id": "primitive-dots", "kind": "model3d", "assembly3d": "VoxelSwarm3D", "particleTier": "massive", "particleCount": 600, "particleShape3d": "dot", "swarmFormation": "coalesceToTarget", "formationProgress": 1, "swarmSource": "primitive", "swarmTargetShape": "sphere", "pointSamplingMode": "auto", "vectorSeed": 7 },
  { "id": "extrude-dots", "kind": "model3d", "assembly3d": "VoxelSwarm3D", "particleTier": "massive", "particleCount": 600, "particleShape3d": "dot", "swarmFormation": "coalesceToTarget", "formationProgress": 1, "swarmSource": "Extrude3D", "geometryPathData": "M 0 -1 L 0.5 0 L 0.1 0 L 0.3 1 L -0.5 0 L -0.1 0 Z", "extrudeDepth": 0.2, "pointSamplingMode": "poisson", "edgeEmphasis": 0.35, "vectorSeed": 11 },
  { "id": "group-dots", "kind": "model3d", "assembly3d": "VoxelSwarm3D", "particleTier": "massive", "particleCount": 600, "particleShape3d": "dot", "swarmFormation": "coalesceToTarget", "formationProgress": 1, "swarmSource": "Group3D", "parts3d": [{ "id": "orb", "kind": "Primitive3D", "primitiveShape": "sphere", "position": [-0.48, 0, 0], "scale": [0.62, 0.62, 0.62] }, { "id": "slender", "kind": "Primitive3D", "primitiveShape": "capsule", "position": [0.48, 0, 0], "scale": [0.18, 0.65, 0.18], "pointWeight": 0.3 }], "pointSamplingMode": "lattice", "vectorSeed": 17 },
  { "id": "earth-dots", "kind": "model3d", "assembly3d": "VoxelSwarm3D", "particleTier": "massive", "particleCount": 600, "particleShape3d": "dot", "swarmFormation": "coalesceToTarget", "formationProgress": 1, "swarmSource": "earthContinents", "pointSamplingMode": "random", "earthSilhouetteDots": true, "vectorSeed": 23 }
]
```
<!-- point-cloud-examples:end -->
- **Surface Detail & Mesh-Attachable Custom Shaders (`model3d` / `Group3D` parts):** `alphaMaskSvgPath`, `surfaceRelief` (`{ kind: "noise" | "ribbed" | "stipple", strength, scale }`), `surfaceGradient` (`{ stops, axis: "x" | "y" | "z" | "radial" }`), `customVertexShader`, and `customFragmentShader`.
- **Synchronized Multi-Part Deformation & 3-Axis Parametric Rigs:** `attachToDeformedParent: true` on `Group3D` child parts tracks the parent's live deform boundary. `rigDefinitions` support `restRot3dDeg`, `jointAngles3d`, `jointScales3d`, `deg3d`, `scale3d`, and parametric `lathe` / `tube` / `extrude` `primitive3d` parts.
- **Full-Document `globalLayers` Editing (`StudioEdit`):** `createLayer` (`targetIds: ["__global__"]` or `options.scope: "global"`), `patchLayer`, `replaceLayer`, and `deleteLayer` operate on `doc.globalLayers` as well as beat layers.

---

## 10. Media Placeholders, URL Loading, Glassmorphism & Widgets

- **`kind: "media"` Layers:** Supports `mediaKind` (`"placeholder" | "image" | "gif" | "video"`), `mediaUrl` (`https://`, `data:`, or `blob:`), `placeholderLabel`, `mediaShape` (`"rect" | "rounded" | "circle" | "pill" | "squircle" | "hexagon" | "diamond" | "star" | "arch" | "customPath"`), `mediaCornerRadius`, `mediaFit` (`"cover" | "contain" | "fill"`), `mediaAspectRatio` (`"auto" | "1:1" | "16:9" | "9:16" | "4:3" | "4:5"`), `mediaZoom` (`0.5–3`), `mediaOffsetX`/`mediaOffsetY` (`-50..50`), `mediaLoop`, `mediaMuted`, `mediaTrimStartSec`, and `mediaPlaybackRate`. Empty placeholders appear in the Studio **Slots (Placeholders)** tab for 1-click upload, URL replacement, or fit/scale/shape adjustment.
- **Rich Text Markup:** `*accent*`, `~underline~`, `==highlight==`, and `~~strikethrough~~` render identically in Stage and Export.
- **Glassmorphic Card Surface (`glassmorphic`):** `{ enabled, blurPx, tintOpacity, borderOpacity, cornerRadius }` on any layer renders frosted `backdrop-filter` blur + specular border in Stage and Export.
- **Background Preset (`background.preset`):** Added `"softAuroraEdge"` (`family: "shader"`) for clean studio stages with soft multi-color edge washes.
- **Kinetic Entrances & Widgets:** Added `"wordFocusDim"` and `"typewriterCursor"` entrances; `"PromptSearchBar"`, `"CodeCollabWindow"`, and `"BrowserFrame"` widgets; and `"orbitRing"` and `"masonryGrid"` `duplicatorDistribution` modes (with optional `imageUrl` on `duplicatorItems`).
- **2D/2.5D Multi-Stop Camera Path (`camera.camera2dPath`):** Optional 2–8 stop array `[{ atPct: 0..1, zoom: 0.35..5 [1], panXPct: -500..500 [0], panYPct: -500..500 [0], rotYDeg: -24..24 [0], rotXDeg: -45..45, rotZDeg: -45..45, followTarget, focusZ −240..240 (v0.16.0 rack-focus plane; absent inherits the beat `dof2d`/`camera2dParallax` focusZ), easing [easeInOut], bezier?, spring? }]` on a beat's `camera` for choreographed pan-zoom UI demos in both Stage and Export. Wave 3C widened the bands (zoom 0.35–5, pan ±500) and added `rotXDeg`/`rotZDeg` plane tilt plus damped `followTarget`; the wide bands also unlock `background`/`decoration` bounds (`x/y` −500…600, `widthPct` ≤500) for every layer on that beat.
- **Deterministic 2D Particle Burst (`shapeKind: "particleBurst"`):** On `kind: "shape"` layers with optional `particleConfig: { preset: "dustPuff" | "confettiPop" | "sparkRing" | "ambientMotes", count: 4..80, seed: integer 0..99999, spread: 0.2..2.5, triggerAtPct: 0..1, gravity: -1..1, colors?: [1..8 exact six-digit #RRGGBB values], sizeScale?: 0.5..3.0 (default 1.0) }`, evaluated deterministically in Stage and Export. Omit `colors` to keep the preset palette; an empty, oversized, or malformed palette is rejected by import validation. Palette values cycle in authored order without changing seeded positions, timing or RNG. Branded `confettiPop` emits crisp rectangular strips; `sparkRing` emits crisp radial ticks; `dustPuff` and `ambientMotes` remain circular but honor palette and size. The separate layer-level `particleBurst` remains unchanged.

---

## 11. V6 Global 3D Surface, Kinematics, Instancing & Object Definitions

- **Thin-Sheet Subdivided Geometry (`Sheet3D` & `Extrude3D`):** `assembly3d: "Sheet3D"` (or `kind: "Sheet3D"` inside `Group3D.parts3d`, or `Extrude3D` with `extrudeDepth: 0`) builds a zero-thickness planar vector silhouette from `geometryPathData` with uniform interior triangle `subdivisions` (`0..4`, default `2`) and normalized `[0..1]` UVs so wings, petals, leaves, paper, and membranes flex smoothly under `deform3d` with zero slab edge. `Extrude3D` also supports optional `bevelSize` (`0..0.4`), `bevelThickness` (`0..0.4`), and `bevelSegments` (`1..12`).
- **Vector-to-PBR UV Texture Pipeline (`surfaceMap`):** Supported on `model3d` layers and `Group3D` parts: `{ resolution?: 256|512|1024, albedoSvg?, alphaSvg?, roughnessSvg?, metalnessSvg?, bumpSvg?, bumpScale?: 0..0.5, emissiveSvg?, proceduralPattern?: { kind: "veins"|"stripes"|"scales"|"cells"|"brushedLinear"|"brushedRadial"|"wovenCarbon"|"knurledDiamond"|"machinedStripes", primaryColor, secondaryColor, scale?: 1..32, seed?: 0..9999, lineWidth?: 0.5..16 } }` — the five machined kinds (v0.13.5) additionally write paired deterministic roughness/bump maps (grooves rough, alloy bright).. Rasterized synchronously and deterministically on Frame 0 for 1:1 Stage and MP4 Export parity.
- **Hierarchical Pivot Nodes (`Pivot3D`), 6-DOF Cyclic Kinematics & Parent-Space Deformation:**
  - `kind: "Pivot3D"` inside `Group3D.parts3d` creates a transform-only joint node (`position`, `rotation`, `scale`, `oscillate`, `spinSpeed`); any part can also set `pivot: [x, y, z]` (`-5..5`).
  - `oscillate` supports full 6-DOF motion: `{ ampX?, ampY, ampZ?, ampRotX?, ampRotY?, ampRotZ?, ampScale, speed: 0.1..8, phaseOffset: -6.2832..6.2832, waveShape?: "sine"|"easeInOut"|"asymmetricStroke"|"bounce", powerRatio?: 0.15..0.85 }`.
  - `deform3d.deformSpace: "local" | "parent"` evaluates child vertex deformation in the `parentPartId` bounding box and phase clock so overlaid markings flex with zero shear.
- **Unified `radialArray` & Strict Child Material Isolation + PBR Overrides (`pbr`):**
  - `radialArray` (`{ count: 2..48, radius: 0..3, phaseStep, yOffset, tiltOutDeg, jitterSeed }`) distributes `Primitive3D`, `Extrude3D`, `Sheet3D`, `Lathe3D`, `Tube3D`, `CSG3D`, and `Pivot3D` parts at true assembly radius without scaling `radius` down by `part.scale`.
  - Optional `pbr` overrides on `model3d` and `Group3D` parts: `{ roughness?: 0..1, metalness?: 0..1, clearcoat?: 0..1, clearcoatRoughness?: 0..1, sheen?: 0..1, sheenColor?: "#RRGGBB", sheenRoughness?: 0..1, iridescence?: 0..1, iridescenceIOR?: 1..2.33, envMapIntensity?: 0..2, specularIntensity?: 0..1 }`. Child parts with explicit colors/materials are strictly isolated from parent `materialGraph` bleed, and dark albedos (`< 6%` luma) preserve deep obsidian contrast.
- **Artifact-Free Stage Ground Compositing (`background.floorMode`):** `"auto" | "none" | "shadowCatcher" | "reflectiveStudio"`. `"shadowCatcher"` uses a radial-alpha-faded shadow-only catcher with zero visible plane edge over shader or splat backdrops.
- **Declarative Object Definitions (`thingDefinitions` & `thingInstance`):** Define reusable symmetric 3D objects at the document root (`thingDefinitions: [{ id, name, defaultSlots: { wing: "#FF7A18" }, parts: [{ ...Group3DPart, colorSlot?: "wing", symmetry?: { kind: "mirror"|"radial"|"grid", axis?: "x"|"y"|"z", count?, radius?, cols?, rows?, spacing? } }] }]`) and instantiate with one layer (`{ id: "hero", kind: "model3d", thingInstance: { thingId: "monarch", slots: { wing: "#22D3EE" } } }`). A matching `thingInstance.thingId` is valid without `assembly3d`; a missing definition is rejected when no explicit approved assembly is supplied, and an unapproved explicit assembly is rejected.

```json
{
  "thingDefinitions": [
    {
      "id": "winged-specimen",
      "name": "Winged Specimen",
      "defaultSlots": { "wingColor": "#FF7A18" },
      "parts": [
        { "id": "thorax", "kind": "Primitive3D", "primitiveShape": "capsule", "scale": [0.16, 0.55, 0.16], "primitiveColor": "#07080D" },
        {
          "id": "forewing",
          "kind": "Sheet3D",
          "geometryPathData": "M 0 0 C 35 -20 85 10 92 55 C 75 82 25 68 0 38 Z",
          "subdivisions": 3,
          "position": [0.06, 0.04, 0],
          "pivot": [0.02, 0, 0],
          "colorSlot": "wingColor",
          "surfaceMap": { "proceduralPattern": { "kind": "veins", "primaryColor": "#FF7A18", "secondaryColor": "#07080D", "scale": 7 } },
          "pbr": { "sheen": 0.75, "iridescence": 0.45 },
          "oscillate": { "ampRotZ": 42, "speed": 2.6, "waveShape": "asymmetricStroke", "powerRatio": 0.34 },
          "symmetry": { "kind": "mirror", "axis": "x" }
        }
      ]
    }
  ]
}
```

---

## 12. BYOK model vision and reference-video planning (Studio behavior)

These are Studio controls, not MotionDoc JSON fields.

- Vision is resolved per provider and exact model ID. Explicit provider model metadata wins, including `supports_vision`, `capabilities.vision`, and input modalities such as `text+image->text`. An explicit `false` overrides M2M’s vetted model-name fallback. Unknown models have no eye and cannot receive images; a manual preference cannot enable them.
- BYOK Vault shows an eye beside context for image-capable models. `Auto` follows model evidence; `Text only` disables images for that provider. A muted eye means the model is capable but image input is disabled; a model that explicitly rejects image input loses its eye until Refresh.
- Existing saved catalogs are versioned. Click **Refresh** in BYOK Vault to republish provider metadata; the selected model, context, and key are retained. New keys/endpoints do not reuse a private provider’s old catalog.
- **Clone a video** checks vision in chat before opening the native gallery. Unknown, disabled, or explicitly text-only models are blocked; **Analyze pacing only** is a separate local option that creates no visual plan. Reference frames can inform an editable approximation, not a verified visual clone; source audio is not copied. A provider that rejects image input or reports it cannot see the attachment stops without a text-only fallback.

---

## 13. Ink-Story-Shorts — cut-out rig, word-timed lip-sync, travelling camera (optional, v0.14.16)

Every field in this section is **optional and additive**: a project that omits all of them parses and renders byte-identically to before (zero migrations).

### 13.1 Top-level `inkShortProfile`

```json
{ "inkShortProfile": { "palette": "GOLDEN_SUN", "outlineInkHex": "#0B0B0B", "outlineThickness": 0.006, "preserveFlatColor": true, "targetLufs": -16 } }
```

- `palette`: `GOLDEN_SUN` (default) | `BLUE_MOON` | `DARK_RIFT` | `CUSTOM`. `DARK_RIFT` (v0.14.19) is the cinematic night recipe (near-black blue sky `#05070D/#0B1120/#16224A`, cyan `#22D3EE` accent/rim, `preserveFlatColor: false`).
- `skyHex`?, `shadowHex`?, `accentHex`? — custom palette overrides when `palette` is `CUSTOM`.
- `outlineInkHex` string [ `#0B0B0B` ], `outlineThickness` 0.001–0.05 [ `0.006` ], `preserveFlatColor` bool [ `true` ] — keeps authored hex out of ACES tone mapping so flat *ligne-claire* colours never wash out.
- `targetLufs` −24…−10 [ `-16` ] — broadcast loudness target for `npm run render -- --lufs -16`.
- Fresnel rim (v0.14.19): `rimColorHex`?, `rimStrength` 0–2 [ `0.35` ], `rimPower` 0.5–8 [ `3.8` ], `edgeLow` 0–1 [ `0.68` ], `edgeHigh` 0–1 [ `0.84` ], `darkScale` 0.1–1 [ `0.68` ], `toonSteps` int 2–5 [ `3` ] — drive `createStyledToonMaterial`'s tight fresnel band + luminance dark-side clamp for char3d/GLB-override meshes.
- `atmosphere`? (v0.14.19) — seeded blocks `{ rain?, motes?, lightShafts?, portalDisc?, puddles? }`, each `{ enabled [false], count?, seed? }` (portalDisc: `pos` [ `[-24, 5.5, 0]` ], `radius` [ `6.2` ], `shards` [ `12` ]). Deterministic `mulberry32` placement, closed-form in t; rendered identically in Stage/export/CLI.
- `captionStyle`? — `{ "fontFamily" ["Poppins"], "fontWeight" [700], "fontSizePx" 24–160 [80], "fillHex" ["#DCA906"], "strokeHex" ["#0B0B0B"], "strokePx" 0–20 [6], "yPct" 0.5–0.95 [0.80], "maxWordsPerChunk" 1–6 [4] }`. Absent = the caption builder uses its own defaults; authored (even `captionStyle: {}`) fills every inner default.
- Native caption layers: the builder emits ordinary `kind:"text"` layers (`textRole:"caption"`, `entrance:"none"`, per-chunk `inSec`/`outSec`) and copies the outline onto layer fields `textStrokeHex` (string <=16) and `textStrokePx` 0-20, authored at the 1080-wide master and scaled by `mu` identically in Stage and export; absent on a layer means no glyph stroke.

### 13.2 `layer.cutoutRig` — 2D cut-out billboard rig (opt-in, `kind: "rig_anchor"`)

```json
{ "id": "b1-actor", "kind": "rig_anchor", "x": 50, "y": 55, "z": 10, "widthPct": 42,
  "cutoutRig": { "manifestUrl": "/assets/character/manifest.json", "height": 1.75, "facing": [1, 0, 0],
    "overheadSwapDeg": 52, "tiltStartDeg": 28, "shadowColorHex": "#263A7A",
    "svgRasterSizePx": 512, "proceduralFallback": true } }
```

- `manifestUrl`? 0–512 chars — relative (`/assets/…`), `blob:` or `data:` URL of the multi-view part manifest.
- `height` 0.2–10 [ `1.75` ], `facing` `[x,y,z]` [ `[1,0,0]` ], `proceduralFallback` bool [ `true` ].
- `walkRange`? `{ "startPos": [x,y,z], "endPos": [x,y,z], "speedMps" 0–10 [0.75] }`.
- `overheadSwapDeg` 30–85 [ `52` ] — at/above this camera elevation the rig swaps to the flat `overheadCard` so a top-down shot never collapses a vertical billboard into a sliver.
- `tiltStartDeg` 10–70 [ `28` ] — pitch-tilt begins here and eases to the card by the swap angle.
- `shadowColorHex` [ `#263A7A` ], `rimTintHex` [ `#F5D0B5` ] — flat cobalt cast shadow (no gradient blur) and rim tint.
- `svgRasterSizePx` 128–1024 [ `512` ] — fixed raster size for `.svg` parts, so Chromium never falls back to its blurry 300×150 decode.
- `views`? `{ "front" | "threeQuarter" | "profile": { "torso"?, "head"?, "eyesOpen"?, "eyesBlink"?, "mouthRest"?, "mouthClosed"?, "mouthOpen"?, "mouthWide"?, "mouthRound"?, "armLeft"?, "armRight"?, "legLeft"?, "legRight"?, "overheadCard"? } }` — any subset of the three view names; each value is a 0–512 char asset URL.

### 13.3 `rigFace` word-timed lip-sync (on `rigDefinitions[].faceRig` **or** a layer's `faceRig`)

- `visemeMode`: `amplitude` | `wordTimed` (optional; absent = legacy audio-envelope drive).
- `wordTimings`? `[{ "word": 1–64 chars, "start": ≥0, "end": ≥0 }]`, max **2000**.
- `mouthCues`? `[{ "start": ≥0, "end": ≥0, "shape": "rest" | "closed" | "open" | "wide" | "round" }]`, max **4000**.
- `blinkSeed`? integer **0–999999** — seeds the deterministic blink schedule (no RNG, so Stage and export blink identically).
- Legacy fields keep their defaults: `eyePartId` `"eyesPart"`, `mouthPartId` `"mouthPart"`, `blinkIntervalSec` 1–10 [ `2.6` ], `audioLipSync` [ `true` ].

### 13.4 `beat.camera.movePreset`

See §2.2. The 11 names compile into standard `Camera3dStop`/`camera.splineStops` entries. **Precedence (highest first): `doc.camera3dPath` (film path) > `beat.camera.splineStops` (≥ 2 stops) > `beat.camera.movePreset` > `beat.camera.move`.** A compiled preset is re-anchored per stop around the beat hero's world anchor (`cutoutRig` walkRange or `char3dRig` locomotion) at that stop's progress + focal, so a walking actor stays framed through pushes and close-ups (v0.14.19+).

### 13.5 `layer.char3dRig` — parametric 3D character (opt-in, `kind: "rig_anchor"`, v0.14.20)

A self-contained stylized 3D hero built from pure JSON (zero external URLs, no loader): sculpted lathe head, tapered limbs, 360° hair whose back shell spans φ ∈ [−0.46π, +0.46π] around −X so the +X face stays 100% unobstructed at any orbit angle, fitted outfits, canonical-bone pivots posed by the pure `rigMath` kinematics (metres, ground `y = 0`, forward `+X`, up `+Y`, character-left `−Z`, rotations about `+Z`). The face rides `faceRig` (§13.3 extended, below); lip-sync uses the same shared viseme evaluator as cut-outs. Precedence per layer: **char3dRig > cutoutRig > procedural 3D rig** (one cache slot per layer id).

```json
{ "id": "b1-hero3d", "kind": "rig_anchor", "x": 50, "y": 54, "z": 10, "widthPct": 46,
  "char3dRig": {
    "seed": 77,
    "proportions": { "height": 1.88, "heads": 7.5, "shoulderWidth": 0.44, "chestDepth": 0.23, "waistWidth": 0.29, "hipWidth": 0.30, "torsoLen": 0.56, "legLen": 0.96, "armLen": 0.72, "headSize": 0.23 },
    "hair": { "style": "spikyAnime", "colorHex": "#151A26", "highlightHex": "#22D3EE", "spikes": 18 },
    "outfit": { "style": "trenchCoat", "coatColorHex": "#141821", "shirtColorHex": "#0F172A", "pantsColorHex": "#111827", "bootColorHex": "#090D16", "trimColorHex": "#22D3EE", "highCollar": true, "coatTails": true },
    "accessories": [{ "kind": "belt", "attachBone": "pelvis", "colorHex": "#22D3EE", "scale": 1, "offset": [0, 0.05, 0] }],
    "locomotion": { "startPos": [-4.8, 0, 0], "endPos": [-1.4, 0, 0], "speedMps": 0.6, "walkUntilSec": 5.67, "facing": [1, 0, 0] }
  },
  "faceRig": { "style": "animeSharp", "visemeMode": "wordTimed", "defaultExpression": "focused", "eyeColor": "#22D3EE", "blinkSeed": 19, "wordTimings": [{ "word": "Every", "start": 0.05, "end": 0.35 }] }
}
```

- `seed` int 0–2147483647 [ `42` ] — drives hair-spike jitter etc. via `mulberry32`; the same seed builds the identical hero everywhere.
- `proportions` — all optional: `height` 0.6–3.5 [ `1.88` ] (segment lengths scale relative to the 1.88 m reference hero), `heads` 2.5–9.5 [ `7.5` ], `shoulderWidth` [ `0.44` ], `chestDepth` [ `0.23` ], `waistWidth` [ `0.29` ], `hipWidth` [ `0.30` ], `torsoLen` [ `0.56` ], `legLen` [ `0.96` ], `armLen` [ `0.72` ], `headSize` [ `0.23` ] (metres).
- `hair.style`: `spikyAnime` | `brimmedCap` | `bob` | `shortCrop` | `bald` [ `spikyAnime` ]; `colorHex`, `highlightHex`?, `spikes` int 4–36 [ `18` ], `capColorHex`?, `brimColorHex`?.
- `outfit.style`: `trenchCoat` | `apronShirt` | `jacket` | `tunic` [ `trenchCoat` ]; `coatColorHex`?, `shirtColorHex` [ `#F5E6D3` ], `apronColorHex`?, `pantsColorHex` [ `#1A1F2B` ], `bootColorHex` [ `#0C0F14` ], `trimColorHex`?, `highCollar` [ `false` ], `coatTails` [ `false` ].
- `accessories`? — up to 12 `{ kind: "belt"|"scarf"|"badge"|"satchel"|"sheath"|"glasses"|"hat", attachBone [canonicalBoneName, "chest"], colorHex, scale 0.2–3, offset [x,y,z] }`.
- `locomotion`? — the shared `actorLocomotion` spec (§13.3): `startPos`/`endPos` [ `[0,0,0]` ], `speedMps` 0–10 [ `0.7` ], `walkUntilSec`?, `facing` [ `[1,0,0]` ], `strideLengthRatio` [ `0.58` ], `pelvisBobAmp` [ `0.034` ], `headLagRad` [ `-0.55` ], `coatBillowGain` [ `1` ], `idleBreathHz` [ `0.25` ]. Absent = idle breathing in place. Walking is distance-locked (identical in Stage/export/CLI at any t) and settles to idle after arrival.
- **Face (§13.3 extensions, v0.14.19):** `faceRig.style` `animeSharp` | `ligneClaire` [ `animeSharp` ]; paint colours `skinColor`/`skinShadow`/`eyeColor`/`browColor`/`scleraColor`?; toggles `blush`/`freckles`/`hatching`?; `defaultExpression` `neutral` | `smirk` | `focused` | `glow`. `mouthCues` cues additionally accept `expression`?, `blink`?, `lookX`/`lookY` (−1..1) overrides. The face is a 512² state-keyed canvas shell (`skipOutline`) — never outline the face decal.

### 13.6 `layer.gltfHeroRig` — CustomGlb hero binding (opt-in, `kind: "model3d"` + `assembly3d: "CustomGlb"`, v0.14.21)

Binds an uploaded GLB armature to the same canonical motion without a second loader. Honoured only on CustomGlb layers; ignored elsewhere.

```json
{ "id": "hero-glb", "kind": "model3d", "assembly3d": "CustomGlb", "glbDataUrl": "data:model/gltf-binary;base64,…",
  "gltfHeroRig": { "boneMap": { "pelvis": "Hips", "head": "Head", "leftThigh": "LeftUpLeg" }, "overrideMaterialWithToon": true, "attachFace3d": true, "locomotion": { "speedMps": 0.8 } } }
```

- `facingOffsetRad` −π…π [ `0` ] — yaw added to the model root.
- `boneMap` — `{ [canonicalBoneName]: "<glTF node name>" }` [ `{}` ]; common rigs (Mixamo-style `mixamorig*`, `LeftUpLeg`, …) resolve by alias when unmapped. rigMath walk/idle rotations compose as Z-deltas over each bone's rest pose (closed-form, scrub-exact).
- `overrideMaterialWithToon` [ `true` ] — swap mesh materials to the styled toon (§13.1 Fresnel fields) seeded by original colours; originals restored on dispose.
- `attachFace3d` [ `false` ] + `faceAnchorOffset` [x,y,z]? — mount the face3d shell on the resolved head bone (authored offset in bone-local units).
- `locomotion`? — shared `actorLocomotion` (§13.5). When the GLB also has animation clips, hero deltas apply after the clip seek.

### 13.7 Authoring traps (read before writing ink/3D-character JSON)

- **Camera precedence:** `doc.camera3dPath` > `splineStops` (≥ 2) > `movePreset` > `move` (§13.4) — setting both `splineStops` and `movePreset` does NOT blend them; the preset is ignored.
- **Native captions REQUIRE `kind: "text"` layers.** `inkShortProfile.captionStyle` is metadata/defaults for the caption builder only — author real text layers (`textRole: "caption"`, `textStrokeHex`, `textStrokePx`, `inSec`, `outSec`) or no captions render.
- **Prefer `char3dRig` for standalone `Projects → Import JSON` authoring** — it is pure JSON with zero external asset URLs and imports anywhere. `cutoutRig` needs hosted SVG/PNG part URLs (or `proceduralFallback: true` for the procedural figure); never invent manifest/asset URLs.

## 14. World meters, stride-locked locomotion & actor collision (v0.15.0, PR 0)

Additive-optional: documents that omit every field below render byte-identically to v0.14.x. Beat `coordinateSpace: "worldMeters"` opts one beat into meter space (1 unit = 1 m; camera and lighting are unchanged). `model3d` layers then place by `worldPosition` [m] at `worldScaleMeters` uniform scale — no legacy 1.6-unit fit. All placement resolves through ONE pure solver shared by Stage, Storyboard and MP4 export (authored AABBs only, never scene queries), so a scrubbed Stage frame, a storyboard PNG and a video frame land on identical coordinates. This is the WebGLRenderer foundation; nothing here requires WebGPU, TSL or a physics engine yet.

### 14.1 Grounding (`groundSnap`)
- `off` (default): authored `worldPosition` Y is the group origin.
- `floorPlane`: soles rest exactly at `worldFloorY + groundOffsetM`.
- `surfaceRaycast`: vertical ray from the authored sole against `collider: "floor"` AABBs (individual parts or whole `model3d` layers). The highest top inside [sole − stepDown, sole + stepUp] (solver defaults 1.0 / 0.5 m) wins; nothing in window falls back to the floor plane. Author the actor near where it stands (within the window) — the snap refines to flush (plaza 0.0 m, terrace 0.6 m, …). Floor-marked boxes whose top is within `actorCollision.stepHeightM` of the sole are climbable in both placement and collision (steps and curbs are walked over, never walled).

### 14.2 Stride-locked walk (`walkDriver3d`, `splinePath3dOrient`)
When a walk driver is active over a `splinePath3d`, position, heading and gait phase all come from ONE arc-length LUT evaluation (N=128 segments): `phase = 2π·s(t)/strideLengthM`, so feet can never skate against ground speed. Legs swing counter-phase; arms counter-swing against the same-side leg; the pelvis bobs `|sin(phase)|`; the head counter-pitches to stabilize; accessories bounce at 2× phase. `moveWeight` ramps in/out over `settleIdleSec`, so stopping settles to a true rest pose with zero residual phase drift. `splinePath3dOrient.mode`: `tangentY` yaws the actor onto its velocity (`yaw = atan2(vx, vz) + yawOffsetDeg`, causal smoothing over `smoothingSec`, roll bank ≤ ±15° × `bankGain`); `tangentFull` adds pitch; `none` (default) leaves authored rotation untouched. Pack `group3d` assets auto-wire `walkJoints` → `walkDriver3d.joints` (+ inherited `strideLengthM`) on hydration; a film layer may still override `walkDriver3d` explicitly.

### 14.3 Actor collision (`collider`, `actorCollision`)
Actors are vertical capsules (radius/height authored, else derived from the layer's authored box) tested against world AABBs extracted from `collider: "solid" | "floor"` parts/layers, inflated by `colliderPaddingM`. An actor never collides with its own layer's parts. Modes: `warn` (default when `actorCollision` is present) records only; `stop` halts at the last clean micro-step; `slide` keeps the tangent component of each step plus a 2-pass push-out, gliding along faces and around corners. `stop`/`slide` step the *resolved* actor by the authored delta at fixed 60 Hz micro-steps, so contact persists while pressed against a face and releases only when the actor genuinely clears it — resolution is a pure function of the authored path, identical under scrub, playback and export. Every contact surfaces as structured diagnostics: export `diagnostics.actorCollisions[]` entries `{ beatId, layerId, obstacleLayerId, obstaclePartId?, timeSec, penetrationM, modeApplied }` from a <2 ms pre-flight lint over authored data (also returned by MCP `validateMotionDoc`). The schema is forward-compatible with delegating to a physics character controller in a later PR — zero JSON changes then.

**v0.15.02 hotfix — authored metres are metres.** On `worldMeters` beats the legacy 1.6-unit auto-fit and origin re-centring no longer apply to `Group3D` / `ParametricScript3D` / `Primitive3D` builds (Stage, Storyboard PNG and MP4 share the flag through the pool signature): 1 unit = 1 m, authored `y=0` stays world `y=0`, and `worldScaleMeters` remains the placement solver's single uniform scale (omitted ⇒ 1.0, never applied twice). Collider AABBs now derive from the same canonical part base dimensions the mesh builder constructs — one table (`roundedCube`/`sphere` 1.68 wide at scale 1; cylinder 1.56×1.46×1.56; capsule 1.04×1.82×1.04; …) — composed through `parentPartId` chains and part/layer rotations, so rendered surfaces and colliders agree to <1 mm. Diagnostics lint the **hydrated** doc (Pack assetRefs and `thingInstance`s resolved first), so Pack `environment.setGroup3dParts` floors/solids always evaluate. Bounds unlocked for world authoring: `splinePath3dPoints` x/z ±500 m, y ±100 m, 2–32 waypoints; camera stops and `camera3dPath` points ±500 m with the far plane auto-scaling to 2000 m on `worldMeters` beats (no clipping of 40 m temples/cliffs); Group3D parts ≤256, part positions ±500 m, part scale ≤1000.

**v0.15.03 hotfix — spline paths, stair climbs, mobile perf.** (1) On `worldMeters` beats `splinePath3dPoints` are unscaled world metres in **both** the render pivot and the collision solver (pre-hotfix both multiplied by the layer scale, shrinking every path to e.g. 43% and spawning actors inside stair colliders; the walk arc length `s(t)` also measures true metres now). (2) The 60 Hz sim carries resolved `soleY` continuously: before hit-testing each micro-step it lifts `soleY` onto the highest `floor` tread within `[soleY − 1.0 m, soleY + actorCollision.stepHeightM]` at the actor's XZ, so a staircase of `collider: "floor"` steps (rise ≤ `stepHeightM`) is climbed tread-by-tread with zero recorded hits and soles flush to tread tops; only floor faces taller than `stepHeightM` above the soles still block horizontally, and `solid` boxes resolve after the lift. Placement trusts the sim-owned `soleY` whenever an actor sim ran. (3) Static part batching is back on for `worldMeters` beats (colliders derive from authored data, never scene meshes, so merged meshes cannot desync collision; measurement tooling can opt out per build): rigid parts sharing a material collapse into per-material `BatchedMesh` draws — a 150-part courtyard is ~10–20 draw calls, not 150 — `roundedCube` parts use lean tessellation in multi-part sets (`geometrySegments` maps to 1–5 cube segments, default 12; explicit part values respected), and identical environments (same `assetRef`, revision, variant hash and `coordinateSpace`) share ONE pooled GPU group across beats instead of being disposed and rebuilt at every cut. Also fixed: the spline arc-length LUT cache was keyed by layer id alone, so two layers sharing an id (e.g. `pip` in different documents) silently swapped paths — it is now keyed by id plus the authored points.

### 14.4 Colour look & mobile audio hardening
- `background.toneMappingLook: "punchy"` (§1.2) with indirect-only SSAO attenuation and the warmer softbox fill.
- `audio.voiceCrossBeatOverflow` (§1.4) lets fixed-timing narration finish past the cut (clamped to the next onset − 40 ms). The live player pre-decodes every voice clip before transport and, after a >50 ms frame hitch, resyncs the playhead inside the one decoded master mix — SFX never re-trigger and narration never restarts.

**Appendix A — v0.15.0 enum additions:** beat `coordinateSpace` = `stageNormalized | worldMeters`; layer `groundSnap` = `off | floorPlane | surfaceRaycast`; `collider` = `none | solid | floor`; `actorCollision.mode` = `off | warn | stop | slide`; `splinePath3dOrient.mode` = `none | tangentY | tangentFull`; background `toneMappingLook` = `base | punchy`.

## 15. v0.17 Pure Three.js + Vector Cinema (PRs 1–5, additive & backwards-compatible)

Everything in this section is **additive + optional**: a v0.16 document without any of these fields validates and renders byte-identically (legacy fast paths). All ranges below are the live validator bounds; Appendix A (generated) is the machine truth for enum values. Two gated proof fixtures ship with the studio: `docs/examples/v017-cutaway-mechanical-9x16.json` (cel-ink cutaway cumulative build) and `docs/examples/v017-living-diorama-pbr-16x9.json` (PBR living diorama) — **zero single-style lock-in**: every visual default lives in the Skill rung, every reusable rig in Packs.

### 15.1 Persistent stage (`stageEntities`, `inheritStage`, `stageDeltas`)

- `doc.stageEntities[]` (≤64): `{ id (1..80, required), beatRange?: [startBeat, endBeat] (0-based ints, inclusive, end ≥ start), layer: StageLayer (required) }`. Entities materialize into every beat inside their range (all beats when `beatRange` is absent).
- `beat.inheritStage`: `"none" | "previous"` (absent = `"none"`). `"previous"` carries the previous beat's **resolved** layer set forward, so authored state accumulates across cuts.
- `beat.stageDeltas[]` (≤64) fold in order onto the resolved set (clone-on-write; untouched entities keep object identity for the GPU retention pool). Discriminated by `op`:
  - `setVisible { targetId, partId?, visible }`
  - `addParts { targetId, parts: Group3DPart[1..64] }` · `removeParts { targetId, partIds: string[1..64] }`
  - `setMaterial { targetId, partId?, colorHex?, emissiveColorHex?, emissiveIntensity? (0..10), opacity? (0..1), roughness?, metalness?, transmission? }`
  - `setAssetOverride { targetId, overrides: object }` (merged into the entity layer's `assetOverrides`)
  - `setCutaway { targetId, cutaway: Cutaway3d }` · `queueActions { targetId, actions: ActionStep[1..16] }` · `snapTo { targetId, partId?, anchor: SpatialAnchor }`
- Beat-local `layers` replace resolved entities **by layer id**. Resolution runs through one shared compiler (`resolveBeatStageLayers`), so Live Stage ≡ Storyboard ≡ MP4 ≡ Lottie ≡ CLI. Entity `assetRef` layers hydrate through Packs exactly like beat layers.

```json
{
  "stageEntities": [
    { "id": "hero_assembly", "beatRange": [0, 3], "layer": { "id": "hero_assembly", "kind": "model3d", "assembly3d": "Group3D", "coordinateSpace": "worldMeters", "shadingMode": "celQuantized", "edgeStyle": { "mode": "creaseAndHull", "colorHex": "#14161A", "lineWidthPx": 2, "creaseAngleDeg": 28 } } }
  ],
  "beats": [
    { "id": "b2", "inheritStage": "previous",
      "stageDeltas": [
        { "op": "setCutaway", "targetId": "hero_assembly", "cutaway": { "enabled": true, "mode": "plane", "normal": [0, 0, 1], "offsetStartM": 0.4, "offsetEndM": -0.05, "capColorHex": "#D97757" } },
        { "op": "setMaterial", "targetId": "hero_assembly", "partId": "core_coil", "emissiveColorHex": "#FF4500", "emissiveIntensity": 1.8 }
      ],
      "layers": [] }
  ]
}
```

### 15.2 Composable shading (`shadingMode`, `celConfig`, `edgeStyle`, `materialKeyframes`)

Authored identically on **Group3D parts, stage layers, GLB node overrides, beats, and the Skill `lookDev3d` rung**. The cascade resolves **per field**: `part > layer > beat > Skill lookDev3d > built-in` (`"pbr"` / edge `"none"`). Setting only `celConfig.bands` at layer rung does not block a beat-rung `shadingMode` — each field walks the ladder independently.

- `shadingMode`: `"pbr" | "celQuantized" | "matteClay" | "technicalFlat"`. `celQuantized` swaps to a gradient-ramp toon material; `matteClay` pins roughness; `technicalFlat` is unlit.
- `celConfig { bands: int 2..5 [3], shadowTintHex?, rimStrength: 0..1 [0.15] }`.
- `edgeStyle { mode: "none"|"crease"|"silhouetteHull"|"creaseAndHull"|"screenEdge" [none], colorHex [#111318], lineWidthPx: 0.5..8 [2], creaseAngleDeg: 5..85 [28], opacity: 0..1 [1] }`. `crease` is a derivative-normal shader patch; `silhouetteHull` adds back-side shells; `screenEdge` is a luminance Sobel post (scene-singular). **Authoring rule: hard-surface, mechanical and cutaway subjects should use `creaseAndHull`** — the hull guarantees a readable silhouette even where crease detection is timid, and the crease pass draws the panel breaks that sell the cut.
- `materialKeyframes[]` (≤16, part/layer/beat/Skill rungs): `{ atPct: 0..1 (required), colorHex?, emissiveColorHex?, emissiveIntensity? (0..10), opacity?, roughness?, metalness?, transmission? }` — OKLab-interpolated across the beat with the layer's shared easing. Keyframed slots always keep private materials (shared pool materials are never mutated).

### 15.3 Cutaway / X-ray (`cutaway3d`)

Layer field: `{ enabled [true], mode: "plane"|"boxCarve" [plane], normal: [x,y,z] [0,0,1], offsetStartM: −100..100 [2], offsetEndM: −100..100 [0], startPct/endPct: 0..1 [0/1], capColorHex?, boxSizeM?: [x,y,z], boxPath?: [x,y,z][≤16], targetPartIds?: string[≤64] }`. The plane sweeps `offsetStartM → offsetEndM` across beat progress `[startPct, endPct]` via per-material clipping planes; `boxCarve` travels a `boxSizeM` discard volume along `boxPath` (or the layer origin). Evaluation is a pure function of beat progress — scrub-exact, and non-targeted parts/layers are never clipped. The bright "cap" face is a back-face tint illusion (no solid geometry is generated). Canonical drive is the `setCutaway` stage delta (§15.1) or a Pack `assetOverrides.cutaway` (§15.9).

### 15.4 Vector × 3D fusion (`pinTo3d`, `worldPlane3d`, animated `surfaceMap`)

- `pinTo3d` (any 2D layer): `{ targetId (≤80, required), partId?, localOffsetM [0,0,0], screenOffsetPct [±50,±50] [0,0], hideWhenOccluded [false], leaderLine?: { enabled [true], colorHex [#111318], widthPx 0.5..8 [2], dotRadiusPx 0..12 [4], animatedTrim [false] } }`. The target resolves against beat layers **and persistent `stageEntities`**, using the part's *live* animated world matrix (Pivot3D, `explodeProgress`, motion keyframes included), projected through the active foreground camera every frame. Behind-camera pins hide; `hideWhenOccluded` raycasts. Stage (DOM/SVG overlay) and Export (canvas) share the same frame-% pose — scrub-exact. Pin `partId` may also address Pack sockets as `"socket:<id>"` (§15.9).
- `worldPlane3d` (on `vector`/`rig2d` layers): `{ enabled [true], worldPosition (required), worldRotationDeg [0,0,0], worldWidthMeters: 0.02..200 [1], facing: "fixed"|"billboardY"|"billboardFull" [fixed], castShadow [false], receiveShadow [false], renderResolutionPx: 128..1024 [512] }`. The layer is depth-tested inside the 3D scene and honours the host layer's authored `cutaway3d`. Authored inline or hydrated from a Pack `assetRef`.
- `surfaceMap.animated` (default `false`) + `fpsCap: int 1..30 [15]`: bounded re-rasterization of `{{t}}`/`{{frame}}` SVG surfaces at `min(fpsCap, docFps)` inside the shared 64 MB byte-LRU texture cache. Static surfaces pay zero re-raster overhead.

```json
{ "id": "callout_coil", "kind": "text", "text": "HEATING CORE",
  "pinTo3d": { "targetId": "hero_assembly", "partId": "core_coil", "localOffsetM": [0, 0.08, 0], "screenOffsetPct": [14, -10], "hideWhenOccluded": true,
    "leaderLine": { "enabled": true, "colorHex": "#14161A", "widthPx": 2, "dotRadiusPx": 4, "animatedTrim": true } } }
```

### 15.5 Living choreography (`actionClips`, `actionSequence`, multi-gait `walkDriver3d`)

- `actionClip { id (1..60), durationSec: 0.05..30 (required), loop [true], pivotTracks: { [partId]: { atPct: 0..1, posM?, rotDeg? }[] } }`; authored on layers (`actionClips[]` ≤24) or Pack `group3d` assets (§15.9, auto-wired at hydration).
- `actionSequence[]` (≤32 per layer) — discriminated by `kind`, evaluated as a pure function of `(doc, beatId, t)`:
  - `moveTo { startSec ≥0, durationSec ≥0.05, waypoints: [x,y,z][1..16], arcHeightM: 0..20 [0], clipId?, orientToPath [true], easing? }` — arc-length parameterized (constant speed, no foot-skate); the parabolic `arcHeightM` lift is applied **above** the resolved `groundSnap`/collision sole, never flattened mid-hop. **Yaw semantics: travel yaw is a delta added over the layer's authored facing — do not counter-rotate the content to compensate.**
  - `playClip { startSec, durationSec, clipId (required), speed: 0.1..5 [1], blendSec: 0..2 [0.15], surfaceVariant? }` — cosine cross-fades between clips, SLERP'd rotations, per-channel easing, from rest pose or the walking gait delta.
  - `lookAt { startSec, durationSec, pivotId (required), targetId?/targetPartId?/worldPoint?, maxAngleDeg: 5..180 [75], blendSec [0.15] }` — clamped two-axis aim at a layer, a part, or a world point.
  - `attachTo { startSec, targetId (required), socketId?, partId?, offsetM [0,0,0] }` — rides the target's **live** pose each frame (Pivot3D parents, explode progress, parent `moveTo` travel all included); `detach { startSec }` releases back to the authored path. Address Pack sockets with `partId: "socket:<id>"`. Cycles and dangling refs are diagnosed by the action-graph validator, never hung.
- `walkDriver3d { enabled [true], strideLengthM?: 0.1..10, legSwingDeg: 0..65 [28], armSwingDeg: 0..65 [20], pelvisBobM: 0..0.25 [0.03], settleIdleSec: 0.05..1.5 [0.25], joints: { legL, legR (required ≤60), armL?, armR?, head?, accessoryBounce?, gait: "biped"|"quadruped"|"avianHop"|"wheelTrack" [biped], rearLegL?, rearLegR?, wheelIds? (≤8) } }`. Every gait's phase locks to the shared arc-length LUT (zero foot-skate at any speed, exactly zero at speed 0); **omitting `gait` is byte-identical to the legacy biped driver**.

### 15.6 World atmosphere (`worldLightClock`, `fxEmitters3d`, `surfaceDecals3d`)

- `beat.worldLightClock[]` (≤16 stops): `{ atPct: 0..1, sunAzimuthDeg: −360..360, sunElevationDeg: −30..90 }` (all required) plus optional `keyColorHex, keyIntensity (0..8), ambientIntensity (0..4), shadowTintHex, skyTopHex, skyHorizonHex`. The clock drives the PBR rig lights, the cel `uCelShadowTint`, **and the physical-sky dome ramp — the sky ramp requires `background.envPreset: "physicalSky"`** (with any other preset the dome stays at its static look while lights/tint still animate). With `inheritStage: "previous"`, an absent clock inherits the previous beat's end-state seamlessly; the Skill `lookDev3d.worldLightClockDefaults` stop is the lowest rung.
- `fxEmitters3d[]` (≤16 per layer): `{ id (required), kind: "risingPuff"|"sparkBurst"|"fallingDebris"|"rain"|"snow"|"motes"|"lightShafts"|"puddles", style?: "pbr"|"cel"|"vectorCard" (inherits Skill `fxStyleDefault`), originM [0,0,0], attachTargetId?, attachPartId?, count: 1..400 [48], colorHex [#FFFFFF], secondaryColorHex?, sizeM: 0.005..5 [0.08], speedMps: 0.01..30 [1.2], spreadM: 0.01..30 [0.5], seed [1337], startPct/endPct: 0..1 [0/1] }`. One `InstancedMesh` per emitter; particle positions are a **seeded closed-form function of beat time** (mulberry32) — deterministic under arbitrary scrub, zero `Math.random`, full dispose on removal.
- `surfaceDecals3d[]` (≤16 per layer): `{ id, targetId (both required), targetPartId?, localPosM (required), localNormal [0,1,0], sizeM: [w,h] 0.01..20 (required), svgMarkup (required ≤12000), opacity: 0..1 [1], revealAtPct: 0..1 [0] }` — polygon-offset mounted (1.5 mm normal bias, Stage ≡ Export), `revealAtPct` wipes it in, and it honours the target layer's cutaway in both `plane` and `boxCarve` modes.

### 15.7 Declarative spatial anchors (`spatialAnchor`) + preflight

Layer (and Group3D part) field: `{ targetId (1..80, required), targetPartId?, socketId?, align: "onTopOf"|"under"|"insideCenter"|"flushFront"|"flushBack"|"flushLeft"|"flushRight"|"perchOn" [onTopOf], offsetM [0,0,0] }`. Anchors resolve topologically against the canonical authored AABB table in world metres (cycles, missing targets, and layers without measurable 3D bounds keep authored positions and emit structured `anchor_cycle`/`anchor_missing` diagnostics — never a hang). `lintSpatialPreflight` additionally reports `near_miss` (gap ≤ 5 mm) and shallow overlaps (≤ 5 mm) for **unanchored** pairs as `diagnostics.spatialPreflight`. Inspect any document's resolved anchors from MCP via `resolveSpatialAnchors(docJson)` (§15.10).

### 15.8 Skill v3.1 (`TasteSkillSpec.lookDev3d`)

`skillVersion: "2.0" | "2.1" | "3.0" | "3.1"` — **all four remain 100% valid**; new fields are additive-optional so a v2.0 package is never rewritten. `lookDev3d` carries the renderer defaults: `toneMapping, exposure, floorMode, lightingRig, envPreset, postFxDefaults` (unchanged) plus the v0.17 rungs `shadingMode, celConfig, edgeStyle` (the Skill rung of §15.2), `fxStyleDefault: "pbr"|"cel"|"vectorCard"`, `worldLightClockDefaults` (a single clock stop, §15.6), and `calloutGrammar { enabled, badgeBgHex?, badgeTextHex?, borderHex?, leaderColorHex?, fontRole?: "display"|"body"|"mono" }` — Skill-level defaults for `pinTo3d` callout badges/leaders; an authored per-pin `leaderLine` always wins. **Authoring rule: put look defaults in the Skill, rigs in Packs** — that split is what keeps M2M style-agnostic.

```json
{ "lookDev3d": {
  "shadingMode": "celQuantized", "celConfig": { "bands": 3, "rimStrength": 0.2 },
  "edgeStyle": { "mode": "creaseAndHull", "colorHex": "#14161A", "lineWidthPx": 2, "creaseAngleDeg": 28 },
  "fxStyleDefault": "cel",
  "calloutGrammar": { "enabled": true, "badgeBgHex": "#14161A", "badgeTextHex": "#F4EBD9", "borderHex": "#14161A", "leaderColorHex": "#14161A", "fontRole": "mono" },
  "worldLightClockDefaults": { "atPct": 0, "sunAzimuthDeg": 40, "sunElevationDeg": 35, "keyIntensity": 2.2, "ambientIntensity": 0.4 } } }
```

### 15.9 Pack v1.2 (`group3d` director fields + unified `assetOverrides`)

`packVersion` stays `"1.0"` in the wire format; v1.2 is purely additive fields. `group3d` assets gain:

- `actionClips[]` (≤24, §15.5 shape) — auto-wired onto the hydrated carrier's `actionClips` when the layer doesn't author its own.
- `gaitProfile: "biped"|"quadruped"|"avianHop"|"wheelTrack"` — auto-wired to `walkDriver3d.joints.gait` at hydration (alongside the asset's `walkJoints` hook).
- `attachSockets[]` (≤32): `{ id (1..60), parentPartId?, localPosM (required), localRotDeg? (±360) }` — materialized at hydration as generated `socket:<id>` Pivot3D parts parented to `parentPartId` (before accessory pruning, inside the 256-part cap), addressable by `attachTo`/`pinTo3d`/`spatialAnchor` as `partId: "socket:<id>"`.
- `cutawayTargets[]` (≤64 part ids) — the default `targetPartIds` for instance cutaways.

`assetOverrides` (per-instance, still zero duplicated geometry) gains: `actions[]` (≤32 `{ clipId, startSec [0], durationSec?, blendSec?, speed?, surfaceVariant? }` — appended as `playClip` steps at hydration against the asset's clips, authored `actionSequence` kept), `materialOverrides: { [partId]: { colorHex?, opacity? } }` (recolour/fade at materialize), `cutaway` (a full `cutaway3d`; `targetPartIds` default to the asset's `cutawayTargets`), and `edgeStyleOverride` (an `edgeStyle` winning over the layer edge). The **Lean Director View** emits only IDs for `actionClips`/`attachSockets`/`cutawayTargets` (the `` `actionClips`: `id`, … `` / `` `attachSockets`: … `` / `` `cutawayTargets`: … `` control lines) plus one `` `gaitProfile`: `kind` `` line — never geometry/keyframes — keeping the lean view **< 1,800 tokens**. The Edit Asset Canvas `group3d` studio previews clips live, lists sockets, scrubs the cutaway plane, and toggles the Skill-rung `shadingMode`/`edgeStyle` preview.

### 15.10 MCP + Inspector surface (23 tools)

`@m2m-studio/mcp-server` ships **23 tools** (13 in-app Co-Director parity + `validateMotionDoc`, `exportMotionDoc`, `generateVariants`, `shrinkPreviewImage` + 4 Pack tools + 2 rig2d tools + 2 stage tools). v0.17 adds **`inspectStageTopology(docJson)`** (per-beat resolved persistent stage + anchor flags + `near_miss`/overlap/anchor diagnostics, through the same compiler Stage/Export render with) and **`resolveSpatialAnchors(docJson)`** (every anchor with its resolved world position in metres). The in-app agent mirrors both (`inspectStageTopology`, `resolveSpatialAnchors`; `args: 'doc?'`). Inspector support: beat-rung `shadingMode`/`inheritStage` rows and layer-rung `visible`/`shadingMode`/`edgeStyle.mode`/`celConfig`/`cutaway3d` rows in the Advanced Engine drawers (all Undo/Redo-backed via `mutateDoc`), plus a collapsible **"v0.17 — STAGE, PINS, ACTIONS & ATMOSPHERE"** accordion summarizing entities, clock stops, pin/plane/anchor targets, sequence kinds, clip counts, gaits, emitters and decals for the selected beat/layer.

### 15.11 v0.17 authoring rules (the five that prevent 90% of wrong renders)

1. **Cascade, don't copy.** Set shading once at the highest rung that owns the decision (Skill for the film's look, beat for a sequence change, layer/part only for exceptions) — fields merge independently (§15.2).
2. **Hard-surface/cutaway → `creaseAndHull`.** Crease-only edges vanish on smooth-shaded machined parts; the hull shell guarantees the silhouette.
3. **Sky ramps need `envPreset: "physicalSky"`.** A `worldLightClock` animates lights/tint under any preset, but the dome ramp only exists on the physical-sky dome (§15.6).
4. **`moveTo` yaw is a delta; arcs ride above the snap.** Travel yaw adds to authored facing, and `arcHeightM` hops clear the resolved ground — author paths in world metres (`coordinateSpace: "worldMeters"`) and let the solver keep contact.
5. **Address sockets as `socket:<id>`; keep everything scrub-exact.** New behaviours are pure functions of `(doc, beatId, t)` with seeded constants — if a value needs `Math.random`, a clock, or a frame counter, it does not belong in the document.

