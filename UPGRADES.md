# Global 3D and 2D architecture upgrades

Branch: `arena/02d49b81-m2m-studios` · base: `c06e88e2d448b97d85755ac4751e0123839f79c9`.

## Workflow and audit

- Preserve valid existing MotionDoc JSON and existing visual defaults. Do not introduce shape/object-specific hardcodes. The four pre-existing logo/favicon PNG changes are unrelated and are not part of these upgrades.
- Audit before implementation; mark an item **done** only after its runtime, tests, guide synchronization and independent commit/push are complete. Vercel deployment is the only remote check to wait for between upgrades. GitHub checks are inspected and patched together only after all upgrades are complete.
- The prior fix PR #58 was verified merged into `main` at `a4f6bde8679dffcb906a99a0f78ae952f93c8370`; the working branch was fast-forwarded to that exact commit and tag `v0.10.95` was created and pushed to it.

| ID | Classification | Scope and evidence from audit | Status |
| --- | --- | --- | --- |
| U1 | Existing, upgrade | Spherical/masked point sampling. Full-domain equal-area lattice/random/Poisson, explicit mode forwarding, independent 15% shell; guide/prompt synchronized. | Done — v0.10.96; 11 focused tests and typecheck passed. |
| U2 | Existing, upgrade | Group3D sampling preserves the same transformed geometry and shared frame; clamped per-part minimum fractions; Sheet3D/Text3D kind parity; closed Tube3D seam and validation. | Done — v0.10.98; 31 focused tests and typecheck passed. |
| U3 | Existing, upgrade | Combined SVG contours use recursive even/odd containment across paths, independent nested islands, safe SVG wrappers, and normalization before uniform depth/bevel. | Done — v0.10.99; 23 focused tests and typecheck passed. |
| U4 | Existing + new | Opt-in `edgeEmphasis` (0..1) allocates sharp creases/open boundaries; dynamic point-cloud depth bounds refresh on formation changes; optics remain object-local across sources. | Done — v0.11.00; 33 focused tests and typecheck passed. |
| U5 | New + existing integration | `renderPlane` and document/beat `foregroundSplitZ` split WebGL into behind/above passes; aboveBeat globals and post-FX remain above; legacy behind default preserved. | Done — v0.11.01; 32 focused tests and typecheck passed. |
| U6 | Existing + new | Four deterministic HDRI presets and environment intensity in Stage/export, legacy reflectionEnv preserved; torusKnot primitive and Group3D parts with knotP/knotQ/tubeRadius. | Done — v0.11.02; 29+26 focused tests and typecheck passed. |
| U7 | Existing, upgrade | 2D clipContent now supports cornerRadiusPx and vector masks; static/keyframed 2D rotations and perspective are shared; Canvas export uses deterministic projective mesh warping. | Done — v0.11.03; 20 focused tests and typecheck passed. |
| U8 | Existing, upgrade | Shared deterministic motion-blur pose sampler includes keyframes, parent motion, entrance and drift dx/dy/dScale/dRot; Stage/export render ghost trails and use document FPS, with legacy 13–16 samples accepted/capped. | Done — v0.11.04; 15 focused tests and typecheck passed. |
| U9 | Existing, upgrade | Arbitrary solid document/beat colors (including color-only shorthand), flat Stage/Canvas parity and accessible palette; wide roles/world beats preserve 130–500 through schema, import, AI and editor; ordinary content still ≤96. | Done — v0.11.05; 64 focused tests and typecheck passed. |
| U10 | Existing, upgrade | Point-cloud fields/enums/ranges/defaults and identical layer examples are synchronized across index/full/spec/twin; four-beat deterministic storyboard covers primitive sphere, Extrude3D, Group3D and masked Earth. Generator drift checks and AI point-field parity included. | Done — v0.11.06; 29 focused tests, typecheck and docs:check passed. |
| U11 | Final verification | Review GitHub failures in one pass only after U1–U10, patch together if needed; local `npm run check:all`, `npm run render` storyboard frames, Vercel deployment and final status. | Pending |

## Change log

- `a4f6bde` / `v0.10.95`: prior fixture/prompt ceiling fix merged and tagged; Vercel success; initial GitHub browser failure was not awaited under the new workflow.

- U1: full spherical/masked modes, independent shell, guides and tests; v0.10.96.

- U2: Group3D floors/shared sampling and closed Tube3D; v0.10.98. v0.10.97 was a correction to preserve the four unrelated unstaged PNGs; Vercel success.

- U3: recursive SVG containment and uniform extrusion walls; v0.10.99.

- U4: crease/edge allocation and object-local optics; v0.11.00.

- U5: interleaved 3D render planes and optional z split; v0.11.01.

- U6: deterministic studio HDRI and torus knot; v0.11.02.

- U7: 2D clipping, vector masks and perspective transforms; v0.11.03.

- U8: deterministic transform motion blur and ghost trails; v0.11.04.

- U9: arbitrary solid colors and wide-role compatibility; v0.11.05.

- U10: synchronized point-cloud guide, generated enum index and four-beat storyboard; v0.11.06.
