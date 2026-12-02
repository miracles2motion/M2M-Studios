# Phase 6 - Creative Intelligence & Design Quality

## Scope and Delivery Rule

Owner-agreed 2026-12-02 (see `CREATIVITY RESEARCH - Model-Independent Design Intelligence.md`):
Phase 6 is inserted after Phase 5; former Phases 6–10 renumber to 7–11. Phase 6 owns
**model-independent creative quality**: good design, backgrounds, illustration, typography
and copy, faithful to brand, regardless of which provider/model the owner configures.
The engine teaches and constrains; the model art-directs inside a dealt system.

Phase 6 starts only after Phase 5 is complete, verified and accepted, and only on the
owner's explicit start signal. The Phase Gate Rule applies in full: complete scope,
automated tests/parity/fixture, full verification suite + production build, then one
final acceptance handoff. No incremental "test this foundation" releases.

It does not include Phase 7 nested composition/cloud asset systems, Phase 8 audio
intelligence, Phase 10's full autonomy loop, or arbitrary 3D mesh generation
(TRELLIS remains parked for the owner's later brief; procedural 3D dealers, if approved,
belong to the asset phase that follows).

## What Already Exists (build on, don't rebuild)

- Layout Guard + design-richness audit (v0.07.86): collision facts, artwork-only repair,
  richness facts fed back to the model.
- Brand-origin distinction (v0.07.82, audit F15): unset vs authored brand.
- Banned-slop copy patterns in the starter-template QA gate (`scripts/check-motion-qa.mjs`).
- Curated background families/presets, typography archetypes, template composition grammar.
- Phase 4 vector engine (paths, booleans, masks, gradients, symbols) and Phase 5 motion
  vocabulary (delivered by the preceding phase).

## Engineering Checklist

- [ ] **Creative Brief artifact** (per project): subject-kind/audience classification,
      visual thesis, locked token system (palette/type/spacing roles) honoring brand origin,
      ban list + positive rules. Drafted before beats are built; persisted with the project;
      owner-editable; every agent edit validated against it.
- [ ] **Token enforcement at the executor boundary**: agent spends Brief tokens (color/type/
      spacing roles); off-brief values are mapped to the nearest token or rejected with a
      readable reason fed back to the model (same pattern as the dialect boundary).
- [ ] **Design dealers (deterministic, seeded)**: composition shells per beat role × aspect
      ratio × subject kind with protected text fields; palette dealers; background dealers
      over the preset families with per-beat variation rules; "moment" dealers dealing one
      crafted highlight per beat from the Phase 5 motion vocabulary. Same seed + brief =
      same deal; owner can re-deal.
- [ ] **Illustration construction kits** on the Phase 4 engine: named illustration style
      systems (e.g. flat-spot, halftone-line, isometric-mono, ink-sketch), semantic icon/path
      recipe library, and compound-illustration operations that emit grouped multi-part
      artwork with bound labels in one validated transaction (extending the Layout Guard's
      label/group rules). Motion-scenes library format for original reusable scenes.
- [ ] **Background & typography richness**: scene-aware background selection with guaranteed
      text-zone clarity; typographic pairing and scale enforced as roles, not raw sizes;
      cross-beat variation without identity loss.
- [ ] **Copy intelligence**: headline/voiceover writing rules (specificity, subject
      vocabulary, one idea per beat) and a copy-lint in the agent loop (banned slop phrases,
      vague claims), reported truthfully in receipts.
- [ ] **Design Verification 2.0**: scored creative QA (composition variety, brand/token
      conformance, illustration presence & grouping, type hierarchy, background richness,
      copy-lint) alongside — never replacing — the technical lint score; plus rendered-frame
      blind judging (canonical snapshots, rubric + anchor frames, builder ≠ judge, bounded
      fix rounds) before "completed" may be claimed. This closes audit F20.
- [ ] **Reference grounding**: owner-selected template/film look → extracted tokens/rules
      into the Creative Brief (principles, not copies).
- [ ] **Creative Skills packaging**: the above encoded as named, selectable skill packs
      (rules + dealers + references + checks), catalog-style, so capability is addressable
      per project/kind rather than one monolithic prompt (agentskills pattern).
- [ ] **Creative Intelligence Lab fixture** + regression/browser coverage, incl. the
      weak-model acceptance set below.
- [ ] Full release verification, incremented version and GitHub push (one acceptance handoff).

## Acceptance Criteria (the weak-model test)

Fixed diverse briefs (from the repo creativity audit): accessible community clinic,
hand-built ceramics, agricultural education, quiet memorial, financial explainer,
expressive music announcement — each built with at least two providers, one deliberately
weak/cheap. Pass bar, per film:

- Zero reading-area collisions (Layout Guard) and safe-zone clean.
- Every beat carries grouped illustration in a named style; no loose primitive soup.
- Palette/typography match the Creative Brief tokens; authored brand preserved exactly.
- No two unrelated briefs share the same layout shell + palette + background family.
- Blind-judge average ≥ 8/10 **and** human recognition of the intended subject
  (a score never substitutes for recognition, per F20).
- Truthful receipts: what was dealt, what the judges scored, what was fixed in fix rounds.

## Sequencing Notes

- Phase 5 first (motion vocabulary feeds moment dealers; its evaluator keeps
  Stage/snapshot/export judging honest).
- Phase 7 (assets) later absorbs the scenes/illustration library storage and any
  TRELLIS/procedural-3D dealer work the owner approves.
- Phase 10 (autonomy) later runs this machinery in a full plan/execute/observe/revise
  loop; Phase 6 builds the knowledge, dealers and judges it will use.
