/**
 * Phase 1 Gate 6 — Zero Doc-Drift CI Check (spec Part 10 / Part 9 manifest).
 *
 * Asserts the ENTIRE lockstep: shared version string across every prose
 * guide + llms.txt/llms-full.txt + create-a-skill-guide.md + version.json
 * (with fresh per-file SHAs), every registered agent tool documented,
 * Skill v2.1 / SceneTree / sanitizer fields present in the full guide, the
 * bundled v2.1 exemplars, and a green `build-llm-pack --check`.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CANONICAL_AGENT_TOOLS, PHASE1_TOOLS } from '../ai/agentTools';

const ROOT = path.resolve(__dirname, '../..');
const PUBLIC = path.join(ROOT, 'public');
const read = (rel: string) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string };
const [maj, min, pat] = pkg.version.split('.').map(Number);
const GUIDE_TAG = `v${maj}.${String(min).padStart(2, '0')}.${String(pat).padStart(2, '0')}`;

/** Every prose guide that must carry the shared version string. */
const PROSE_GUIDES = [
  'llms.txt',
  'llms-full.txt',
  'docs/m2m-core-guide.txt',
  'docs/m2m-small-model-guide.txt',
  'docs/m2m-overview.txt',
  'docs/m2m-project-json-spec.txt',
  'docs/m2m-design-rules.txt',
  'docs/m2m-art-director.txt',
  'docs/m2m-taste-extractor.txt',
  'docs/m2m-prompt-recipes.txt',
  'docs/m2m-import-guide.txt',
  'docs/m2m-capability-map.txt',
  'docs/m2m-create-a-skill-guide.md',
  'docs/m2m-create-a-pack-guide.md',
];

/** JSON templates are version-excluded but SHA-covered via the manifest. */
const JSON_TEMPLATES = ['docs/m2m-sample-project.txt', 'docs/m2m-schema-skeleton.txt'];

describe('Phase 1 Gate 6 — zero doc-drift (Part 9 lockstep)', () => {
  it(`stamps Guide version ${GUIDE_TAG} in every prose guide`, () => {
    expect(GUIDE_TAG).toBe('v0.14.29'); // v0.14.29 = Live-Test Bugfix (mobile Chrome Pack v1 end-to-end failures): §1 silent pack-import drop fixed — new app-level `PackImportHost` (lazy-mounted in `App.tsx` beside `EditAssetHost`, G1-safe) owns the ONE persistent shell-level `<input type="file" accept=".md,.txt,.json,.zip,text/markdown,text/plain,application/json,application/zip">` plus the review modal on every route incl. `/studio/:projectId`; the Studio banner now just dispatches `m2m:import-pack` (`packImportEvents`) instead of owning an unmountable banner-local input with a compound `.pack.md` accept (the Android picker close-with-no-event root cause; its success notice also unmounted with the banner the instant install resolved the deps); `readImportFiles` sniffs ZIP `PK` magic bytes, never filename/`file.type` (Android `content://` renames safe); success/failure always toast via `showAppToast`, exceptions never swallowed; `packStore` persistence is IndexedDB-primary (async boot load/migrate into the sync cache, localStorage fallback mirror) with `PackStorePersistenceError` + cache rollback on durable-write failure — quota failures can no longer drop a ~100KB–2MB pack silently (async IDB failures surface via `onPackStorePersistenceError`); install dispatches `m2m:packs-changed` so the open Studio session re-hydrates live and the banner dismisses without reload; §2 ONE hydration entrypoint `hydrateDocForRender(doc, registry, opts)` in `hydrateDocument.ts` (returns `{doc, hydratedRefs, missingRefs}`; `hydrateDocumentPacks` delegates) now routes Live Stage, `videoExportEngine` deliverable + canonical snapshot, AND `storyboardExport` (beat slides / storyboard columns / sheet PNG — previously normalize-only, rendering raw Zod-defaulted `#6C4CF1` cubes with invisible 2D placeholders: the Stage↔Export parity break) plus the headless CLI via storyboardExport; stored docs never mutated; pack materials overwrite the schema-stamped `material3d: pixarSoftClay` default (`DEFAULT_MATERIAL3D_PRESET` exported from motionDoc; `applyPackMaterial` in hydrateAssetRef — the old `!carrier.material3d` guards meant pack materials NEVER applied after Zod parsed the carrier); group3d/prop3d/environment assembly overwrites were already unconditional and stay so; component/vector extras anchor at the carrier `(x, y, z)` (offset from the asset frame centre 50,50 — flagship (50,50) carriers unchanged); below-`minRevision` installs count as missing (pin-aware effective registry, matching the banner); §3 Smart Placeholders are materialized render layers everywhere (no React-only DOM overlay exists in Stage): 3D refs get the FNV-1a hash-coloured Group3D box + `[missing pack] <ref>` text label; 2D refs (component/vector/cutout) now get a hash-tinted `roundedRectangle` vector frame + luminance-checked ink label at the carrier footprint (visible in Storyboard PNG/MP4, previously vanished); every placeholder shape overwrites the carrier `primitiveColor` stamp so zero `#6C4CF1` survives; §4 telemetry: `pack_import_started` {source, filename, sizeBytes, mimeType} / `pack_import_parsed` {packId, revision, assetCount, skippedBlocks} / `pack_import_committed` {packId, revision, mode} / `pack_import_failed` {stage, reason} via `recordUIEvent` from both the host (studio_banner) and Marketplace; export deliverable records hydration status (hydrated vs Smart-Placeholder counts + refs) in diagnostics.warnings; §5 regression gates wired into `check:all`: `packLiveParity` (5 tests — import stamps proven, zero-#6C4CF1 + FNV colours + labels/frames before install, full overwrite incl. 52→50 accessory-subtree prune/surface variant/pose+pivots/materials after, Stage===Export deep-equal + storyboard/engine source drift guards, below-pin placeholders) and `packImportHost` (3 tests — persistent input outside banner, type:"" ~95KB-class generated pack → modal → install → banner dismissal + toast + telemetry + live re-hydration, same-file reselect, quota-throw → explicit toast/`pack_import_failed{persist}` + rollback); `check:all` EXIT 0 (290 files / 2837 tests); v0.14.28 = Import & Doc Parity hotfix (carried on the v0.14.27 audit branch; the version hook required a fresh delivery number): §1 `isRetiredAsset` in `src/ops/creationPolicy.ts` now exempts a `model3d` layer carrying a valid Pack `assetRef` with no explicit `assembly3d` (same non-null `parsePackAssetRef` check as hydration) — previously every `assetRef`-only layer was rejected as a retired "(3D preset)" before hydration, so documented Pack film examples could not import; explicit retired `assembly3d` still rejects; E2E gated in `docExampleImportGate` (missing-pack import + installed hydration + retired-still-rejects); §2 doc/validator parity in lockstep: project-spec §1 gains `packDependencies`, §3 gains `assetRef`/`assetOverrides`; `pbr.attenuationDistance` corrected 0–100 → 0.01..10 (schema truth); Group3D `explode` corrected to `startPct` 0..0.95 / `endPct` 0.05..1 / `scaleMul` 0.1..3; bounds documented (`watermark.opacity` 0.2..1, `parts3d[].scale` 0.01..10 alongside already-correct `geometrySegments` 8..128, `rigDefinitions[].parts[].sizePct` 2..200, `vectorStrokeWidth` 0..24); Appendix A extractor in `scripts/build-llm-pack.mjs` gains `vectorPrimitive`; `vectorModifiers[].targetFill` verified to accept BOTH paint object and legacy hex string (union in `vectorModifierSchema` — no code change); §3 near-miss healing in `healImportCandidate` (`src/export/projectJson.ts`) with visible non-blocking warnings via `peekImportHealWarnings`/`drainImportHealWarnings`: disabled-watermark `opacity` 0 → 0.2 floor, rig `shape2d: "roundedRect"` → `"roundedRectangle"`, Group3D part `scale` components in (0, 0.01) → 0.01, `explode.endPct` < 0.05 → 0.05 only when `startPct` still precedes it (otherwise the schema stays loud); §4 permanent anti-drift gate `docExampleImportGate` (15 tests, runs inside `check:all`): extracts every complete MotionDoc JSON fence from the pack guide (§§2/3/7/8 incl. the `assetRef`-without-`assembly3d` regression shape), each flagship `## 3. Film Usage` example (imported before AND after install, hydrated against the registry), project-spec and llms-full, and asserts zero failures through the real `importProjectJson`; §3.3 `liveBlend` snippet gated inside a minimal valid beat in both `targetFill` forms; §5 llms rebuilt (`llms-full` 237,195B); `check:all` EXIT 0 (288 files / 2829 tests); v0.14.27 = dependency-audit chore (main spotless before v0.15.0): jsdom ^26.1.0 → ^31.3.0 clears the parse5 HIGH (GHSA-wp8c-jm64-5g84 — jsdom ≤27 pinned vulnerable parse5 7/8); npm overrides for the vite-plugin-pwa → workbox-build chain (glob ^15.0.14 under workbox-build, minimatch ^11.0.27 under glob) clear GHSA-3g3m-2fjr-6pw4 + GHSA-g3hv-75wg-m249 + GHSA-c859-jr93-m5j4; `npm audit` now reports 0 vulnerabilities at every severity; vite build + PWA precache identical (75 entries); `skillPreviewGallery` zero-length expectations updated for jsdom 31 cssstyle (`0px`); `check:all` EXIT 0 (287 files / 2814 tests); v0.14.26 = Packs Phase 3 (ecosystem: flagship starter packs + MCP pack surface + Co-Director Lean injection): three built-in flagship `.pack.md` exemplars in `public/packs/` (`deskbot-studio` group3d+prop3d+vector, `sunlit-oasis-adventure` group3d+char3d+cutout+component+environment, `paper-moon-theatre` vector+component+prop3d+environment — all seven kinds covered), machine-validated (zero parse errors, lossless round-trip via `diffPacks`, every asset hydrates, Lean <1,800 tokens) by new `flagshipPacks` gate; `src/packs/flagshipPacks.ts` metadata drives the Marketplace Packs-tab "Flagship starter packs" section (one-click fetch+validate+install, `.pack.md` download) in both empty and populated library states; MCP server 15→19 tools (`inspectPackCatalog`, `exportPackMarkdown(packId, mode)`, `importPackMarkdown(markdown)`, `resolvePackDependencies(doc)` over the flagship catalog via `packMarkdownIO` + `hydrateAssetRef` dependency reports), 7→10 resources (`m2m://packs/index.json`, templated `m2m://packs/{id}/pack.md` + `m2m://packs/{id}/director.md`), prompt renamed `create-a-pack` → `create-pack-v1` (spec name, args unchanged); package description + llms/capability/overview/import-guide counts synced to 19/10/5; Co-Director Lean injection: `packDirectorContextForDoc` in `src/ai/buildContext.ts` injects the installed pinned pack's Lean Director View into single-beat and batched build contexts (assetRef-only stamping instruction; pinned-but-missing packs degrade to a Smart-Placeholder note; pack-free docs byte-identical), gated by `packDirectorContext`; pack guide §15 documents flagships/MCP/Lean injection; llms.txt + docs counts synced; v0.14.25 = Packs Phase 2 PR 2 (per-kind Edit Asset studios + revision-sync prompt): new validated ops in `src/packs/assetEditing.ts` — `updateChar3dProportions`/`updateChar3dHair`/`updateChar3dOutfit`/`updateChar3dSeed`/`updateChar3dLocomotion` (creates locomotion with schema defaults), `updateAssetFace` (char3d/cutout paint + toggles), `updateCutoutRig` + `updateCutoutWalkSpeed`, `updateVectorPart` (animatable-part label/channels), `updatePropMaterial` (group3d `defaultMaterial3d` + prop3d `material3d`), `updateEnvironmentAtmosphere` (seeded ink FX toggles); additive `material3d` preset on `prop3dAssetSchema` applied at hydration when the carrier layer does not pin one; `substitutePropScript` exported from `hydrateAssetRef.ts` so the Prop Studio Pre-Flight compiles the exact renderer string via `compileParametric`; new `src/packs/revisionGuard.ts` — pure `pinDriftReport` (declared `packDependencies[].minRevision` vs installed registry, referencing-layer counts) + monotonic non-destructive `applyPinnedRevision`/`applyAllPinnedRevisions`, surfaced by new `PackRevisionSyncBanner` in the Stage ("Update pin to rN" via undoable `mutateDoc` / "Keep pinned rM" session dismiss; pins are a floor, never a lock, never auto-raised, never lowered); `outdatedPackPins` added to `hydrateAssetRef.ts`; EditAssetCanvas gains Character Studio (seed/proportions/hair/outfit/locomotion sliders), Cutout Studio (height/walk speed/angles/shadow/rim), shared Face studio, Vector animatable-part rail (labels + channel toggles), 16-preset material swatch picker, Prop Pre-Flight, Dark/Light 2D preview via `MiniStageThumbnail` for vector/component/environment (light ground = pale `customBgColor` beat override), and environment Atmosphere FX toggles feeding the 2D still; pack guide §14 documents the studios + pins; gates `assetEditing`/`editAssetCanvas` (PR 2 cases) + new `revisionGuard`; v0.14.24 = Packs Phase 2 PR 1 (visual Edit Asset Canvas, group3d Assembly Studio): new `src/packs/assetEditing.ts` pure validated edit operations (part transforms/colours, colour-slot pinned↔`{{palette.*}}` retargeting, accessory defaults, pose pivots, surface-variant SVG channels incl. over-budget rejection, `replaceAssetInPack` revision+1 — every edit re-validated against `assetDefinitionSchema`, inputs never mutated); new `src/packs/EditAssetCanvas.tsx` isolated studio (live `ThreeVolumetricStage` turntable fed a one-beat synthetic doc hydrated from the DRAFT asset with Pack Skill v3 `lookDev3d` applied, camera presets + free-orbit, surface-variant pills + Edit-SVG drawer, colour-slot swatches, accessory switches, pose presets + per-joint Pivot3D sliders with save-into-pose, part numeric editors, explode scrubber, char3d/cutout expression pills + prop3d param sliders preview, undo/redo stacks, Save via store update with guaranteed monotonic revision, `.pack.md`/`.zip` export from draft); new `src/packs/EditAssetHost.tsx` app-level host mounted in `App.tsx` behind the `m2m:edit-pack-asset` request event (missing-pack explanation card); entry points — PackLibraryPane per-asset Edit button + Inspector `PackAssetEditRow` ("Edit Asset in Pack", disabled with reason when the pack is uninstalled); Co-Director serialization gained `assetRef`/`assetOverrides` (v0.14.23 audit fix carried in this line); pack guide §13 documents the canvas; gates `assetEditing`/`editAssetCanvas`; v0.14.23 = Packs Phase 1 PR 2 (unified import + placeholders + dual guides): new `src/packs/packStore.ts` localStorage pack library (+ `.zip` binary sidecar, `m2m:packs-changed` live-refresh event, `useInstalledPackRegistry` hook); new `src/packs/hydrateDocument.ts` document hydration pass (identity fast-path for ref-free docs, per-beat environment background application) + deterministic Smart Placeholders (FNV-1a hash-coloured Group3D box + `[missing pack]` DOM label, never throws); `hydrateAssetRef` ctx gains `packBinaries` so `prop3d` customGlb resolves `glbDataUrl` from bundle payloads; new `src/packs/packImport.ts` unified intake (strict pack sniff so SKILL.md `id:` frontmatter is never misread as a pack, JSZip `.zip` extraction of `.pack.md` + GLB/texture payloads, legacy skill-markdown/JSON-pair/openui-1.0 routing through the existing compilers, `buildPackZip` exporter); Marketplace `+ Import Skill / Pack` button (zip-aware accept), `PackImportReviewModal` (what's-inside + field-level `diffPacks` + Update vs Copy), `PackLibraryPane` Packs tab (asset catalog, copy-assetRef snippets, `.zip` re-export, remove); Stage wiring — StageViewport hydrates via the registry hook and renders `MissingPackBanner` (one-click Import Pack to hydrate, live placeholder swap), videoExportEngine hydrates identically in `exportStudioDeliverable` + `renderCanonicalBeatSnapshot` (Stage↔Export parity); dual guides — new `public/docs/m2m-create-a-pack-guide.md` (versioned, manifest-covered, §7 worked example machine-validated, embedded mirror in `src/packs/packAuthoringGuide.ts`, Marketplace Pack Guide download) + Skill guide gains the Skill v3 & Packs graduation section; MCP server 15 tools/7 resources/5 prompts (new `m2m://docs/create-a-pack-guide.md` resource + `create-a-pack` prompt, package description corrected to real counts); docs pipeline — pack guide joins `version.json` manifest (39 files), `llms.txt` index + MCP counts, Appendix A extractor gains `assetKind (7)`/`colorBindingMode (2)`/`prop3dSourceKind (3)` from `packSchema.ts`; gates `packStore`/`hydrateDocument`/`packImport`/`packUi` + MCP catalog; v0.14.22 = Packs Phase 1 PR 1 (core pack engine): new `src/types/packSchema.ts` — Skill v3 additive blocks (`skillLookDev3d` toneMapping/exposure/lightingRig/envPreset/floorMode/postFxDefaults/inkShortProfile, `skillCameraGrammar`, `skillAudioIdentity`, `skillV3PayloadSchema` passthrough so v2.0/v2.1 validate untouched) + `TasteSkillSpec` optional v3 fields; unified `AssetDefinition` discriminated union (group3d with surfaceVariants/accessoryToggles/exposedPivots/posePresets/worldScaleMeters/walkJoints, validated parts3d via the live Group3DPart schema incl. geometrySegments>=8; char3d; vector with animatableParts; prop3d parametricScript/group3d/customGlb+gltfHeroRig+exposedParams; component; cutout; environment) + `colorBindingMode` pinned-vs-paletteToken slots + `PackManifest` (packVersion 1.0, binaryAssets relative paths) + `packAssetRef`/`parsePackAssetRef`; additive MotionDoc fields `packDependencies`/`assetRef` (`<packId>/<kind>/<assetId>`) + `assetOverrides` (surfaceVariants/colorSlots/accessories/pose/pivots/explodeProgress/expression/locomotion/wordTimings/slots/paramValues/partOverrides); new `src/packs/packMarkdownIO.ts` — strict js-yaml frontmatter parser + `m2m-skill`/`m2m-asset:<kind>:<id>` fence extraction with per-block zod diagnostics (never throws), Lean Director View exporter (fences stripped, <1,800-token budget guarded by `estimateTokens`) and lossless Full exporter, field-level `diffPacks`, deterministic `mergePackUpdate` (update bumps revision, copy renames), `detectImportFormat`/`isPackMarkdown` sniffing for the unified import entrypoint, and the legacy `skillToPackManifest` adapter (Skill v2.0/v2.1 components → kind:component assets); new `src/packs/hydrateAssetRef.ts` — pure deterministic hydration (deep-clone, group3d colorSlots pinned-locked vs `{{palette.*}}` token resolution, surfaceVariant surfaceMap swaps, accessory sub-tree pruning, posePreset + explicit pivot merge, prop3d `{{param}}`/slot script substitution, char3d/cutout rig+face materialization with locomotion/expression/wordTimings overrides, vector/component/environment layer expansion with slot text + partOverrides) + PackRegistry/missing-dependency reporting/placeholder decisions + FNV-1a `surfaceVariantHash`/`assetInjectionKey` GPU pooling keys; gates `packSchema`/`packMarkdownIO`/`hydrateAssetRef`; v0.14.21 = Layer 2 PR C (CustomGlb gltfHeroRig + proof JSON + Inspector/Co-Director/docs sync): new `src/stage/three/gltfHeroRig.ts` binds CustomGlb armatures to rigMath via authored `boneMap` (canonical → glTF node, Mixamo-style aliases as fallback; Z-delta rotations composed onto captured rest quaternions, closed-form and scrub-exact), optionally restyles materials with `createStyledToonMaterial` (originals restored on dispose) and mounts a face3d shell on the resolved head bone; `gltfHeroRigSchema` (facingOffsetRad/boneMap/overrideMaterialWithToon/attachFace3d/faceAnchorOffset/locomotion) gated on model3d+CustomGlb in both hosts (`isGltfHeroRigLayer`, sig-scoped binding, per-frame update after `evaluateUploadedGlbMotion`, dispose on rebuild/eviction/unmount); actor-relative camera anchor generalised to char3d heroes (`heroCameraAnchorAt` reads char3dRig locomotion via `locomotionPoseAt` — cut-out beats byte-identical); proof example `docs/examples/ink-short-sh02.json` (DARK_RIFT + char3dRig + face3d focused→glow + full atmosphere + native stroked captions, zero external URLs; import + deterministic-pose gated by `inkShortSh02Example`) and `gltfHeroRig` suite (synthetic armature: alias/boneMap resolution, determinism, material swap/restore, face attach, dispose finality); Inspector AdvancedEngineSection rows for char3dRig (seed/height/hair/outfit), faceRig style/defaultExpression, inkShortProfile Fresnel fields + atmosphere toggles, and gltfHeroRig controls (parity-validated against live schemas); Co-Director catch-22 closed — `buildContext` injects the inkShort block (rewritten for Layer 2: DARK_RIFT, Fresnel fields, char3dRig as the recommended standalone mode, atmosphere, gltfHeroRig, both examples) from prompt/plan intent on blank canvases in both single-beat and batch builders (`signalsInkShortIntent`, gated in `architectureV2`); docs sync — §3b What's-new gains v0.14.16–18 + v0.14.19–21 entries, Part 6 import-guide foreground list gains ParametricScript3D/Group3D/char3dRig/cutoutRig/gltfHeroRig, capability map gains the Stylized 3D Characters + seeded atmosphere entries, project-json-spec §13 gains DARK_RIFT/Fresnel/atmosphere, explicit camera precedence (camera3dPath > splineStops>=2 > movePreset > move), §13.5 char3dRig, §13.6 gltfHeroRig, §13.7 traps (native captions require kind:"text"; prefer char3dRig for standalone imports), prompt-recipes Recipe 12; Appendix A enum index gains faceExpression (4) + canonicalBoneName (34) via builder extraction; v0.14.20 = Layer 2 PR B (parametric 3D character rig + seeded ink atmosphere): new `src/stage/three/char3d.ts` builds a self-contained stylized hero from sculpted Three.js geometry (lathe head with animeSharp/ligneClaire profiles, tapered capsule limbs + joint spheres, layered 360-degree hair — back shell spans phi [-0.46pi,+0.46pi] around -X so the +X face stays 100% unobstructed at any orbit angle, spikyAnime seeded cones/brimmedCap/bob/shortCrop, fitted trenchCoat (highCollar/coatTails/trim)/apronShirt/jacket/tunic shells over an undershirt core, up to 12 bone-attached accessories) posed every frame by the pure `rigMath` kinematics in the section 4.1 contract (metres, ground y=0, forward +X, up +Y, character-left -Z, joint rotations about +Z); the face rides `face3d` (skipOutline shell, state-keyed canvas texture, lip-sync via the shared `getCutoutFaceState` viseme evaluator); `layer.char3dRig` (`char3dRigSchema`, seed default 42, proportions/hair/outfit/accessories/locomotion additive) gated by `isChar3dRigLayer` with precedence char3d > cutout > procedural rig — `buildRigGroup3d`/`poseRigGroup3d` untouched; segment lengths scale with authored `height` relative to the 1.88 m reference hero (exact at spec defaults); new `src/stage/three/inkAtmosphere3d.ts` (mulberry32-seeded rain LineSegments closed-form in t with a 0.72s-seed-wiggle ripple loop, drifting motes Points, additive light-shaft planes, portal disc + ring + shard swirl at profile pos/radius, ripple puddles; `inkAtmosphereFxSchema` blocks with authored seed overrides; skipOutline everywhere; handle-tracked disposal); identical Stage/Export parity via `createChar3dRig3d`/`createInkAtmosphere3d` (Stage engine-state caches with dispose-on-park retention + unmount/project-switch teardown; export `prepareChar3dRigs` awaited before Frame 0 in both deliverable + snapshot paths, per-frame blocks reuse cached groups, eviction + dispose cover both handle maps and the atmosphere); coDirectorBrain rig_anchor allowlist += char3dRig; `isInkOutlineSkipped` honours the unified `skipOutline` flag in both outline passes; gates `char3d`/`inkAtmosphere3d`; v0.14.19 = Layer 2 PR A (Part 0 live fixes + additive schemas + pure math + Fresnel rim): actor-relative travelling cameras — `resolveBeatCameraStops(beat, aspect)` compiles `movePreset` around the beat hero layer's world anchor (`heroCameraAnchorAt`: staged origin + walkRange travel at each stop's progress + focal-driven frustum contraction) and re-anchors every stop per-progress/per-focal with vertical offsets rescaled by the world-height ratio, so LOW_HERO_SYMMETRIC/PUSH_INTO/ORBIT/TOPDOWN_GRAPHIC/FACE_PUSH_TO_EXTREME keep a walking actor framed (aspect threaded through `resolveCameraStopList`/`sampleStopsForFocus`/`resolveCameraWorldData`/`evaluateDynamicFocus`; absent aspect or hero = legacy origin framing byte-identical; `splineStops` precedence untouched); native caption parity — stroked `textRole:'caption'` layers keep their authored fill (`resolveLayerTextInk` exemption: the glyph outline carries contrast, so gold is never swapped to near-black ink), shared `resolveInkCaptionStroke` (2x authored width, round joins, miterLimit 2, stroke-before-fill in the export canvas and Stage CSS), safe bounds (`inkCaptionSafeMaxWidthPx` 920-master-px cap + `inkCaptionFontFloorPx` 44px/3.2mu floor; export shrink-to-fit balanced two-line wrap, Stage maxWidth + font-floor mirror) so captions never clip at screen edges; cut-out GPU leak closed — `cutoutLayerSignature` excludes opacity and both hosts sign the RAW authored layer, evaluated opacity rides `handle.update(state.opacity)` over tracked card materials, the live Stage DISPOSES parked cut-out rigs in `flushPendingRetention` instead of dormant-retaining their canvases forever, and part textures landing after dispose are freed immediately; `inkLookPresets` wired into both hosts (profile shadow hex tints the shared shadow floor when `inkShortProfile` is present) + new DARK_RIFT cinematic recipe; `scripts/render.mjs` threads the full `applyLoudnessMaster` payload (measured/final LUFS + correction passes) into `report.mastering`; additive schemas — `inkShortPalette` += DARK_RIFT, `inkShortProfile` += Fresnel rim fields (rimColorHex/rimStrength .35/rimPower 3.8/edgeLow .68/edgeHigh .84/darkScale .68/toonSteps 3) + seeded `atmosphere` blocks (`inkAtmosphereFxSchema`), `faceExpression` (neutral/smirk/focused/glow) + mouth-cue expression/blink/look fields, `rigFace` style/paint/toggles/defaultExpression, `canonicalBoneName` (34) + `actorLocomotion` (distance-locked walk spec); new pure modules `src/stage/three/seededRng.ts` (mulberry32 seam over the canonical engine3d stream), `src/stage/three/rigMath.ts` (Williams 8-key cycle + cyclic Catmull-Rom, ankle compensation, exact ground-contact pelvis drop, trailing-velocity moveWeight settle, volume-preserving squash, `locomotionPoseAt`), `src/stage/three/face3d.ts` (512x512 state-keyed CanvasTexture face painter with animeSharp/ligneClaire plugins, spec key `style|mouth|blink|expression|lookX|lookY`, headless 1x1 DataTexture fallback, `skipOutline` curved shell); `toon3d.createStyledToonMaterial` (tight Fresnel band `smoothstep(edgeLow,edgeHigh,pow(1-NdotV,rimPower))`, luminance darkScale clamp, collision-free `toon-rim-` cache key, flat-colour preservation) + `addToonOutlines` skipOutline guard; gates `rigMath`/`face3d`/`toon3dRim`; v0.14.18 = Ink-Story-Shorts PR 3/3 (Phase 5 native captions + broadcast loudness + Phase 6 example proof): new `src/text/inkCaptionPreset.ts` (buildInkCaptionLayers chunks faceRig.wordTimings into ordinary editable caption text layers of at most captionStyle.maxWordsPerChunk words with first-start/last-end inSec/outSec windows; resolveInkCaptionStyle reads inkShortProfile.captionStyle; deterministic, malformed timings dropped), additive glyph-outline layer fields `textStrokeHex`/`textStrokePx` (authored at the 1080 master, scaled by mu/10.8) rendered identically in StageViewport CSS (-webkit-text-stroke + paintOrder) and the export canvas (strokeText before fill; absent fields render byte-identically), schema-driven AdvancedEngineSection fields for cutoutRig/faceRig/inkShortProfile/movePreset shown only when authored (selects gain a "(none)" clear option; parity-gated by v01212AgentUiParity), headless `scripts/render.mjs --lufs` + `scripts/lib/loudnessMaster.mjs` (two-pass loudnorm with measured linear gain, EBU-R128 output verify + retarget loop to ±0.5 LU over max 3 passes, libx264 crf20/maxrate18M/bufsize36M, MP4-only, mastering summary in the hash report; unit-gated in test:release), OffscreenThreeExportRig.prepareCutoutRigs awaited in the CLI hash pass, worked example `docs/examples/ink-short-s01.json` (9.6s, 1080x1920, 24fps, GOLDEN_SUN, 22 words / 7 chunks / 5 beats; import + caption-parity gated by inkShortExample); v0.14.17 = Ink-Story-Shorts PR 2/3 (Phase 2 cut-out billboard rig + Phase 4 ligne-claire recipes): new `src/stage/three/cutoutRig3d.ts` (`resolveTurnaroundView` azimuth basins front ≤22.5°/threeQuarter ≤67.5°/profile ≤112.5°/back threeQuarter ≤157.5°/back=front-mirrored with signed flip side + elevation; layered torso/head/eyes/mouth×5/arms/legs/overhead cards + flat cobalt ground shadow, shoulder-seam arm tuck, overhead pitch-tilt tiltStartDeg→overheadSwapDeg then overheadCard swap, crisp fixed-size `svgRasterSizePx` SVG rasterisation never Chromium 300×150, SRGB + toneMapped:false flat colour, alphaTest 0.5 + renderOrder, manifest merge with inline views winning, blob:/data:/relative asset URLs, procedural Canvas2D ligne-claire fallback, never-rejecting `ready`, dispose via dispose3d; pure `getCutoutFaceState` wordTimed/amplitude + seeded blink, `computeCutoutRigScale` widthPct-literal shared verbatim, `cutoutWalkPhaseAt` + walkRange travel), `isCutoutRigLayer` in `rigStage3d.ts` (buildRigGroup3d/poseRigGroup3d untouched; cutoutRig wins over the 3D rig per layer), identical wiring in ThreeVolumetricStage (StageEngine handle cache, retention/unmount/project-switch disposal) and OffscreenThreeExportRig (`prepareCutoutRigs` awaited before Frame 0 in deliverable + snapshot paths, 3D gates include cutoutRig), new `src/stage/three/inkLookPresets.ts` (GOLDEN_SUN/BLUE_MOON/CUSTOM + addInkOutlines skip policy; toon3d untouched), gates `cutoutRig3d`/`inkLookPresets`; v0.14.16 = Ink-Story-Shorts PR 1/3 (schema + pure logic, zero render risk): additive MotionDoc fields — `rigFace.visemeMode|wordTimings|mouthCues|blinkSeed`, `layer.cutoutRig` (multi-view 2D cut-out billboard spec) + `layer.faceRig`, `beat.camera.movePreset` (11 travelling moves; `splineStops` always wins) and top-level `inkShortProfile` (GOLDEN_SUN/BLUE_MOON/CUSTOM palette, ligne-claire outline ink/thickness, caption style, targetLufs -16); pure `src/audio/lipSyncVisemes.ts` (letter->viseme heuristic `o/u/w round, e/i/y wide, m/b/p closed, a/h open`, word-window tiling, half-open `getMouthShapeAt`, integer-hash `getBlinkStateAt` — zero Math.random/Date.now); pure `src/stage/inkCameraPresets.ts` compiling all 11 presets into the EXISTING `CameraStop[]`/`sampleCameraStops` pipeline (no second camera system), `t0/durationSec` remap so `beat[0].t > 0` stays finite + strictly increasing, TOPDOWN_* keep elevation >= 52 deg with a non-degenerate lookAt basis, unknown preset warns once and yields [], `evaluateBeatLandingError` for render QA; `resolveBeatCameraStops` wired into all three cameraStops3d read sites (3D scene + DOF data path) so Stage/export/DOF cannot disagree; Co-Director rig_anchor allowlist += cutoutRig/faceRig; gates `lipSyncVisemes`/`inkCameraPresets`/`inkShortSchema` (80 cases); v0.14.15 = Procedural-PBR shader-compilation fix (Caliber 02 v2 live-WebGL2 follow-up): `PBR_APPLY_COLOR` passed `uPbrSeed` into `pbrBrushStreak` but the uniform was never declared in `PBR_UNIFORMS_GLSL`, so EVERY injected fragment shader failed to compile (`'uPbrSeed' : undeclared identifier` -> three `VALIDATE_STATUS false` -> the program never links) and `case_barrel`, both straps, all four lugs, `bridge_barrel`, `bridge_train`, `ratchet_wheel`, `mainplate_disc` and `crown_head` drew NOTHING while plain `MeshPhysicalMaterial` siblings in the same ParametricScript3D group rendered normally (jsdom cannot see it: no GL context ever runs there); `uPbrSeed` is now declared and populated with a stable per-finish hash, `renderer.debug.onShaderError` is installed on the export rig and the Stage and drains into `diagnostics.warnings` through `takeShaderFailureWarnings()` beside `takeWasmFallbackWarnings()` so a Flight Recorder export names the dead material instead of shipping blanks; source-level gate `v01415ShaderSafety.test.ts` (63 cases: every preset and every brush x pattern combination must inject a fragment shader with no undeclared `uPbr*`/`vPbr*` token) plus headless Playwright `npm run check:shaders` (`scripts/shaderCheck.mjs`: 0 shader compile / program link / GL errors and non-empty rendered pixels for `case_barrel`, `bridge_barrel`, `mainplate_disc`, `strap_bot` across brush {straight,spun,sunburst} x pattern {stripes,checker}); v0.14.14 = ParametricScript3D geometry/pose patch (Caliber 02 live-WebGL2 follow-up): `revolve()`/`lathe` closes an OPEN profile whose two ends both sit off the axis last->first instead of capping both ends to the axis — those axis-fans filled the hole, so `bezel_gold`/`bezel_steel`/`case_gold_1` built SOLID DISCS (r=0 where the author drew r=17) that painted an opaque plate over the sapphire crystal and the skeleton dial; `explode.offset` and `motionKeyframes` pos* are divided by the parametric root's unit-fit scale (the `group.scale = 1 / maxExtent` fit is tagged `m2mUnitFitScale`) so authored part translations land at full authored size in the layer frame instead of being shrunk ~55x (a `crystal_assy +0.88` reached the stage as 1.6% of the model and every `group()` assembly stayed sealed at rest); `scripts/storyboard.mjs` headless 3-frame Storyboard PNG harness for the verification pass; v0.14.13 = ParametricScript3D renderer patch (3 live mobile-WebGL2 bugs): brushed_steel black/white static fixed by forcing three's anisotropy OFF wherever the geometry has no usable `uv` (a zero-length `getTangentFrame` made `D_GGX_Anisotropic` divide by `a2 * dotNH^4` -> Inf/NaN pixels; gold/fabric have no anisotropy and stayed clean) plus a live `uPbrBrush` satin grain (it was declared and populated but never read), analytic AA for hard `stripes`/`checker` bands, guarded `pow`/`normalize`/`inversesqrt` and finite albedo/roughness clamps; `glass`/`water` presets floor `transmission` at 0.92 when `pbr.transmission` is omitted, every `transparent` flip now bumps `material.version` (three's `#define OPAQUE` is a program parameter, so a stale program forced `diffuseColor.a = 1.0` and the crystal rendered as a solid disc) and `glbNodeOverrides[].opacity` lifts the node's `renderOrder` for hero glass; `group(path, …)` containers are registered in an explicit node-override index and their rest pose is primed ONCE at build time (after the Z-up->Y-up bake and unit fit) so mounting on a frame where `explodeProgress` is already 1 cannot freeze the exploded pose as rest; v0.14.12 = Hardening & Diagnostics Parity + 4 live-WebGL2 addendum fixes: loft() equal-length 3D-ring evaluation on any progression axis (§3.2b), diagnostics.scriptErrors/parametricPreFlight/warnings + parametric_compile render diagnostic + honest opLog qaScoreAfter on a failed ParametricScript3D compile, project-switch GPU teardown (surface + procedural-PBR caches, dormant/layer/prewarm/warm groups), procedural PBR highp + clamped derivatives/NaN-safe normals for mobile brushed metal, pbr.transmission preserved by the schema with mat("glass")/node opacity routed through the <=0.25 gem fast-path vs >0.25 hero-glass pass, real group(path, members, pivot) containers so glbNodeOverrides explode drives them, stop-level focusTarget/lookAtTarget keep lagSec 0-0.5; v0.14.11 = live-Android-Chrome Showcase/Watch fixes: cutBreakdownMs telemetry on webgl3d_telemetry (workerWait/groupBuild/pmremBake/compileAsync/firstRender/textureDelta/envKey), per-beat windowed frameMaxMs + hitch warning (no session latch), open-time PMREM pre-bake moved after engine creation + bakedEnvKeys dedupe + enabled-only backgroundOverride keys (Beat 2 #E5B95C hits at the cut), compile-queue no longer idle-starved (0 ms macrotask + compile against fgScene) with uncompiled groups held out of the draw and deferred beat-cut retention, open-time 1-beat-per-macrotask shader warm pass for Beats 2..N kept alive in warmGroups, plane2dForegroundBlurPx so a macro frustum no longer blurs the 2D typography plane (Beat 1 '13-Line Gear Train'), shared CanvasTexture trio per (preset,seed,size) for procedural PBR (Watch 153 -> ~15 textures); v0.14.10 = doc-sync audit: Wave 3A/3B/3C + v0.14.9 authoring contracts written back into the prose pack (spec §1.2/§5b toneMapping+exposure+bloomThreshold+hero shadows/SSAO+transmission fast-path+physicalSky, §2.2/§10 CameraRig v2 splineTiming/inheritFromPreviousBeat/frameTarget/screenOffset/handheldRig/collisionAvoidance/12-tap lagSec/thin-lens macro DOF + widened camera2dPath, §3.2b four live runtime rules incl. Z-up→Y-up and node>script>layer precedence, Part 8 v0.14 Wave 2–3 capability section + 24 presets + telemetry fields, Appendix A toneMapping/splineTiming/collisionAvoidance, Quota-Saver batch 2–3/call); v0.14.09 = v0.14.08 live-Android-Chrome hotfix: beat-cut retention (no dispose of outgoing groups + idle compileAsync slices + 250ms stall resync + env PMREM pre-bake), procedural-PBR program sharing (1 opaque + 1 glass class) + surface/decal texture cache with dispose-on-evict, Group3D InstancedMesh radialArray + static BatchedMesh + low-transmission gem guard, glbNodeOverrides spin-pivot about the baked-vertex bbox centre + material precedence (node > script > layer), physicalSky dome behind solid bgOverride + ceramic key dim for AgX, crease-aware extrude bevel normals + thin-lens macro DOF CoC (Stage = Storyboard PNG), 1000/fps frame budget + beat-cut hitch warnings; v0.14.08 = Wave 3 (Part 0 live-render fixes + 3A AgX/softbox/HDR-bloom/macro-shadows/smooth-normals + 3B InstancedMesh/BatchedMesh/compileAsync/disposal + 3C CameraRig v2 arcLength/frameTarget/causal-lag/handheld/clearance + 2.5D rotX/rotZ/followTarget); v0.14.07 = v0.14.05 live-test repair: HeroCanvas invisible artboard + top-left view-space artLayers (aspect-true on 9:16/4:5/1:1/16:9), SkillComponent never collapses to 0 layers, conversational Hey/fence recovery, scoped build retry + strict 1:1 plan coverage, Quota-Saver batch 2–3/call, Vision-Critic auto-trigger; v0.14.06 = ParametricScript3D end-to-end Stage/Export wiring (mount gates + upload-slot restriction + Pre-Flight card + shader metalness fix + E2E); v0.14.05 = import guard derives from assembly3dSchema (ParametricScript3D + [x,y,z] stop healing); v0.14.04 = in-app Co-Director §3.2b parity + physicalSky env wiring (dome/rig, no studio fall-through) + envPreset schema/prompt lockstep + v0.14.03 docs parity; v0.14.03 = Wave 2 G5-G8 (kernel matrix, pre-flight, procedural PBR/sky, MCP batching) + docs sync; v0.14.02 = Wave 2 generators + evaluator G5 signed off; v0.14.01 = ParametricScript3D AST/pipeline parser + manifold-3d WASM kernel; v0.14.00 = Wave 1 gates G1-G4
    for (const rel of PROSE_GUIDES) {
      const text = read(rel);
      expect(text, `${rel} missing shared version`).toContain(GUIDE_TAG);
    }
    // JSON templates stay pure JSON (no version line) — covered by manifest SHAs.
    for (const rel of JSON_TEMPLATES) {
      expect(() => JSON.parse(read(rel)), `${rel} must remain valid JSON`).not.toThrow();
    }
  });

  it('version.json matches package.json and every manifest SHA/byte count is fresh', () => {
    const manifest = JSON.parse(read('version.json')) as {
      appVersion: string;
      guideVersion: string;
      files: Array<{ path: string; bytes: number; sha256: string }>;
    };
    expect(manifest.appVersion).toBe(pkg.version);
    expect(manifest.guideVersion).toBe(GUIDE_TAG);
    expect(manifest.files.length).toBeGreaterThanOrEqual(30);
    for (const entry of manifest.files) {
      const abs = path.join(PUBLIC, entry.path.replace(/^\//, ''));
      expect(fs.existsSync(abs), entry.path).toBe(true);
      const buf = fs.readFileSync(abs);
      const sha = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
      expect(buf.length, `${entry.path} bytes`).toBe(entry.bytes);
      expect(sha, `${entry.path} sha`).toBe(entry.sha256);
    }
    // The new skill guide ships alongside the pack.
    expect(fs.existsSync(path.join(PUBLIC, 'docs/m2m-create-a-skill-guide.md'))).toBe(true);
  });

  it('documents every registered agent tool in llms.txt and llms-full.txt (PHASE1_TOOLS = 10)', () => {
    expect(PHASE1_TOOLS).toBe(10); // 11 registered − generateBeatLookDevStudies (Phase 2)
    expect(CANONICAL_AGENT_TOOLS).toHaveLength(11);
    const index = read('llms.txt');
    const full = read('llms-full.txt');
    for (const tool of CANONICAL_AGENT_TOOLS) {
      expect(index, `llms.txt missing ${tool.name}`).toContain(tool.name);
      expect(full, `llms-full.txt missing ${tool.name}`).toContain(tool.name);
      expect(full.length).toBeGreaterThan(1000);
    }
    // Tool contracts stay in lockstep with the registry description text.
    expect(full).toContain('composeBeatFromSceneTree');
    expect(full).toContain('runVisionStoryboardCritic');
    expect(full).toContain('reflowFilmOrientation');
  });

  it('llms-full.txt carries the v0.13 schema fields, enums and sanitizer guarantees', () => {
    const full = read('llms-full.txt');
    // SceneTree + HeroCanvas authoring spec
    expect(full).toContain('sceneTree');
    expect(full).toContain('StageRoot');
    expect(full).toContain('HeroCanvas');
    expect(full).toContain('autoSplitToStack');
    expect(full).toContain('0..1000');
    expect(full).toContain('hero:<beatId>:<canvasId>');
    // Optical typography
    for (const label of ['display', 'headline', 'title', 'subtitle', 'body', 'mono', 'caption']) {
      expect(full, `typeScale ${label}`).toContain(label);
    }
    expect(full).toContain('maxLines');
    expect(full).toContain('1.4mu');
    // Skill v2.1 fields
    expect(full).toContain('skillVersion'); // JSON or TS style both acceptable
    expect(full).toMatch(/skillVersion["']?\s*[:=]?\s*["']2\.1["']/);
    expect(full).toContain('Skill v2.1');
    expect(full).toContain('byAspectRatio');
    expect(full).toContain('responsive');
    expect(full).toContain('visualCriticRubric');
    expect(full).toContain('maxHeadlineWordsByAspectRatio');
    // Lossless sanitizer guarantees
    expect(full).toContain('radiusPx');
    expect(full).toContain('circle');
    expect(full).toMatch(/never a rounded|NEVER `roundedRectangle`|never `roundedRectangle`/i);
    expect(full).toContain('APPROVE TO BUILD');
    // Camera-safe + critic + ratchet
    expect(full).toContain('3–97%');
    expect(full.toLowerCase()).toContain('contact sheet');
    expect(full).toContain('replaceBeatAtomic');
  });

  it('create-a-skill-guide.md teaches orientation-polymorphic Skill v2.1 with canonical enums', async () => {
    const guide = read('docs/m2m-create-a-skill-guide.md');
    expect(guide).toContain(GUIDE_TAG);
    expect(guide).toContain('skillVersion: "2.1"');
    expect(guide).toContain('skillVersion: "2.0"'); // legacy template retained
    expect(guide).toContain('grid.byAspectRatio');
    expect(guide).toContain('plates[].flow');
    expect(guide).toContain('autoSplitToStack');
    expect(guide).toContain('minWidthPx');
    expect(guide).toContain('maxWidthPctByAspectRatio');
    expect(guide).toContain('visualCriticRubric');
    expect(guide).toContain('maxHeadlineWordsByAspectRatio');
    expect(guide).toContain('upgradeSkillToV21');
    // Zero legacy enum traps: no easeOutExpo template values, no widescreen-only widths.
    expect(guide).not.toContain('easing: easeOutExpo');
    expect(guide).toContain('easing: easeOut');
    // In-app downloadable guide constant stays in lockstep with the file.
    const { M2M_CREATE_SKILL_GUIDE_MD } = await import('../marketplace/skillAuthoringGuide');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('Skill v2.1 — Orientation-Polymorphic');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('skillVersion: "2.1"');
    // Skill guide graduates readers to Skill v3 / Packs (v0.14.23).
    expect(guide).toContain('Skill v3 & Packs');
    expect(guide).toContain('m2m-create-a-pack-guide.md');
    expect(guide).toContain('+ Import Skill / Pack');
  });

  it('create-a-pack-guide.md teaches Pack v1 assetRef contracts and stays mirrored in-app', async () => {
    const guide = read('docs/m2m-create-a-pack-guide.md');
    expect(guide).toContain(GUIDE_TAG);
    expect(guide).toContain('packVersion: "1.0"');
    expect(guide).toContain('m2m-asset:<kind>:<id>');
    expect(guide).toContain('assetRef');
    expect(guide).toContain('assetOverrides');
    expect(guide).toContain('{{palette.accent}}');
    expect(guide).toContain('geometrySegments >= 8');
    expect(guide).toContain('Smart Placeholder');
    expect(guide).toContain('+ Import Skill / Pack');
    expect(guide).toContain('Lean Director View');
    expect(guide).toContain('Edit Asset Canvas');
    expect(guide).toContain('Save to Pack');
    // The worked example in §7 is machine-valid (real fences, schema-clean pack).
    const section7 = guide.slice(guide.indexOf('## 7. A full worked example'), guide.indexOf('## 8. Using assets'));
    const { parsePackMarkdown } = await import('../packs/packMarkdownIO');
    const exampleDoc = section7.slice(section7.indexOf('---\n'));
    const parsed = parsePackMarkdown(exampleDoc);
    expect(parsed.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
    expect(parsed.manifest?.id).toBe('deskbot-studio');
    expect(parsed.manifest?.assets).toHaveLength(1);
    expect(parsed.manifest?.assets[0]?.kind).toBe('group3d');
    // In-app downloadable guide constant is an exact mirror (modulo its header line).
    const { M2M_CREATE_PACK_GUIDE_MD } = await import('../packs/packAuthoringGuide');
    expect(M2M_CREATE_PACK_GUIDE_MD).toContain('Pack v1 + Skill v3');
    expect(M2M_CREATE_PACK_GUIDE_MD).toContain('geometrySegments >= 8');
    expect(M2M_CREATE_PACK_GUIDE_MD).toContain('Smart Placeholder');
    // llms.txt index + version manifest carry the pack guide.
    expect(read('llms.txt')).toContain('m2m-create-a-pack-guide.md');
    expect(fs.existsSync(path.join(PUBLIC, 'docs/m2m-create-a-pack-guide.md'))).toBe(true);
  });

  it('bundled reference skills ship as live v2.1 exemplars (swiss + every 2d+3d package)', () => {
    const index = JSON.parse(read('docs/skills/index.json')) as {
      guideVersion: string;
      skills: Array<{ id: string; dimensionProfile?: string }>;
    };
    expect(index.guideVersion).toBe(GUIDE_TAG);
    expect(index.skills.length).toBeGreaterThanOrEqual(10);

    const upgraded = ['swiss-brutalist-grid', 'editorial-daylight-glass', 'obsidian-macro-hardware', 'organic-bioluminescence-sheet3d'];
    for (const id of upgraded) {
      const md = read(`docs/skills/${id}/SKILL.md`);
      expect(md, `${id} SKILL.md`).toContain('skillVersion: "2.1"');
      expect(md, `${id} v2.1 section`).toContain('Skill v2.1');
      expect(md).toContain('visualCriticRubric');
      expect(md).toContain('byAspectRatio');
      expect(md).toContain('responsive');
    }
    const swiss = JSON.parse(read('docs/skills/swiss-brutalist-grid/skill.json')) as Record<string, unknown> & {
      grid: { byAspectRatio?: Record<string, unknown> };
      visualCriticRubric?: string[];
      copyRules: { maxHeadlineWordsByAspectRatio?: Record<string, number> };
      components: Array<{ responsive?: { sizing: string } }>;
      plates: Array<{ flow?: string; byAspectRatio?: Record<string, unknown> }>;
    };
    expect(swiss.skillVersion).toBe('2.1');
    expect(swiss.grid.byAspectRatio?.['9:16']).toBeDefined();
    expect(swiss.grid.byAspectRatio?.['16:9']).toBeDefined();
    expect(swiss.visualCriticRubric?.length).toBeGreaterThanOrEqual(3);
    expect(swiss.copyRules.maxHeadlineWordsByAspectRatio?.['9:16']).toBe(6);
    expect(swiss.components.every((component) => component.responsive?.sizing)).toBe(true);
    expect(swiss.plates.every((plate) => plate.flow && plate.byAspectRatio)).toBe(true);
    // Remaining bundled packages stay importable (v2.0-compatible either way).
    for (const skill of index.skills) {
      const md = read(`docs/skills/${skill.id}/SKILL.md`);
      if (md.includes('skillVersion:')) {
        expect(md, skill.id).toMatch(/skillVersion:\s*"2\.[01]"/);
      }
    }
  });

  it('build-llm-pack --check is green (fresh manifest, enum index, twins)', () => {
    const result = spawnSync('node', ['scripts/build-llm-pack.mjs', '--check'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain('[docs:check] OK');
    expect(`${result.stdout}${result.stderr}`).toContain(GUIDE_TAG);
  });

  it('in-app prompts stay in lockstep with the Part 9 contract', async () => {
    const { buildCoDirectorSystemPrompt } = await import('../ai/coDirectorBrain');
    const prompt = buildCoDirectorSystemPrompt({
      project: {
        doc: { beats: [], globalLayers: [], format: { aspectRatio: '16:9' }, brandKit: {} },
        intentLedger: { beats: [], decisions: [], openQuestions: [] },
        aiFlightLog: [],
      } as never,
      selectedBeatId: null,
      selectedLayerId: null,
    });
    for (const tool of ['inspectSkillCatalog', 'composeBeatFromSceneTree', 'renderStoryboardContactSheet', 'runVisionStoryboardCritic', 'replaceBeatAtomic']) {
      expect(prompt, `prompt missing ${tool}`).toContain(tool);
    }
    expect(prompt).toContain('never a text-Judge retry loop');
    expect(prompt).toContain('must never appear in film copy');
  });
});
