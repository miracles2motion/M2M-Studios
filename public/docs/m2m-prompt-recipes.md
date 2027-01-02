# M2M Studio — Prompt Recipes (for humans working with any AI)

> **Guide version: v0.17.05** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

Copy a recipe into ChatGPT, Gemini, Claude, Kimi — any AI. First give the AI
the knowledge pack (paste `llms-full.txt`, downloadable from M2M under
**AI → Teach any AI**, or point it at https://m2m-studios.vercel.app/llms.txt),
then use a recipe.

---

## Recipe 1 — Full film from an idea

> Using the M2M Studio specification and sample project I gave you, create a
> motion film about **[TOPIC]** for **[AUDIENCE]**. **[DURATION]** seconds,
> **[1:1 / 9:16 / 16:9]**, **[narrated in a warm voice / music only]**.
> Brand colours: **[HEX, HEX]**. Must show these facts/numbers exactly:
> **[LIST]**. Structure: hook, premise, 3 mechanism beats, consequence, CTA.
> Follow the design rules and lock a Taste Skill: restrained camera grammar,
> single motion signature, spoken-words-only narration, grouped pills/cards,
> counting numbers. Run the self-check list, then return
> **one JSON file only** — no explanation inside the file.

## Recipe 2 — Fix a rejected import

> M2M Studio rejected the JSON with this error: **[PASTE ERROR]**.
> Fix only what that error names, using the specification. Return the
> **complete corrected JSON file only**.

## Recipe 3 — Restyle an existing film

> Here is an exported M2M project JSON: **[PASTE]**. Keep every beat, layer
> id and text identical. Change only: background preset to **[PRESET]**,
> brandKit colours to **[HEX…]**, and camera moves to match the chosen Taste
> Skill's restraint (holding `static` or a gentle `pushIn` on 2D UI/editorial
> beats). Return the complete JSON file only.

## Recipe 4 — One beat, perfectly built

> Using the M2M spec, author **one beat** (a JSON object with `id`, `role`,
> `durationSec`, `camera`, `layers`) showing **[IDEA]**. Include a grouped
> pill component (background + centred label sharing one `groupId`) and, if
> there is a hero number, a counting `metric`. Return only the beat object.

## Recipe 5 — Music-only kinetic type film

> Using the M2M spec, create a music-only kinetic-typography film about
> **[TOPIC]**: every `voiceoverLine` empty and `audio.voiceoverEnabled`
> false. 8 beats, typewriter and scrambleDecode entrances on alternating
> beats, highlight bars behind the two biggest headlines, one CountdownTimer
> beat before the CTA. Return one JSON file only.

---

## Recipe 6 — Responsive SceneTree + HeroCanvas film (compiles to both 16:9 and 9:16)

```
Build a 6-beat film about "How elevators work" as a SceneTree film:
each beat is a `sceneTree` StageRoot with `flow: "autoSplitToStack"`:
a Column of Text nodes (typeScale: display/headline/body, maxLines 3 —
NEVER raw fontSizeMu) on the left, and a HeroCanvas on the right whose
artLayers use the 0..1000 local artboard (vector glyph + one model3d
specimen), groupId hero:<beatId>:<canvasId>. Include one Metric beat and
one Widget (OdometerStat) beat. After building, run reflowFilmOrientation
to 9:16 and confirm every text id survives — then reflow back to 16:9.
```

## Recipe 7 — Skill v2.1 responsive card recipe

```
Author a Skill v2.1 package (skillVersion: "2.1") named "field-lab-notes":
grid.byAspectRatio with 9:16 (columns 2, marginPct 8) and 16:9
(columns 6, marginPct 8) bands; plates[0].flow = autoSplitToStack with
per-orientation byAspectRatio (9:16 maxHeadlineWords 6, 16:9 10);
components sized with responsive { sizing: "fill", minWidthPx: 280,
maxWidthPctByAspectRatio: { "9:16": 84, "16:9": 38 } }; a4-line
visualCriticRubric of observable checks; copyRules
.maxHeadlineWordsByAspectRatio {"9:16": 6, "16:9": 10}. Use canonical
enums only (easing: easeOut — never easeOutExpo).
```

## Recipe 8 — traceImageToVectors cel-art workflow

```
Take the uploaded ink drawing on layer "concept-sketch" and run
traceImageToVectors with mode "celArt" (auto background isolation,
maxColors 6, fidelity 85). Emit grouped cubic-Bezier vector layers with
the traced palette, hide the source raster (opacity 0), and keep the
outer silhouette intact — no specks < 15px², ≤12 layers. Then place the
traced group inside the beat's HeroCanvas (0..1000 artboard) so reflow
keeps it aspect-locked.
```

## Recipe 9 — Drive a live Studio session over MCP

```
Connect your agent to the M2M Studio MCP Server (v0.13.3 shipped):

  stdio:   npm run mcp:stdio          # local CLI transport
  HTTP:    npm run mcp:http            # Streamable HTTP → POST http://localhost:8787/mcp

Claude Code / Gemini CLI (mcpServers) or Cursor (.cursor/mcp.json):
  "m2m": { "command": "npx", "args": ["tsx", "/path/to/M2M-Studios/mcp-server/src/index.ts"] }

Then ask: "List the M2M resources, read m2m://docs/llms-full.txt, compose these two
SceneTrees with composeBeatsFromSceneTrees, reflow the film to 9:16, and validate
the exported MotionDoc." — 23 tools, 10 resources, 5 prompts (19 since v0.14.26; the rig2d pair `importLayeredSvgToRig2d`/`inspectRig2dControls` added in v0.16.2; the stage pair `inspectStageTopology`/`resolveSpatialAnchors` added in v0.17.5 — v0.17 authoring: persistent-stage cutaway and living diorama, project-JSON spec §15 + the two gated fixtures in docs/examples/); LLM-backed tools
(look-dev, vision critic) answer with a requiresStudioSession envelope.
```

## Recipe 10 — Compact parametric hero object (ParametricScript3D, v0.14)

```
Instead of stacking dozens of Primitive3D JSON blocks for one complex hero object,
ask for ONE compact script (15-40 lines), e.g.:

  "Build the hero as assembly3d ParametricScript3D — a 20-tooth gear stacked with a
   threaded bolt through a beveled plate, all steel, 15-40 lines:
   g = gear("gear", 20, 0.05); plate = bevel(3) box("plate", 0.4, 0.05, 0.4);
   bolt = threadedBolt("bolt", 0.04, 0.18); .pbr({ preset: "steel", wear: 0.3 })
   — then show me the pre-flight warnings."

Then: fix every pre-flight warning (near_miss / missed_cut / open_at) BEFORE
requesting a Vision Critic pass — a warned mesh wastes the vision round trip.
Batch variants (aspect/finish/parameter swaps) with the MCP generateVariants tool
in ONE call instead of N edits; hand vision critics shrinkPreviewImage output
(<=700 KB, alpha-safe) rather than full-res frames.
```

## Recipe 11 — Ink-Story-Short: 9:16 ligne-claire cut-out short (v0.14.16)

Ask for a flat 2D *ligne-claire* short with word-timed lip-sync and travelling
camera moves, then return ONE MotionDoc JSON. Every key below is optional and
additive — omit what you do not need and the project still imports cleanly.

```json
{
  "title": "Fresh Bread",
  "format": { "aspectRatio": "9:16", "fps": 24 },
  "inkShortProfile": {
    "palette": "GOLDEN_SUN",
    "outlineInkHex": "#0B0B0B",
    "outlineThickness": 0.006,
    "preserveFlatColor": true,
    "targetLufs": -16,
    "captionStyle": { "fontFamily": "Poppins", "fontWeight": 700, "fontSizePx": 80, "fillHex": "#DCA906", "strokeHex": "#0B0B0B", "strokePx": 6, "yPct": 0.8, "maxWordsPerChunk": 4 }
  },
  "beats": [
    {
      "id": "beat-1",
      "durationSec": 2.4,
      "camera": { "movePreset": "LOW_HERO_SYMMETRIC" },
      "layers": [
        {
          "id": "b1-actor",
          "kind": "rig_anchor",
          "x": 50, "y": 55, "z": 10, "widthPct": 42,
          "cutoutRig": {
            "manifestUrl": "/assets/character/manifest.json",
            "height": 1.75,
            "facing": [1, 0, 0],
            "overheadSwapDeg": 52,
            "tiltStartDeg": 28,
            "shadowColorHex": "#263A7A",
            "svgRasterSizePx": 512,
            "proceduralFallback": true
          },
          "faceRig": {
            "visemeMode": "wordTimed",
            "blinkSeed": 42,
            "wordTimings": [
              { "word": "Fresh", "start": 0.1, "end": 0.45 },
              { "word": "bread", "start": 0.48, "end": 0.85 }
            ]
          }
        }
      ]
    }
  ]
}
```

**Rules that keep this valid**

- `camera.splineStops` **always wins** over `camera.movePreset`; author stops only when you need a bespoke path. The 11 preset names are `ORBIT`, `WHIP`, `PUSH_INTO`, `LOW_HERO_SYMMETRIC`, `POINT_PULLBACK_WHIP`, `SMEAR_WHIP_REVEAL`, `TOPDOWN_SPIN_ROLL`, `TOPDOWN_GRAPHIC`, `CORRIDOR_PUSH_INTO`, `CRANE_OVER_FOLLOW`, `FACE_PUSH_TO_EXTREME`.
- Mouth shapes are exactly `rest`, `closed`, `open`, `wide`, `round`. With `visemeMode: "wordTimed"`, `wordTimings` (max 2000) drive the mouth; `mouthCues` (max 4000) let you hand-author an override. Silence between words reads as `rest`.
- `blinkSeed` 0–999999 makes blinks deterministic — the same seed blinks identically in Stage and in the exported MP4.
- `views` on `cutoutRig` accepts any subset of `front`, `threeQuarter`, `profile`; each part value is a 0–512 char asset URL (`/assets/…`, `blob:` or `data:`). **Never invent a `manifestUrl`** — leave it out and `proceduralFallback: true` draws crisp Canvas2D *ligne-claire* parts instead.
- `overheadSwapDeg` (30–85, default 52) swaps the billboard to a flat overhead card so `TOPDOWN_GRAPHIC` never collapses it into a sliver; `svgRasterSizePx` (128–1024, default 512) keeps SVG parts sharp instead of Chromium's 300×150 default decode.
- `preserveFlatColor: true` keeps authored hex out of ACES tone mapping, and `targetLufs: -16` is the loudness target for `npm run render -- --lufs -16`.

## Recipe 12 — Ink/3D character short: char3dRig hero + DARK_RIFT atmosphere (v0.14.21)

Ask for a cinematic 9:16 ink short with a parametric 3D character (no
external assets), seeded rain/motes/portal atmosphere, and native stroked
captions, then return ONE MotionDoc JSON. This is the Layer-2 default mode:
`char3dRig` is pure JSON with zero URLs, so the file imports anywhere.
Worked example: `docs/examples/ink-short-sh02.json`.

```json
{
  "title": "The Gate Turns Blue",
  "format": { "aspectRatio": "9:16", "resolutionTier": "1080p", "fps": 24 },
  "background": { "family": "solid", "preset": "solidColor", "customBgColor": "#05070D", "stageMood": "obsidianInk", "toneMapping": "agx" },
  "inkShortProfile": {
    "palette": "DARK_RIFT",
    "rimColorHex": "#22D3EE", "rimStrength": 0.85, "rimPower": 3.8,
    "edgeLow": 0.68, "edgeHigh": 0.84, "darkScale": 0.68, "toonSteps": 3,
    "preserveFlatColor": false, "targetLufs": -16,
    "atmosphere": {
      "rain": { "enabled": true, "count": 420, "seed": 101 },
      "motes": { "enabled": true, "count": 140, "seed": 202 },
      "lightShafts": { "enabled": true, "count": 5, "seed": 303 },
      "portalDisc": { "enabled": true, "pos": [-24, 5.5, 0], "radius": 6.2, "shards": 12, "seed": 404 },
      "puddles": { "enabled": true, "count": 10, "seed": 505 }
    }
  },
  "beats": [
    {
      "id": "beat-1", "role": "hook", "durationSec": 3.2,
      "camera": { "movePreset": "LOW_HERO_SYMMETRIC", "focalLengthMm": 24 },
      "layers": [
        {
          "id": "b1-hero3d", "kind": "rig_anchor", "name": "Stylized 3D Lead",
          "x": 50, "y": 54, "z": 10, "widthPct": 46,
          "char3dRig": {
            "seed": 77,
            "proportions": { "height": 1.88, "heads": 7.5 },
            "hair": { "style": "spikyAnime", "colorHex": "#151A26", "spikes": 18 },
            "outfit": { "style": "trenchCoat", "coatColorHex": "#141821", "trimColorHex": "#22D3EE", "highCollar": true, "coatTails": true },
            "locomotion": { "startPos": [-4.8, 0, 0], "endPos": [-1.4, 0, 0], "speedMps": 0.6, "facing": [1, 0, 0] }
          },
          "faceRig": { "style": "animeSharp", "visemeMode": "wordTimed", "defaultExpression": "focused", "blinkSeed": 19,
            "wordTimings": [{ "word": "Every", "start": 0.05, "end": 0.35 }, { "word": "hunter", "start": 0.38, "end": 0.78 }] }
        },
        {
          "id": "b1-cap-1", "kind": "text", "name": "Caption 1", "text": "Every hunter",
          "textRole": "caption", "x": 50, "y": 80, "z": 20, "widthPct": 85, "align": "center",
          "fontSizeMu": 5.8, "fontWeight": 700, "colorTone": "custom", "customColor": "#F8FAFC",
          "textStrokeHex": "#05070D", "textStrokePx": 6, "inSec": 0.0, "outSec": 0.9
        }
      ]
    }
  ]
}
```

**Rules that keep this valid**

- **Prefer `char3dRig` over `cutoutRig` for standalone imports** — pure JSON,
  zero external URLs. `cutoutRig` needs hosted SVGs or `proceduralFallback: true`.
- **Captions are real `kind: "text"` layers** (`textRole: "caption"`,
  `textStrokeHex`/`textStrokePx`, `inSec`/`outSec`) — `captionStyle` alone
  renders nothing.
- Camera precedence: `camera3dPath` > `splineStops` (≥2) > `movePreset` >
  `move`. Presets re-anchor around the walking hero automatically.
- `char3dRig.locomotion` is distance-locked: the hero arrives after
  `distance / speedMps` seconds (cap with `walkUntilSec`) and idles in place.
  Keep `seed` fixed per character so rebuilds are identical.
- `faceRig.defaultExpression`: `neutral` | `smirk` | `focused` | `glow`
  (use `glow` for the close-up payoff beat); `wordTimings` drive the mouth.

## Tips that measurably improve results

- **Attach the sample project** (`m2m-sample-project.txt`) — AIs imitate
  structure far better than they follow prose alone.
- **Name exact numbers** and insist hero numbers be `metric` layers.
- **State runtime + beat count**; AIs pace better with both.
- **Ask for the self-check**: "Confirm the active Taste Skill is locked, cameras
  are restrained, narration is speakable, and components are grouped — then
  return the file."
- If the AI answers with a plan instead of JSON, reply: **"Good. Now return
  the single JSON file."**
