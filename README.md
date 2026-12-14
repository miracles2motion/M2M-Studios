# M2M Studio

## Shipped Vector Authoring Workbench (historical Phase 4)

Open the **Vector Workbench Lab** template in Projects, then enable **Vector Studio** above the Stage. The inspector's Vector Workbench section contains construction, node, primitive, paint, masking and symbol tools. The same validated operations are available to Co-Director through `VectorEdit`.

Implemented workflows:

- Pen drawing with draggable Bezier handles, path continuation, closure and cancellation; freehand pencil drawing with simplification.
- Direct anchor/handle editing, node lasso and multi-selection, corner/smooth/symmetric constraints, curve-preserving insertion, split/join, simplification, reversal, point alignment and distribution.
- Curve-preserving union, subtract, intersect and XOR; editable divide pieces; trim, color-aware merge, compound/release, offset, stroke outlining and crossing repair.
- Parametric primitive controls, fills and strokes, caps/joins/miter/dashes, multi-stop gradients with per-stop alpha and on-canvas handles.
- Editable clipping, alpha/luminance/inverted masks, mask gradients and non-destructive mask release.
- Linked vector/compound-path symbol masters and instances, instance editing, master selection and detachment.
- Validated editable SVG import/export, persisted undo/redo, transactional agent operations and SVG/Canvas rendering parity checks.

See [the final Phase 4 acceptance handoff](PHASE%204%20-%20VECTOR%20WORKBENCH%20ACCEPTANCE.md). User acceptance is the remaining Phase 4 gate. The current owner-acceptance queue and all future phase assignments are indexed in [`plan.md`](plan.md) and [`REMAINING-WORK.md`](REMAINING-WORK.md); this README does not create a separate backlog.

## Development

Use Node 22.12+ on the 22.x line, Node 24.x, or Node 26+. The test runner was upgraded to remove the previously flagged development dependency vulnerabilities.

```sh
npm ci
npm run dev
```

The development server binds to `0.0.0.0:5173`. AI provider keys are entered in the app's BYOK settings, not committed to the repository. A GitHub token is not an AI provider key.

## Headless render and fidelity scoring

Two CLI tools drive the shipped export engine in headless Chromium. There is no
second renderer: a CLI pass has to predict an export pass, or the tool is
worthless for CI.

```sh
# Render a project to a film, with a per-frame hash report
npm run render -- project.json --out film.mp4 --report hashes.json

# Deterministic 3D point-cloud storyboard (four beats, 96 frames at 480p/24fps)
npm run render -- public/docs/examples/point-cloud-storyboard.json --out .m2m/point-cloud/storyboard.mp4 --report .m2m/point-cloud/hashes.json --frames .m2m/point-cloud/frames --no-audio

# Score a render against a reference at matching timestamps
npm run fidelity -- --reference ref.mp4 --candidate film.mp4
```

`render` validates through the same schema the editor uses, encodes through
`exportStudioDeliverable`, and hashes every rendered frame so two machines can be
proven identical or the first divergent frame named. `fidelity` reports per-frame
SSIM, a whole-film mean and the worst frames, and exits non-zero when the contract
fails (mean ≥ 0.90 and ≥ 90% of frames passing).

Both need `npx playwright install chromium` once. Software GL means roughly 100s
per 4s of 720p film on a box with no GPU — that is the cost of headless
determinism, not a bug.

## Verification

```sh
npm run check:all
npm audit --audit-level=high
npx playwright install --with-deps chromium
npm run test:browser
```

`check:all` runs type checking, design-token checks, every starter template's motion QA, the full Vitest suite, and the production build. Browser tests cover desktop and mobile pointer workflows, cancellation/undo, symbols, editable SVG upload/download/re-import, unsafe-file rejection, and native-SVG versus Canvas pixels for curves, gradients, masks and repeaters.

For a sandbox without root access, Chromium and its shared libraries can live outside the repository; point `PLAYWRIGHT_BROWSERS_PATH` and `LD_LIBRARY_PATH` at those installations. These environment-specific files are not part of the project.

## Deliberate Limits

- A path is limited to 24,000 serialized characters and 2,048 segments. SVG uploads are limited to 1 MB, 200 paths and 16 nesting levels.
- Boolean operands must be closed, unlocked vectors in one beat. Divide accepts two operands at a time. Symbol instances must be detached before structural combination; repeaters must have one copy before combining base geometry.
- Standard SVG geometry, transforms, colors and local gradients can be imported. Text, linked references, raster images, scripts, external resources and unsupported effects are rejected with a visible error instead of being silently rasterized. M2 Vector SVG exports carry validated editable metadata for lossless project-property round trips.
- Dependency auditing and input-safety tests are not a comprehensive independent security audit. Browser coverage currently targets Chromium desktop/mobile; the broader cross-browser/device matrix belongs to later release QA.
