# Phase 4 - Vector Workbench Acceptance

Status: implementation and automated verification are complete; final user acceptance is pending. The implementation shipped in v0.08.33 (PR #47 merged); this file is the remaining owner-acceptance handoff. Do not declare Phase 4 accepted until it passes.

The governing scope is **Remaining Delivery Phases: Phase 4 - Vector Authoring Workbench** in the M2 VECTOR roadmap. The earlier Typography Laboratory phase list is historical, not the active Phase 4 scope.

## Open the Fixture

1. Open Projects and claim **Vector Workbench Lab**.
2. Enable **Vector Studio** above the Stage.
3. Use Props for detailed controls. On mobile, use the Props sheet; drawing tools stay above the Stage.
4. Duplicate the project before the Co-Director acceptance run so the original construction fixture remains available.

The six beats cover Boolean construction, anchors/curves, compounds, all four mask modes, gradient alpha, and linked symbols. Unlike the earlier preview films, these are actual editable feature fixtures, not titles standing in for unfinished functionality.

## Manual Checks

- Draw a Pen path: click corners, drag curves, click the first anchor to close, or use Finish Path. Cancel must not create a layer. Continue Path must append to the selected open path.
- Draw a Pencil path and verify that the result is editable vector geometry. Undo and redo the stroke.
- In Node mode, drag anchors and handles, lasso multiple nodes, use Shift constraints, and use Alt to break handles. Escape during a drag must restore the original document without an undo entry.
- Insert on Curve without changing its silhouette. Test node types, split/join, reverse, simplify, round corners, and align/distribute.
- Select the construction square first and circle second. Verify union, subtract, intersection and XOR. Divide should produce editable pieces. Trim should retain the front artwork; Merge should respect different fills.
- Convert an arc or rounded primitive after changing its parameters. Its appearance must not change during conversion. Test stroke outlines, including caps and dashes.
- In the mask beat, compare clipping, alpha, luminance and inversion. Edit mask data, opacity and stops. Release Mask should return an editable mask path.
- Drag both fill and stroke gradient handles. Edit all stop colors, positions and alpha values. Preview and export should agree within normal raster-edge antialiasing tolerances.
- Edit a linked symbol instance and verify all linked copies update while retaining their own positions and rotations. Detach one instance and verify it can then diverge.
- Export SVG and re-import it. Geometry, masks, paint stops and linked symbols should remain editable. An unsupported or unsafe SVG should show a clear error and leave the document unchanged.
- Reload the project and verify persistence. Check the same workflows on a narrow mobile viewport without horizontal page overflow.

## Final Co-Director Prompt

Run this single prompt in the duplicated fixture, using your configured AI provider:

```text
Perform the final Phase 4 Vector Workbench acceptance on this six-beat project.
Keep all six beats, their order, durations, text, backgrounds, audio and uploaded assets unchanged unless a change is explicitly requested below. Use native VectorEdit operations and preserve persistent layer IDs and all unrequested settings.

1. On p4-construction, unite p4-square with p4-circle. Keep the result genuinely editable with curved boundaries.
2. On p4-nodes, insert an anchor into the first curve segment of p4-curve without changing its silhouette. Preserve p4-open-path.
3. On p4-compound, convert p4-ring to an editable path, preserving its hole. Preserve the star and its parameters.
4. On p4-masks, keep the four distinct mask modes. Set p4-mask-alpha's mask opacity (vectorMaskOpacity) to 0.4 without changing the other masks or their paths.
5. On p4-gradients, retain all three fill stops and their alpha values. Set the middle stop position to 0.6. Preserve the stroke gradient.
6. On p4-symbols, set the master to eight points. Detach p4-instance-b, then set only that detached instance to five points. The other linked instance must remain eight-pointed and all placements must be preserved.

Report only changes you actually applied and identify any rejected operation. Do not replace vectors with raster images or presets. Do not declare the phase accepted for me.
```

After that run, inspect the actual document, undo/redo the transaction, export and re-import the vectors, and confirm that an unrelated audio-only edit does not reset vector styles, masks, gradients or viewBoxes.

## Verification Record

- Historical Phase 4 gate: type checking, token checks, template QA, 153 tests across 22 files, and production build passed at that phase's implementation checkpoint.
- v0.08.34 release gate (historical; superseded by v0.08.35): 58 Vitest files / 486 tests, typecheck, token checks, motion QA and production build passed; this does not replace manual owner acceptance.
- `npm run test:browser`: 10 desktop/mobile Chromium interaction, SVG round-trip and pixel-parity tests pass.
- `npm audit --audit-level=high`: zero reported dependency vulnerabilities after upgrading the test runner.
- Active/external SVG content, malformed geometry, excessive input, invalid node references, duplicate IDs, locks and rejected operations are checked by validation and regression tests.
- Live paid-provider behavior and final human visual acceptance are not substituted by compiler tests. Cross-browser release certification is not claimed.

Existing non-blocking warnings include large production bundles, dependency annotation notices during bundling, and React act warnings in the pre-existing ProjectsHub test. PR #47's merge is not a substitute for this manual acceptance, and production deployment has not been verified by this handoff.
