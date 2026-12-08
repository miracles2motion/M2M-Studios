# M2M Studio — Prompt Recipes (for humans working with any AI)

> **Guide version: v0.09.100** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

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
