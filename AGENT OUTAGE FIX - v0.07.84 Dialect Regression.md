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
