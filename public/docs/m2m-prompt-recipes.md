# M2M Studio — Prompt Recipes (for humans working with any AI)

> **Guide version: v0.14.02** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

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
the exported MotionDoc." — 13 tools, 6 resources, 4 prompts; LLM-backed tools
(look-dev, vision critic) answer with a requiresStudioSession envelope.
```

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
