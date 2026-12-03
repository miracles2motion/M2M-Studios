# Agent Outage Fix — v0.07.84

> **Historical fix record:** dialect repairs from this outage are shipped evidence, not an active backlog. Regressions/remaining agent-contract reliability map to R4; end-to-end Wisp and autonomy acceptance gates map to R0.5/R0.6 in [`REMAINING-WORK.md`](REMAINING-WORK.md).

## Symptom (owner exports, v0.07.83 / f873c2c)
Every Co-Director transaction from a real provider (meta-ai/muse-ember-1.0) was rejected:
`Edit rejected: Supply a property patch object.` — and, once past that, raw Zod dumps
(`widthPct` must be ≤ 96; `vectorFill` expected object, received string). No edit ever applied.

## Root cause
The executor (`applyStudioEdits`) required the wrapped shape `{"patch": {...}}` for
patchProject/patchBeat/patchLayer, but the generated system prompt never stated that shape —
it documented wrappers only for create operations and referred to `patchProject.audio`, so
models naturally sent the bare patch object. Deeper in the same transactions, models emitted
a consistent non-canonical dialect the strict schemas rejected outright: bare hex-string
paints (`vectorFill: "#F4EEE3"`), full-bleed `widthPct: 100` (schema max 96), `fontSize`/
`color`/`textAlign`/`rotation`/`heightPct` layer fields, free-form beat roles
(`material`/`light`/`close`/…), beat `name` instead of `displayName`, `camera: {move, intensity}`,
`patchBeat` carrying a full `layers` list, and free-form `audio.bpm` (e.g. 92 vs the 97/110/120/128 union).

## Fix
- `src/ai/studioEdits.ts`: accept both `{"patch": {...}}` and the bare patch object; translate
  the observed model dialect into canonical fields at the decode boundary (hex paints → paint
  objects, widthPct clamped to 8..96 with centre-based full-bleed backgrounds, fontSize→fontSizeMu,
  color→customColor, textAlign→align, rotation→rotationDeg, spring entrances→popSpring, beat-role
  aliases, name→displayName, camera move/intensity→preset/zoom, BPM snapped to nearest supported
  tempo, patchBeat layer upserts, unwrapped createBeat/createLayer fallbacks). Unsupported
  properties still reject, now with readable field-level messages instead of raw Zod JSON.
- `src/openui/motionStageLibrary.ts`: the StudioEdit system-prompt contract now states the exact
  `{"patch": {...}}` shape with an example, canonical paint/width/text field shapes, and the
  exact beat-role enum, so models are told the contract up front.
- `src/__tests__/agentDialectRegression.test.ts`: 8 regression tests replaying the flight-log dialect.

## Verification
- All six rejected `rawModelOutput` transactions replayed verbatim from the three exported
  projects now compile and apply (4–6 beats, up to 43 layers) — previously 0 of 6 applied.
- `npm run check:all`: pass — version metadata, release tests, TypeScript, design tokens,
  starter-template motion QA, 213 unit tests (26 files, incl. 8 new), production build.
- Browser e2e could not run in this sandbox (Playwright Chromium download is blocked here);
  CI runs `npm run test:browser` on the delivery. No live paid-provider request was made;
  verification replays the exact recorded provider outputs from the owner exports.

## v0.07.85 follow-up (second owner export batch at v0.07.84, build 7d73fe5)

The .84 fix landed partially: wrapped `{"patch": ...}` transactions committed live, but two failure modes remained in the new exports:
1. Object-wrapped text colors — `customColor: {"color":"#hex"}` and `{"colorTone":"custom","color":"#hex"}` — rejected as "customColor: Expected string, received object" (2 of 3 .84 flights).
2. One bare-patch rejection that does not reproduce against the shipped code in replay (wrapped retry by the user committed), proving the agent must not dead-end on a single imperfect draft.

Fixes:
- `normalizeLayerDialect` unwraps object-wrapped `customColor`/`color` values (color/hex/value + optional colorTone).
- Patch/options arguments tolerate JSON-string encodings at every entry point.
- **Self-correction loop** (`AgentRailPanel`): a rejected EditBatch is returned to the model with the exact validation reason and canonical shapes (max 2 corrections), logged honestly per attempt. Nothing is applied until a draft validates.
- Verbatim replay: all 9 rejected EditBatch transactions across all five owner exports now apply in their correct base context.

## v0.07.86 follow-up — layout intelligence, Safe Zone honesty, single-voice playback

Owner field test of v0.07.85 (two "what is an API" films) showed transactions applying but quality failing:
artwork/labels colliding with text (including a dark connector line through request text), Safe Zone fit
scattering layers onto other text, flat primitive-soup illustration with heavy near-black outlines and
stamped-identical titles, and playback starting in a browser voice then switching to the neural voice
while the agent claimed completion before synthesis finished.

Fixes (deterministic guards + model feedback, no hardcoded content):
- **Layout Guard** (`src/ops/layoutGuard.ts`): measured-box analysis flags artwork covering/crossing text,
  text-on-text collisions and lines through words; label-on-card and same-group composition are exempt.
  Repair moves only artwork (never text/backgrounds/locked), minimally, or shrinks it once.
- **Agent loop**: after each applied edit, measured overlap + design-richness facts are fed back to the
  model for up to two self-refinements; the deterministic guard then repairs what remains and the receipt
  says so. Receipts now also state when voiceover clips still need synthesis instead of implying done.
- **Composition intelligence** in the Co-Director/StudioEdit contract: grid planning, labels inside and
  above their artwork with shared groupId, compound grouped illustrations (2–4 layers), stroke discipline
  (no heavy near-black outlines), ≥2 text sizes per beat, varied title structure.
- **Safe Zone fit rewritten**: groups move as rigid units, text-priority minimal translations scored so
  reading-area overlap can never increase, art-only shrink as last resort, and a hard no-worse guarantee
  (reverts if collisions would grow). The shipped "Written Alive" template depends on the fitter at
  import; the motion-QA gate still passes 100/100.
- **Voice honesty**: with the neural engine selected, unsynthesized beats stay silent during playback
  (no browser-voice fallback); when the final clips land during playback, playback restarts from the top
  so a film is only ever heard in one voice.
- Regression suite `src/__tests__/layoutGuard.test.ts` (5 tests). Full suite: 28 files / 221 tests green.
