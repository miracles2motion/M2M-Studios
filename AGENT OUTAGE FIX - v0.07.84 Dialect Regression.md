# Agent Outage Fix — v0.07.84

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
