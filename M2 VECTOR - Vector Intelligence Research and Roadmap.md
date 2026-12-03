> **RESEARCH SOURCE AND TECHNICAL SPEC LIBRARY.** The broad Vector/Logo-DNA concepts in this document are now assigned to unified phases R2–R6 in [`REMAINING-WORK.md`](REMAINING-WORK.md). The detailed proposal remains a research/specification source, not a claim that those features are implemented. In particular, vector extrusion/3D authoring is assigned to R5; the current runtime remains bounded until that phase's safety and parity gates pass.
>
> Current delivery status and the complete source-to-phase mapping are summarized at the end of this document.

# Deep research conclusion: M2M needs a **Vector Intelligence Engine**, not just more shapes

You are correct. M2M Studio currently has a sophisticated motion, audio, voice, 3D, template, and export system—but its 2D graphics vocabulary is still too limited.

Today, the existing `ShapeLayer` is essentially a collection of six presets:

- Pill line
- Circle orb
- Frame box
- Arrow
- Crosshair
- Highlight block

Those are decorative primitives, not a real vector-authoring system. The Co-Director can arrange them, but it cannot genuinely **draw**, **trace**, **sculpt**, **combine**, **mask**, or **animate arbitrary geometry**.

The next leap should be a first-class **M2 Vector Intelligence Engine**: a deterministic geometric language shared by the user, the Co-Director, the timeline, the renderer, and the export engine.

This would take M2M from:

> “AI motion template editor”

to:

> **“AI-native vector design, identity reconstruction, procedural illustration, typography, and motion-cinema studio.”**

---

# 1. What we are actually missing

## A. A real vector object model

We currently lack first-class support for:

- Arbitrary Bézier paths
- Open and closed paths
- Multiple subpaths and holes
- Compound paths
- Lines, polylines and polygons
- Rounded and superelliptical geometry
- Stars with adjustable point counts
- Arcs, rings and pie segments
- Spirals and waves
- Speech bubbles and callouts
- Custom arrows
- Variable corner radii
- Stroke caps and joins
- Stroke dashes
- Variable-width strokes
- Gradient fills and strokes
- Patterns and image fills
- Blend modes
- Clipping paths
- Alpha and luminance masks
- Boolean operations
- Offset paths
- Path simplification and smoothing
- Text along paths
- Objects following motion paths
- Shape morphing
- Animated path drawing

SVG already provides the correct conceptual foundation: paths may be filled or stroked, used as clipping paths, used for animation, and used to position text. SVG also natively supports masks, gradients, patterns, filters, markers and nested transformations [1](https://www.w3.org/TR/2015/WD-SVG2-20150915/single-page.html). SVG text can follow paths and receive the same gradients, masks, clipping and filter treatments as shapes [7](https://www.w3.org/2026/07/svg-snapshot/CRS-SVG2-20260722/text.html).

Therefore, **SVG-compatible geometry should become M2M’s canonical vector representation**.

It should not merely import SVG as a frozen image. The internal paths, groups, colors, strokes, transforms and masks must remain editable and agent-addressable.

---

# 2. The proposed foundation: M2 Vector Scene Graph

Every vector object should exist as a node in a structured scene graph.

## Proposed primary vector node types

### `VectorPath`
A fully editable open or closed Bézier path.

Properties should include:

- `pathData`
- `closed`
- `fill`
- `fillRule`
- `stroke`
- `strokeWidth`
- `strokeAlignment`
- `strokeCap`
- `strokeJoin`
- `miterLimit`
- `dashArray`
- `dashOffset`
- `opacity`
- `blendMode`
- `vectorEffect`
- path trim
- path direction
- path length normalization

### `PrimitiveShape`
Parametric shapes that remain mathematically editable:

- Rectangle
- Rounded rectangle
- Circle
- Ellipse
- Line
- Polygon
- Star
- Arc
- Ring
- Pie
- Capsule
- Triangle
- Diamond
- Trapezoid
- Parallelogram
- Chevron
- Cross
- Heart
- Cloud
- Speech bubble
- Superellipse
- Spiral
- Wave
- Blob

A star should not immediately become an opaque path. It should retain editable parameters such as:

- point count
- inner radius
- outer radius
- rotation
- corner roundness

It can be expanded to a path only when necessary.

### `VectorGroup`
Nested vectors with:

- Parent/child transformations
- Group opacity
- Group blend mode
- Shared masks
- Clipping
- Named parts
- Locking
- Constraints
- Reusable symbols

### `CompoundPath`
For letters, logos and icons that need holes or multiple islands.

This is essential for shapes such as:

- `O`
- `B`
- `A`
- Rings
- Outlined icons
- Multicomponent logos

### `VectorText`
Live editable text that can optionally be converted into glyph outlines.

### `VectorSymbol`
A reusable master object. Edit the master once and all instances update.

### `VectorMask`
Any vector path, text object or group used as a clip or alpha mask.

### `ProceduralShape`
Geometry generated from rules rather than fixed points:

- Noise contour
- Topographic lines
- Guilloché engraving
- Halftone field
- Dot matrix
- Voronoi cells
- Isometric grid
- Circuit traces
- Radial burst
- Sound waveform
- Data-driven chart geometry

This is where M2M can go beyond Figma-style drawing and become genuinely distinctive.

---

# 3. The user-facing Vector Studio

M2M needs a dedicated **Vector mode** rather than forcing all vector controls into the current Props inspector.

## Core tools

### Selection tools
- Select
- Direct Select
- Lasso Select
- Group Select
- Node Select
- Handle Select

### Drawing tools
- Pen tool
- Pencil/freehand tool
- Curvature tool
- Line tool
- Arc tool
- Shape builder
- Blob brush
- Eraser
- Scissors/path cutter
- Width-profile tool
- Eyedropper
- Gradient tool
- Mesh/deformation tool later

### Pen-tool capabilities
The Pen tool should support:

- Click for corners
- Drag for smooth Bézier handles
- Alt/Option to break handles
- Continue existing paths
- Close paths
- Join endpoints
- Split segments
- Convert corner ↔ smooth ↔ symmetric
- Delete anchors without destroying the curve
- Smart snapping and tangent continuation

### Node editing
Users must be able to:

- Move anchors
- Move handles independently
- Add/delete anchors
- Smooth selected points
- Simplify noisy traces
- Round selected corners
- Align and distribute points
- Join open paths
- Reverse path direction
- Repair self-intersections

### Boolean operations
At minimum:

- Unite
- Subtract
- Intersect
- Exclude/XOR
- Divide
- Trim
- Merge
- Outline stroke
- Compound path

Paper.js is a strong candidate for this geometry layer because it already supports Bézier path operations, smoothing, simplification, hit testing, SVG import/export, and Boolean operations including unite, intersect, subtract, exclude and divide [1](https://paperjs.org/reference/path/).

## Why not use Fabric.js as the geometric core?

Fabric.js is excellent for interactive canvas objects, selection handles, transformations, serialization and SVG import/export [1](https://fabricjs.com/docs/old-docs/fabric-intro-part-3/). However, its own documentation warns that SVG import and export are not always one-to-one; some features supported in export are not equivalently supported in import [6](https://www.fabricjs.com/docs/core-concepts/).

My recommendation is:

- **Paper.js or a dedicated geometry kernel** for path mathematics
- **M2M’s own React interaction layer** for visual editing
- **Native SVG/Canvas renderer** for Stage playback
- **MotionDoc as the source of truth**
- Do not make Fabric’s proprietary JSON the canonical document model

That preserves M2M’s deterministic timeline and export architecture.

---

# 4. The PNG-to-editable-vector problem

This is one of the most important features you identified.

The workflow should be called something like:

## **Logo DNA — Rebuild as Vector**

The user uploads a PNG, JPG or WebP and chooses:

> “Rebuild this as editable vector geometry.”

However, we must be precise about what “exactly as it is” means.

## A raster PNG cannot always be reconstructed exactly

A PNG contains final pixels, not the original design decisions. It does not preserve:

- Original Bézier anchor positions
- Original font name
- Kerning values
- Hidden overlapping shapes
- Boolean construction history
- Gradient stop metadata
- Stroke centerlines
- Original vector masks
- Whether an edge came from a stroke or a filled outline

If the PNG is antialiased, compressed, blurred, shadowed or low-resolution, multiple different vector constructions can produce nearly identical pixels.

So the correct promise is:

> **Visually faithful, resolution-independent reconstruction with measurable similarity—not guaranteed recovery of the unknown original source geometry.**

For clean, high-resolution flat-color logos, reconstruction can get extremely close. For photographic, textured, glassy, embossed or highly compressed logos, the system should either:

1. create a more complex vector approximation, or  
2. preserve certain raster effects while rebuilding the structural logo as vectors.

---

# 5. The Logo DNA reconstruction pipeline

This should not be a one-button “trace bitmap” function. That usually creates thousands of ugly points.

It needs a multi-stage intelligent workflow.

## Stage 1 — Asset analysis

The engine inspects:

- Resolution
- Alpha channel
- Background transparency
- Number of probable colors
- Edge sharpness
- Antialiasing
- Compression artifacts
- Noise
- Shadows
- Gradients
- Text likelihood
- Symmetry
- Repeated elements
- Logo type:
  - wordmark
  - monogram
  - emblem
  - icon
  - combination mark
  - illustrated mark

The system then recommends an appropriate trace mode.

## Stage 2 — Background isolation

Options:

- Respect existing alpha
- Automatic background removal
- Sample background from corners
- Manual foreground brush
- Remove white/black background
- Edge decontamination
- Alpha-matte cleanup

This matters because a white antialiased fringe around a logo will otherwise become part of the trace.

## Stage 3 — Color extraction

The system derives:

- Dominant color palette
- Flat-color regions
- Gradient candidates
- Near-duplicate colors
- Brand-color suggestions

Controls:

- Maximum colors
- Color similarity tolerance
- Preserve exact sampled colors
- Snap to existing Brand Kit
- Keep gradients
- Flatten gradients
- Treat low-opacity pixels as shadow

## Stage 4 — Vector tracing

### Primary recommendation: VTracer/WASM

VTracer is a better match than Potrace for M2M’s main tracing engine because it handles **colored images**, can output compact SVG, and has a browser/Node WebAssembly package. Its project describes color clustering, curve fitting, palette control, curve simplification and seam-free boundaries [1](https://github.com/visioncortex/vtracer).

It is also MIT/Apache-2.0 licensed, making it more suitable for a commercial proprietary studio [8](https://www.jsdelivr.com/package/npm/@visioncortex/vtracer).

### Why Potrace should not be the primary engine

Potrace is proven and excellent for monochrome silhouettes, scans, signatures and black-and-white marks. But:

- Its native workflow is fundamentally black and white
- Color tracing requires repeated channel or color-layer decomposition
- Its main implementation is GPL-2.0-or-later [2](https://en.wikipedia.org/wiki/Potrace)

That creates avoidable licensing complications for an embedded commercial product. We can reproduce equivalent monochrome tracing behavior using permissively licensed alternatives or isolate a legally reviewed implementation.

### Secondary fallback: ImageTracer.js

ImageTracer.js performs color raster-to-SVG conversion entirely in JavaScript and is published under the Unlicense [2](https://github.com/jankovicsandras/imagetracerjs/blob/master/package.json). It is useful as:

- a lightweight fallback,
- a comparison engine,
- or a non-WASM mode.

However, it is older and can generate more anchors and larger SVGs, so VTracer should be evaluated first.

## Stage 5 — Geometric cleanup

Raw tracing is not enough. M2M should automatically:

- Remove tiny speckles
- Simplify curves within a pixel tolerance
- Smooth noisy handles
- Detect straight lines
- Detect circles and ellipses
- Detect rounded rectangles
- Merge same-color neighbors
- Close microscopic gaps
- Repair winding direction
- Remove redundant points
- Resolve self-intersections
- Consolidate compound paths
- Normalize coordinates
- Detect symmetry and mirror one side when appropriate

This converts “machine trace” into “designer geometry.”

## Stage 6 — Typography reconstruction

If the logo contains lettering, the system should attempt two parallel interpretations:

### Option A — Editable live text
- OCR the letters
- Search available fonts for a geometric match
- Compare glyph silhouettes
- Estimate tracking and kerning
- Match weight, width, slant and case
- Keep the result editable as text

### Option B — Exact visual glyph outlines
Convert letters into vector paths and preserve the traced appearance even when the original font is unavailable.

M2M already includes `opentype.js`, which can produce Bézier paths from text and supports OTF, TTF and WOFF fonts, kerning, ligatures and composite glyphs [8](https://www.npmjs.com/package/opentype.js/v/1.3.3). That existing dependency becomes highly valuable here.

The UI should offer:

- **Keep as live text**
- **Convert to outlines**
- **Compare both**
- **Use trace exactly**
- **Replace with matched font**

## Stage 7 — Primitive recognition

This is where M2M should outperform ordinary vectorizers.

Instead of preserving a traced circle as 30 Bézier points, detect that it is a circle and replace it with:

```text
Circle(centerX, centerY, radius)
```

Likewise:

- Rounded rectangles become true rounded rectangles
- Stars become parametric stars
- Parallel lines become a repeated pattern
- Symmetric wings become mirrored symbols
- Repeated dots become an array/repeater
- Equal rings become concentric-ring generators

The agent can then understand and edit the logo semantically:

> “Make the outer ring 8% thicker.”

That is far better than editing anonymous anchor points.

## Stage 8 — Original-versus-vector comparison

A proper reconstruction tool needs a validation mode:

- Original PNG overlay
- Vector result overlay
- Difference heatmap
- Flicker comparison
- 50/50 wipe
- Edge mismatch display
- Pixel similarity score
- Color-error score
- Maximum edge deviation
- Path/node complexity
- Small-size legibility preview

The user should be able to choose:

- **Maximum fidelity**
- **Balanced**
- **Clean geometry**
- **Minimal nodes**
- **Animation-ready**

A trace with 10,000 points may be more pixel-faithful but much worse for editing and animation.

## Stage 9 — Human correction

The user can:

- Pin protected edges
- Redraw one contour
- Replace a region with a primitive
- Merge two shapes
- Correct detected colors
- Mark text
- Delete noise
- Adjust handles
- Re-run only one region

## Stage 10 — Final acceptance

Once approved:

- Save as editable `VectorGroup`
- Store an embedded sanitized SVG representation
- Preserve provenance and trace settings
- Optionally retain the source PNG as a hidden reference
- Allow “Discard original raster”
- Do not automatically destroy the PNG before user confirmation

---

# 6. The agent must operate the same tools as the user

This cannot be a UI-only feature.

The Co-Director needs a constrained geometric tool language.

## Proposed agent operations

### Creation
- `CreatePath`
- `CreatePrimitive`
- `CreateGroup`
- `CreateGradient`
- `CreateMask`
- `CreatePattern`
- `CreateTextOnPath`
- `CreateRepeater`
- `CreateProceduralShape`

### Path editing
- `MoveAnchor`
- `SetHandle`
- `AddAnchor`
- `DeleteAnchor`
- `ClosePath`
- `JoinPaths`
- `SplitPath`
- `ReversePath`
- `SmoothPath`
- `SimplifyPath`
- `RoundCorners`
- `OffsetPath`

### Boolean geometry
- `Union`
- `Subtract`
- `Intersect`
- `Exclude`
- `Divide`
- `MakeCompoundPath`
- `OutlineStroke`

### Style
- `SetFill`
- `SetStroke`
- `SetGradient`
- `SetOpacity`
- `SetBlendMode`
- `SetDash`
- `SetStrokeProfile`
- `ApplyMask`
- `ApplyClip`

### Logo reconstruction
- `AnalyzeRaster`
- `RemoveBackground`
- `ExtractPalette`
- `TraceRaster`
- `DetectPrimitives`
- `RecognizeText`
- `SimplifyTrace`
- `CompareTrace`
- `AcceptVectorReplacement`

### Animation
- `AnimatePathDraw`
- `AnimateTrim`
- `AnimateDash`
- `MorphPath`
- `AnimateGradient`
- `AnimateMaskReveal`
- `MoveAlongPath`
- `AnimateStrokeWidth`
- `AnimateNodes`
- `AnimateRepeater`
- `AnimateTextPathOffset`

## Why the agent should not emit unrestricted raw SVG

Raw SVG generated by a model creates several problems:

- Invalid path syntax
- Unsafe external references
- Unsupported filters
- Giant path payloads
- Nondeterministic IDs
- Broken masks
- Poor morph compatibility
- Injection/security risk
- No semantic editability

Instead, the agent should call validated typed operations. M2M compiles those operations into sanitized SVG-compatible geometry.

The agent should also see semantic names:

```text
logo.mark.outerRing
logo.mark.lightningBolt
logo.wordmark.M
logo.wordmark.2
```

not merely:

```text
path_438
path_439
```

That makes later conversation reliable:

> “Keep the bolt, remove the outer ring, and animate the wordmark drawing on.”

---

# 7. Advanced shape widgets

You also correctly identified the lack of advanced graphical widgets.

These should be parametric, data-aware and animatable.

## Diagram widgets
- Flowchart
- Process pipeline
- Mind map
- Org chart
- Timeline
- Node graph
- Network topology
- Sankey-style flow
- Funnel
- Venn diagram
- Decision tree
- Cycle diagram
- Radial process
- Cause-and-effect diagram

## Data visualization widgets
- Bar chart
- Stacked bar
- Line chart
- Area chart
- Donut
- Pie
- Gauge
- Radar chart
- Scatter plot
- Bubble plot
- Heat map
- Treemap
- Waterfall
- Sparkline
- Progress ring
- Waffle chart

## Interface widgets
- Browser window
- Phone frame
- App screen
- Dashboard
- Pricing table
- Chat conversation
- Notification stack
- Calendar
- Search interface
- Command palette
- Map card
- Analytics panel
- Form flow
- Terminal
- Code editor
- Checkout experience

## Editorial and storytelling widgets
- Quote card
- Pull quote
- Before/after slider
- Evidence board
- Map route
- Historical timeline
- Chapter marker
- Family/tree diagram
- Comparison matrix
- Annotation system
- Technical exploded view
- Label-and-leader system

## Procedural widgets
- Generative grid
- Particle field
- Halftone portrait
- Contour/topographic map
- Audio waveform
- Spectrogram
- Orbit system
- Constellation map
- Circuit board
- Fingerprint
- Guilloché/security pattern
- Moiré pattern
- Kinetic ribbon
- Liquid blob system

Every widget should expose meaningful parameters to both user and agent.

For example:

```text
NetworkGraph(
  nodes,
  connections,
  layout="radial",
  pulseDirection="outward",
  emphasisNode="API",
  lineStyle="dashed"
)
```

not a flattened screenshot.

---

# 8. Vector motion capabilities

This is where the system reaches the “alien level.”

## A. Draw-on animation

Animate the visible portion of a stroke using normalized path length and trim values.

Uses:

- Signature writing
- Logo reveals
- Route drawing
- Diagram construction
- Handwritten words
- Illustrated contours
- Chart lines

SVG provides `pathLength`, and paths are explicitly suitable for animation and positioning [4](https://w3c.github.io/svgwg/svg2-draft/paths.html).

## B. Path morphing

Transform:

- Circle → logo
- Word outline → icon
- Map → product silhouette
- Data line → headline underline
- Blob → frame
- One logo state → another

Morphing requires normalization:

- Same path direction
- Corresponding subpaths
- Compatible holes
- Similar starting points
- Resampled segment counts

Flubber can interpolate arbitrary SVG shapes and normalize differing segment counts, but its documentation notes limitations around holes, curves and multi-shape paths [6](https://www.npmjs.com/package/flubber/v/0.1.0). It may be useful as a fallback or prototype, but M2M should own a deterministic morph-normalization layer.

GSAP’s MorphSVG is technically capable, but its current license must be reviewed carefully. Although it became no-charge in 2025, the license reportedly includes restrictions involving competing visual/no-code animation builders [2](https://www.cloudspress.com/gsap-is-free-for-commercial-use-with-one-important-license-exception/). M2M is exactly the kind of visual motion-authoring product that needs written legal clarity before embedding it.

Therefore:

- Do not build the platform’s core around GSAP until legal review
- Prefer an M2M-owned timeline/morph engine
- Consider permissively licensed helpers only where appropriate

## C. Handwriting and lettering animation

Two methods:

### Stroke-based handwriting
A centerline path with variable-width brush styling.

Best for:

- Signatures
- Marker writing
- Calligraphy
- Scribbles

### Outline-mask handwriting
The font/glyph outline is revealed through an animated brush mask.

Best for:

- Existing fonts
- Logos
- Thick lettering
- Brush scripts

## D. Text on paths

Text should be able to:

- Follow circles, arcs and waves
- Animate along the path
- Flip inside/outside
- Change offset
- Maintain upright glyphs
- Reveal character by character
- Convert to outlines and morph

SVG directly supports `textPath` and animated path-based text positioning [7](https://www.w3.org/2026/07/svg-snapshot/CRS-SVG2-20260722/text.html).

## E. Motion paths

Any object should follow an arbitrary vector path with:

- Auto-orientation
- Tangent alignment
- Banking
- Speed easing
- Path trimming
- Reverse motion
- Offset distance
- Secondary trailing objects

## F. Animated masks

Examples:

- Logo wipes into footage
- Text reveals through liquid shapes
- Product image appears through a growing contour
- Spotlight scans across an interface
- Typography slices apart and rejoins

SVG clipping paths can be constructed from paths, text and basic shapes, while masks permit semitransparent compositing [8](https://www.w3.org/TR/2012/WD-SVG2-20120828/masking.html).

## G. Per-node animation

A path’s anchors and handles become keyframeable.

This enables:

- Living logos
- Organic breathing marks
- Elastic icons
- Line-art characters
- Diagram restructuring
- Facial or mascot expressions
- Liquid typography

---

# 9. The timeline needs a vector animation model

Vectors should not be animated only through generic layer position/scale/opacity.

The timeline needs expandable property channels:

```text
Vector Layer
├── Transform
├── Fill
│   ├── Color
│   ├── Opacity
│   └── Gradient Stops
├── Stroke
│   ├── Color
│   ├── Width
│   ├── Dash Offset
│   └── Trim Start / End
├── Path
│   ├── Morph Progress
│   ├── Anchor 1
│   ├── Anchor 2
│   └── …
├── Mask
├── Repeater
└── Effects
```

## Essential vector animation presets

- Draw On
- Erase Off
- Trace and Fill
- Dash Chase
- Signature
- Scribble Reveal
- Radial Sweep
- Mask Wipe
- Liquid Reveal
- Shape Morph
- Explode Into Parts
- Assemble From Parts
- Outline → Fill
- Fill → Outline
- Path Follow
- Orbit
- Elastic Icon
- Logo Resolve
- Gradient Travel
- Neon Pulse
- Handwritten Marker
- Blueprint Construction
- Engraving Hatch
- Kinetic Repeater

---

# 10. Logo animation should become a first-class workflow

Once a PNG logo is rebuilt as vectors, the user should click:

> **Create Logo Motion**

The agent then analyzes the logo’s structure and proposes several non-destructive motion treatments.

## Example treatments

### Precision Build
- Individual strokes draw on
- Parts lock together
- Final fill resolves
- Subtle sound cue

### Morph Reveal
- Basic primitive morphs into the mark
- Wordmark follows
- Final brand color settles

### Kinetic Assembly
- Logo pieces enter from different directions
- Magnetic snap at the center
- Small overshoot and completion hold

### Line-to-Solid
- Outline draws first
- Internal shapes appear
- Solid fill floods through the mark

### Light Sweep
- Logo is already present
- Animated mask and gradient reveal the material
- Suitable for luxury and corporate brands

### Typographic Write-On
- Wordmark writes itself
- Tracking tightens
- Symbol resolves last

### Particle/Fragment Resolve
- Logo forms from controlled vector fragments
- The geometry remains crisp at every resolution

The Co-Director should know which styles are safe based on the logo:

- Do not distort protected brand geometry
- Do not morph trademarks casually
- Do not rotate a wordmark unless requested
- Preserve minimum clear space
- Preserve approved color relationships
- Offer “strict brand mode”

---

# 11. Vector effects and materials

The engine should support modern 2D treatments without immediately rasterizing:

## Paint
- Solid fill
- Linear gradient
- Radial gradient
- Conic gradient
- Mesh-like approximated gradient
- Pattern fill
- Image fill
- Noise-modulated fill

## Stroke
- Solid
- Gradient
- Dashed
- Dotted
- Variable width
- Rough ink
- Pencil
- Marker
- Neon
- Engraved
- Offset/double line

## Effects
- Drop shadow
- Inner shadow
- Blur
- Glow
- Color matrix
- Displacement
- Turbulence
- Morphology/expand-contract
- Duotone
- Posterization
- Halftone
- Grain
- Chromatic split

Not every browser SVG filter should become part of the first release. We should define a supported deterministic subset that works identically in:

- Live Stage
- Frame renderer
- MP4/WebM export
- PNG export
- SVG export

---

# 12. Rendering and export strategy

## Canonical format: structured MotionDoc vectors

MotionDoc remains the source of truth.

Paths should be stored as structured data or normalized path commands, not only opaque SVG markup.

## Live rendering

Recommended hierarchy:

1. Native SVG for editable vector layers and most playback
2. Canvas/WebGL for very high object counts or procedural effects
3. Existing HTML/React layers for widgets
4. Three.js for true 3D

## Video export

The current frame export must render vector content at the target video resolution for every frame. SVG remains resolution-independent until rasterized into the final frame.

## New export formats

- Editable SVG
- Optimized SVG
- Transparent PNG
- High-resolution PNG
- PDF later
- Animated SVG where compatible
- Lottie JSON for a supported subset
- Existing MP4/WebM/GIF/ZIP

## Why Lottie should be a secondary export, not the internal model

Lottie supports shape layers, masks, transforms and animated Bézier paths [2](https://lottie.github.io/lottie-spec/dev/single-page/). But renderer implementations vary, and some environments lack support for gradients, masks, blend modes and nested repeaters [3](https://doc.qt.io/qt-6/qtlottieanimation-index.html).

Therefore:

- M2M should not constrain itself to Lottie’s feature subset
- Lottie should be an export target with compatibility warnings
- M2M’s internal model should be richer

## Deterministic SVG rasterization

A WebAssembly SVG renderer such as `resvg` can provide consistent SVG-to-raster output. The core `resvg` project is dual MIT/Apache-2.0 licensed [1](https://github.com/linebender/resvg), though wrappers have separate licenses and must be evaluated individually.

This could help ensure that:

> What the user sees on Stage is what appears in PNG and video export.

---

# 13. Safety, sanitization and performance

SVG is powerful, but imported SVG must be treated as untrusted input.

## Required SVG sanitization

Remove or reject:

- Scripts
- Event handlers
- External URLs
- Remote images unless explicitly approved
- Foreign objects
- CSS imports
- Embedded HTML
- Unbounded filters
- Cyclic references
- Excessive nesting
- Giant path payloads
- Dangerous data URLs
- Unsupported animation tags

## Complexity budgets

Each vector asset should have measurable budgets:

- Maximum nodes per path
- Maximum paths per group
- Maximum nested groups
- Maximum filters
- Maximum masks
- Maximum gradient stops
- Maximum procedural instances
- Maximum serialized size

The system should warn:

> “This trace contains 18,420 anchors and may be difficult to animate. Simplify to approximately 1,200 anchors?”

## Worker architecture

Tracing, simplification, Boolean operations and pixel comparison should run in Web Workers or WASM workers so they do not freeze the Stage.

## Progressive preview

- Fast coarse trace immediately
- Refine in background
- Preview at current viewport resolution
- Render full precision only on acceptance/export

---

# 14. What “alien level” should mean in practice

The goal should not be to clone Illustrator or Figma feature by feature.

M2M should do things traditional tools cannot do naturally.

## A. Conversational geometric editing

> “Turn this uploaded logo into clean vectors, make the two circles mathematically equal, preserve the lettering exactly, and animate the icon drawing itself before the wordmark fades in.”

The agent performs:

1. Trace
2. Primitive detection
3. Symmetry correction
4. Text-outline preservation
5. Node simplification
6. Motion design
7. Timeline creation
8. Sound synchronization

## B. Semantic vector understanding

The system understands:

- “outer ring”
- “left wing”
- “wordmark”
- “lightning bolt”
- “arrow shaft”
- “arrow head”
- “chart baseline”
- “primary loop”

rather than treating every path as anonymous.

## C. Constraint-aware drawing

Users can define:

- Equal radii
- Mirror symmetry
- Tangency
- Parallel lines
- Fixed angles
- Shared baselines
- Equal spacing
- Concentricity
- Alignment to safe zones

The agent respects those constraints during later edits.

## D. Style transfer without raster destruction

> “Make this logo feel carved from brushed titanium.”

The geometry remains vector. The engine changes fill, gradient, edge highlight and material treatment rather than generating a new raster picture.

## E. Motion-aware tracing

Ordinary tracing optimizes only for still-image similarity.

M2M should add an **Animation-Ready Trace** mode that favors:

- Fewer anchors
- Clean topology
- Consistent winding
- Separated semantic components
- Symmetry
- Morph-friendly contours
- Stable paths between keyframes

## F. Multi-state identity systems

A logo can have named states:

- Full lockup
- Icon only
- Wordmark only
- Monochrome
- Dark-mode
- Compact
- Animated intro
- Animated outro

The agent can transition among them.

## G. Shape-to-3D bridge

Any closed vector path can become:

- Extruded 3D mark
- Beveled logo
- Embossed plate
- Cutout
- Neon tube
- Metallic badge
- Clay emblem

This connects the new vector engine to M2M’s existing Three.js system.

---

# 15. Recommended implementation sequence (historical research taxonomy)

> These Vector-specific Phases 1–6 are a research sequence, not the product's historical Phases 4–10 and not a current build queue. The vector core, initial Logo DNA workflow and several vector-motion capabilities have since shipped. Use the delivery-status table below and [`REMAINING-WORK.md`](REMAINING-WORK.md) for what is actually open; the original lists are preserved as source requirements.

## Phase 1 — Vector Core

Build the foundation before advanced tracing:

- Extend MotionDoc with vector paths, groups and styles
- SVG-compatible path parser
- Native rendering
- Basic primitives
- Pen and node tools
- Fill/stroke inspector
- Group/ungroup
- Align/distribute
- Boolean operations
- Undo/redo transaction model
- SVG import/export
- Agent vector DSL
- Video export parity

**Exit criterion:** User and agent can draw and edit a custom icon entirely inside M2M.

---

## Phase 2 — Logo DNA

- PNG/JPG/WebP import
- Background isolation
- VTracer/WASM integration
- Monochrome and color trace modes
- Palette extraction
- Path simplification
- Primitive detection
- Original/vector comparison
- Difference heatmap
- Fidelity/complexity controls
- Replace raster non-destructively
- Logo component naming

**Exit criterion:** A clean uploaded logo can become editable, scalable vector geometry with a measurable similarity score.

---

## Phase 3 — Vector Motion

- Trim-path animation
- Draw-on
- Dash animation
- Mask reveals
- Motion paths
- Path morphing
- Per-node keyframes
- Gradient animation
- Repeater animation
- Vector-specific timeline channels
- Logo animation recipes

**Exit criterion:** User and agent can create a professional animated logo without external software.

---

## Phase 4 — Typography Laboratory

- Text on path
- Glyph-outline conversion
- Writing animations
- Character/word/line animation
- Variable-font axis animation
- Font matching
- Kerning editor
- Kinetic type paths
- Outline morphing
- Text masks and fills

**Exit criterion:** M2M handles sophisticated title sequences and wordmark animation.

---

## Phase 5 — Advanced Widgets and Procedural Graphics

- Charts
- Diagrams
- Networks
- Timelines
- UI mockups
- Procedural patterns
- Contours
- Halftones
- Guilloché
- Waveforms
- Data binding
- Agent semantic control

**Exit criterion:** The agent can construct complex explainer graphics rather than relying on static templates.

---

## Phase 6 — Vector-to-3D and Brand Systems

- Extrude any vector
- Bevel and material presets
- Logo lockup states
- Brand constraints
- Reusable symbols
- Shared asset library
- Responsive logo variants
- Brand-safe animation policies

**Exit criterion:** M2M becomes an identity and motion system, not just a video editor.

---

# 16. Technology recommendation

| Capability | Recommendation |
|---|---|
| Canonical vector model | M2M-owned SVG-compatible scene graph |
| Path mathematics | Paper.js evaluation or extracted dedicated geometry kernel |
| Interactive editor | M2M-owned React/SVG overlay |
| Raster-to-vector | VTracer WebAssembly |
| Lightweight tracing fallback | ImageTracer.js |
| Typography outlines | Existing `opentype.js` |
| Live vector rendering | Native SVG first |
| Dense procedural rendering | Canvas/WebGL fallback |
| Deterministic rasterization | Evaluate `resvg` WASM |
| Path morphing | M2M normalization/interpolation; evaluate permissive helpers |
| Animation timeline | Existing M2M deterministic engine |
| GSAP | Do not embed until its visual-builder license restriction receives legal clearance |
| Lottie | Export target only, not source of truth |
| Rive | Optional import/runtime later, not M2M’s core model |

Rive is powerful for stateful vector animation and provides WebGL2/WASM web runtimes [1](https://rive.app/docs/runtimes/web/web-js), but `.riv` is its own authoring/runtime ecosystem. It should be considered as an optional imported interactive asset format—not the foundation of M2M’s editable vectors.

---

# 17. Proposed user experience

## Upload flow

When a user uploads a PNG logo:

```text
Logo detected

[Use as Image]
[Rebuild as Editable Vector]
[Create Animated Logo]
```

If they choose vector reconstruction:

```text
Trace mode:
○ Brand Logo
○ Flat Illustration
○ Line Art
○ Signature
○ Photograph

Detail:
Clean ───────────── Faithful

Colors:
2 / 4 / 8 / 16 / Original

Geometry:
☑ Detect circles and rectangles
☑ Detect symmetry
☑ Recognize text
☑ Remove tiny artifacts
☑ Optimize for animation
```

Then a comparison workspace:

```text
Original | Vector | Difference | Overlay
Similarity: 98.7%
Colors: 4
Paths: 12
Anchors: 184
```

Actions:

```text
[Refine]
[Edit Nodes]
[Keep Original Too]
[Replace PNG]
[Animate Logo]
```

---

# 18. Agent experience

A user could say:

> “Trace the uploaded logo, preserve its exact four colors, replace the circular parts with perfect circles, keep the letters as outlines, and remove the PNG after I approve the comparison.”

The agent should reply with an auditable plan:

1. Detected a four-color combination mark  
2. Removed transparent-edge contamination  
3. Generated 14 vector paths  
4. Replaced two traced contours with perfect circles  
5. Preserved lettering as outlines  
6. Reduced anchors from 2,804 to 236  
7. Achieved 98.9% pixel similarity  
8. Waiting for approval before removing the source PNG  

That is trustworthy agent behavior.

It should never silently discard the uploaded original.

---

# 19. Acceptance standards

We should define success quantitatively.

## Logo reconstruction

- Pixel similarity threshold at source resolution
- Maximum edge deviation
- Palette error
- Anchor count
- Path count
- Transparent-edge quality
- Small-size readability
- SVG validation
- No unsafe content
- No raster dependency after confirmed replacement

## Rendering

- Stage/export pixel parity
- No path jitter during motion
- Stable masks
- Deterministic frame output
- Correct aspect-ratio scaling
- No clipping at safe-zone boundaries
- Export parity across MP4/WebM/PNG/SVG

## Agent control

Every vector control visible to the user must also be:

- Representable in MotionDoc
- Addressable by semantic ID
- Available in the Co-Director grammar
- Validated before application
- Undoable
- Testable
- Exportable

That prevents a repeat of the earlier Audio-tab gap, where controls existed in the UI before the agent had complete authority.

---

# Final recommendation

We should build this as a named major milestone:

# **M2 VECTOR — Vector Intelligence, Logo DNA & Procedural Motion**

Its three pillars should be:

1. **Draw Anything**  
   Real paths, Boolean geometry, masks, gradients, reusable symbols and advanced shapes.

2. **Rebuild Anything**  
   Convert uploaded logos and graphics into clean, editable, animation-ready vectors—with measurable similarity and human approval.

3. **Animate Anything**  
   Draw-on, morphing, handwriting, text-on-path, masks, repeaters, motion paths and vector-to-3D.

The most important architectural decision is this:

> **Do not add a collection of disconnected shape presets. Build one unified vector scene graph shared by the user, agent, timeline, renderer and exporter.**

If we do that properly, the Co-Director stops being an agent that merely chooses templates and positions layers. It becomes a genuine **geometric designer and motion artist** capable of reconstructing identity systems, drawing custom illustrations, building diagrams, animating typography, and turning any vector idea into cinematic motion.

---

# EXPANDED RESEARCH — M2 CREATION ENGINE

The original research leaned too heavily toward reconstructing existing artwork. Tracing is valuable, but it should be only one doorway into a much larger creative system.

The real opportunity is to let M2M invent, draw, write, illustrate, animate and art-direct original visual worlds from first principles.

# The expanded vision: M2M should become a Vector Creation Engine

The new system should have four equal pillars:

1. **Draw** — construct original geometry manually or conversationally
2. **Write** — create expressive lettering, calligraphy and kinetic typography
3. **Design** — build complete compositions, illustrations, diagrams and identity systems
4. **Animate** — turn all those structures into motion graphics

Tracing becomes a fifth supporting pillar:

5. **Reconstruct** — convert external artwork into editable M2M geometry

> We are not building a tracing feature with drawing controls. We are building an AI-native visual creation language that also happens to trace images.

## 1. Original motion-graphics creation

With a genuine vector engine, the agent should be able to create complete motion graphics without relying on starter templates, imported logos or generated images.

### Broadcast motion packages

Users and the agent could create opening title sequences, lower thirds, news tickers, channel idents, sports score graphics, election and weather graphics, name straps, sponsor bumpers, end cards, segment dividers, animated watermarks and complete broadcast identity packages.

These are naturally suited to vectors because they rely on repeated geometric systems, strong typography, masks, data binding, clean transitions, reusable symbols and responsive layouts.

Example:

> “Create a complete emerald-and-gold finance broadcast package: opener, lower third, market ticker, five chapter transitions and closing slate.”

The agent should create a shared design system and derive every component from it—not produce unrelated scenes.

### Explainer motion graphics

The tools should create animated process diagrams, product architecture maps, network topology, data pipelines, before-and-after comparisons, timelines, scientific diagrams, financial flows, educational illustrations, technical breakdowns, cause-and-effect sequences, map journeys and system relationships.

Example:

> “Explain how an API request moves from a mobile app through the gateway, authentication, database and cache.”

The agent creates named nodes, connectors and packets, then animates the request, routing, authentication, cache behavior, database access, response and latency values. This should be editable geometry and data—not a generated picture pretending to be a diagram.

### Abstract motion design

The engine should support kinetic grids, optical patterns, repeating lines, radial systems, morphing blobs, geometric tunnels, particle constellations, ribbon systems, animated contour maps, moiré patterns, halftone fields, Bauhaus compositions, Swiss typographic systems, constructivist graphics, generative editorial layouts and audio-reactive vector systems.

Repeaters and live modifiers are critical. Established vector-motion formats already use trim paths, offset paths, Boolean merge paths, corner rounding and repeaters: https://lottie-animation-community.github.io/docs/specs/layers/shapes/

## 2. Writing and lettering as a major product area

Writing is much broader than placing text on screen. M2M should support:

1. Typeset text
2. Hand-drawn writing
3. Custom letterform design

### Handwriting Studio

The user should be able to write with pencil, ballpoint, fountain pen, brush pen, marker, chalk, crayon, technical pen, neon tube, engraving tool, dry brush, monoline pen and calligraphy nib.

Each brush should expose width, pressure response, velocity response, tilt, angle, taper, smoothing, stabilization, texture, opacity buildup, ink spread, edge roughness, start cap and end cap.

Writing animation modes:

- Real-time stroke replay
- Constant-speed writing
- Natural hand-speed replay
- Word-by-word writing
- Letter-by-letter writing
- Stroke-order writing
- Write and erase
- Ink appearing behind the pen tip
- Chalk dust following the stroke
- Marker bleed
- Fountain-pen pressure variation
- Signature flourish
- Scribble correction
- Hand-drawn underline
- Circled annotation
- Animated strike-through

The original pen stroke should preserve timestamps, pressure and velocity where available, producing authentic playback rather than a generic left-to-right mask.

### The agent should be able to write and draw

The agent needs stroke-generation tools, not only text objects.

Examples:

> “Write ‘Built for Motion’ as one continuous energetic brush stroke.”

> “Draw a hand-sketched arrow from the headline to the product.”

> “Circle the 38% metric twice with an imperfect red marker.”

> “Write the final date slowly, pause, then underline it.”

The agent should generate editable centerline paths with pressure profiles. Rough.js may support sketch-like SVG/Canvas treatments under MIT, while M2M preserves the clean underlying geometry: https://www.npmjs.com/package/roughjs/v/4.5.0

### Calligraphy and lettering construction

Users should be able to draw skeletal letter strokes, apply calligraphic nib profiles, expand strokes into outlines, edit individual letterforms and terminals, create ligatures, join letters, modify counters, balance optical spacing, convert text to outlines and combine letters with Boolean operations.

Agent examples:

> “Turn the crossbar of the A into a rising arrow.”

> “Connect the final R into an underline.”

> “Make the O a perfect ring and use it as the logo symbol.”

> “Create a monogram by interlocking M and 2 without reducing legibility.”

## 3. Kinetic typography as its own engine

### Character-level motion

Every glyph should independently support position, rotation, scale, opacity, blur, fill, stroke, path deformation, baseline offset, tracking, variable-font axes, mask, delay and audio response.

### Word-level motion

- Word cascades
- Elastic spacing
- Editorial line breaks
- Marquee systems
- Sliding word replacement
- Masked word swaps
- Phrase rotation
- Typographic stairs
- Radial word arrangements
- Text wrapping around objects

### Line-level choreography

- Lines entering from different directions
- Paragraph reflow animation
- One line pushing another
- Headline compression
- Subtitle expansion
- Line-to-shape transformations
- Lines becoming diagram connectors

### Variable-font animation

Variable fonts expose continuous axes including weight, width, slant, italic and optical size, plus custom axes such as casualness, roundness, grade and monospace behavior. These can be smoothly animated: https://clagnut.com/blog/2389

This enables condensed-to-extended text, music-responsive weight, formal-to-playful letterforms, monospaced code transforming into editorial text, optical-size changes during zooms and evolving typographic personalities.

## 4. Original logo and identity design

Logo tracing should not overshadow original identity creation. M2M should create wordmarks, monograms, geometric marks, emblems, badges, mascot marks, combination marks, responsive logo families, icon systems, brand patterns and motion identities.

### Logo construction modes

**Geometric construction:** circles, squares, grids, golden-ratio guides, shared radii, tangent curves, symmetry, modular angles and negative space.

**Typographic construction:** custom wordmarks, modified glyphs, ligatures, letter substitutions, monograms and initial-based symbols.

**Symbolic construction:** translating concepts such as growth, connection, speed, trust, creativity, precision and community into visual relationships.

### Identity systems, not isolated logos

The agent should derive primary and secondary logos, icon-only, horizontal and vertical lockups, monochrome and dark-background versions, small-size simplified marks, social avatars, favicons, brand patterns, motion signatures, intro/outro treatments, lower thirds, typography systems and safe-space rules.

Example:

> “Design an identity for a Nigerian AI infrastructure company: global, precise and warm—not generic circuit-board imagery.”

The agent should explore multiple geometric concepts, explain them, and finalize only after user selection.

## 5. Illustration creation

The engine should support flat/editorial characters, objects, architecture, landscapes, metaphors, product diagrams, isometric scenes, cut-paper compositions, collages, minimal line drawings and technical illustration.

Style systems could include geometric flat, editorial ink, Swiss minimal, risograph, screen print, paper cutout, blueprint, engraving, technical manual, clay-vector hybrid, neon line art, halftone comic, children’s illustration, luxury linework and futuristic HUD.

A non-destructive style stack could preserve base geometry while applying variable-width stroke, roughness, duplicate offset, halftone fill, paper grain, mask and highlight.

## 6. Character and mascot animation

The vector engine should eventually support bone hierarchy, parenting, inverse kinematics, weighted path deformation, mesh deformation, pose libraries, facial controls, eye direction, mouth shapes, lip synchronization, secondary motion, spring constraints, follow-through, walk cycles, hand poses and character state machines.

Rive demonstrates weighting Bézier vertices and handles to bones and deforming raster meshes: https://rive.app/docs/editor/manipulating-shapes/bones and https://rive.app/docs/editor/manipulating-shapes/meshes

This could become **M2 Puppet**.

The existing voice system could drive mouth visemes, jaw movement, blinks, head nods, eyebrow emphasis, breathing, gesture beats, sentence emphasis and final-pose holds.

## 7. Procedural design and generative art

This may become M2M’s strongest differentiator.

### Repeaters

A single object could generate radial flowers, tunnel fields, orbit systems, spirals, scales, decorative borders, isometric tiles, concentric systems, echo trails and motion streaks.

Controls include copy count, position increment, rotation increment, scale increment, opacity range, color progression, time delay, randomness, seed and path distribution.

### Pattern generators

- Grid
- Brick
- Hexagonal
- Isometric
- Radial
- Fibonacci
- Voronoi
- Truchet tiles
- Wave interference
- Guilloché
- Dot matrix
- Halftone
- Crosshatch
- Contour lines
- Topographic fields
- Circuit networks

### Field-driven design

Geometry could respond to distance from a point or path, noise, audio amplitude/frequency, image luminance, stage position, time, data values and other geometry.

Example:

> “Create a field of 400 dots that bends around the headline and pulses outward when the narration says ‘scale’.”

### Deterministic randomness

Every generated design needs a seed so it reproduces exactly, exports consistently and supports controlled variations.

## 8. Data-driven motion graphics

Vectors should connect directly to structured data. D3’s shape generators demonstrate data-driven arcs, lines, areas, curves, links, pies and stacks that output SVG or Canvas geometry: https://d3js.org/d3-shape

Data sources could include manual values, CSV, JSON, connected APIs later, Google Sheets when enabled, project variables, audio analysis, timeline values and agent-generated datasets.

Animated visualizations could include bar growth, line drawing, donut assembly, ranking transitions, value counting, scatter clustering, map routes, Sankey flows, network pulses, timeline progression, before/after morphs and chart-to-word transformations.

## 9. Design effects unlocked by vectors

SVG turbulence and displacement enable heat haze, water distortion, liquid text, analog warp, hand-drawn wobble, fabric ripple, smoke-like motion, melting logos and glitch effects. `feTurbulence` creates Perlin noise and `feDisplacementMap` turns image channels into spatial displacement; relevant parameters are animatable: https://www.w3.org/TR/2000/CR-SVG-20000802/filters.html

Material effects could include metallic emboss, gilded type, letterpress, ink bleed, frosted glass, neon tube, chrome, holographic gradients, paper fiber, photocopy, risograph misregistration, woodcut, etching and worn print.

Expensive effects require quality tiers, preview controls, mobile fallbacks, cached intermediates and selective rasterization.

## 10. A live shape-modifier stack

Every vector group should support non-destructive geometry modifiers:

- Round corners
- Offset path
- Inflate/deflate
- Pucker/bloat
- Twist
- Zigzag
- Wave
- Roughen
- Simplify
- Smooth
- Taper
- Variable width
- Mirror
- Symmetry
- Repeat
- Radial repeat
- Blend between paths
- Boolean combine
- Outline stroke
- Path trim

A star could flow through round corners, offset, radial repeat, rotation and color progression. Changing the original point count would update the whole design.

## 11. Motion modifiers

Geometry modifiers should have motion equivalents: delayed repeated copies, animated modifier strength, roundness, offset, twist, noise seed, repeater count, trim, pattern phase, field force, Boolean reveal and gradient propagation.

Example:

> “Start with one ring, repeat it outward 16 times, delay each copy by two frames, then reverse the wave.”

## 12. Visual compositing and custom transitions

The vector engine should create shape wipes, radial wipes, liquid wipes, line sweeps, scribble wipes, mosaic reveals, repeating-tile transitions, logo-shaped apertures, typographic wipes, paper tears, ink spreads, geometric shutters, iris transitions, contour floods, chart transitions and morph transitions.

Any path could become a transition mask.

## 13. Vector choreography with audio

Vector motion should respond to beats, transients, frequency bands, narration words, sentence boundaries, emotional emphasis and sound-effect events.

Examples include strokes drawing on whooshes, logos snapping on chimes, fields pulsing on bass, variable-font weight responding to stressed words, charts rising during spoken numbers and gradient sweeps following musical phrases.

## 14. Camera, depth and vector-to-3D

Vector groups should support Z position, perspective, parallax, depth blur, extrusion, lighting response, layer shadows, 3D orientation and camera-facing behavior.

This enables multiplane editorial scenes, paper-cut depth, parallax maps, typography tunnels, exploded diagrams, data landscapes and vector corridors.

Closed paths could become extruded geometry, beveled logos, neon tubes, wires, cutouts, embosses, debosses, metallic emblems and 3D text outlines.

## 15. Original creative workflows

### Motion identity from words alone

The agent develops concepts, builds geometric marks, designs a custom wordmark, creates a palette and patterns, builds intro/outro motion, creates title/lower-third systems and generates responsive variants.

### Educational animation from a sketch

The agent recognizes rough boxes/arrows/labels, converts them into clean semantic geometry, preserves selected hand-drawn parts, aligns the system, applies design language and adds sequential construction animation.

### Kinetic title sequence

The agent can begin with monospaced outlined glyphs, animate measurement marks, width and weight axes, soften corners, introduce handwritten irregularity and turn grid lines into organic paths.

### Complete infographic film

The agent chooses chart forms, builds hierarchy, generates icons, creates state transitions, writes captions, adds voiceover, synchronizes values and exports both video and editable vectors.

### Draw and animate a mascot

The agent builds named components, creates a rig, adds facial poses and creates idle, point, wave and celebration actions synchronized to narration.

## 16. Agent creative modes

- **Construct Mode:** precise logos, diagrams, interfaces and charts
- **Draw Mode:** expressive strokes, calligraphy, annotations and illustration
- **Generate Mode:** patterns, fields and abstract/procedural motion
- **Animate Mode:** choreography from existing artwork
- **Reconstruct Mode:** tracing and semantic rebuilding
- **Art-Direct Mode:** coordination of all modes under one visual language

## 17. Agent visual self-evaluation

After vector operations, the system should evaluate safe zones, overlap, tangency, spacing, symmetry, contrast, stroke consistency, anchor complexity, small-size legibility, visual balance, motion collisions and export compatibility.

## 18. User-agent co-creation

The ideal loop is:

1. User roughly draws or describes
2. Agent proposes structure
3. User adjusts visually
4. Agent understands those adjustments
5. User requests controlled variants
6. Agent animates the selected direction
7. Every path and keyframe remains editable

## 19. Seven-layer product architecture

1. **Geometry** — paths, primitives, groups, symbols and constraints
2. **Appearance** — fill, stroke, gradient, pattern, texture and effects
3. **Modifiers** — repeat, trim, offset, round, roughen, twist and Boolean operations
4. **Typography and Writing** — live text, glyph outlines, handwriting, calligraphy and variable fonts
5. **Rigging and Deformation** — bones, meshes, IK, weighted paths and secondary motion
6. **Animation** — keyframes, morphing, path motion, procedural motion and audio reaction
7. **Intelligence** — semantics, analysis, reasoning, tracing, self-evaluation and conversational control

## 20. Revised milestones

1. **M2 Vector Foundation** — paths, Pen, node editing, groups, paint, Boolean operations, SVG and agent parity
2. **M2 Vector Motion** — trim paths, repeaters, modifiers, morphing, masks and timeline channels
3. **M2 Writing & Type Lab** — handwriting, brushes, calligraphy, glyph outlines, text paths, variable fonts and kinetic typography
4. **M2 Logo DNA & Identity** — tracing, reconstruction, original logo design, responsive identities and motion signatures
5. **M2 Procedural Design** — patterns, fields, generative geometry, data/audio binding and deterministic seeds
6. **M2 Illustration & Diagram Studio** — illustration, widgets, charts, technical drawings and explainers
7. **M2 Puppet** — bones, meshes, constraints, facial controls, lip sync and character states
8. **M2 Vector Dimension** — vector-to-3D, extrusion, 2.5D scenes, camera depth and compositing

# Expanded conclusion

The feature should not be framed as “let users draw shapes and trace logos.” It should be framed as **M2 CREATION ENGINE**: a unified system where users and the agent can draw original art, write by hand, design letterforms, construct logos and identities, create illustrations and patterns, build diagrams, visualize data, rig characters, animate every path, choreograph visuals to sound, convert vectors into 3D and reconstruct existing artwork when needed.

> Anything the user can create, the agent must also be able to create. Anything the agent creates must remain editable by the user. Anything visible on Stage must survive deterministic export.

---

# SHOWCASE TEMPLATE PLAN — “M2 VECTOR: SIGNAL BECOMES STORY”

The feature must launch with a flagship template that teaches by demonstration. It should not be a passive finished video; it should be an editable tour in which every beat isolates a major capability and lets users inspect the actual paths, modifiers, rig, timeline channels and agent instructions.

## Template purpose

- Prove that M2M can originate designs, not only arrange assets
- Give users immediately reusable vector objects and recipes
- Demonstrate complete user/agent parity
- Show Stage-to-export fidelity
- Serve as an automated regression fixture for the full vector engine

## Recommended format

- Title: **Signal Becomes Story — M2 Vector Creation Film**
- Aspect ratio: primary `16:9`, with responsive `9:16` and `1:1` reflow variants
- Duration: approximately 55–70 seconds
- Beats: 12
- Style: midnight mineral background, electric coral signal color, warm ivory typography, cyan technical accent
- Audio: synchronized procedural clicks, pen texture, magnetic snaps, vector sweeps and a concise Studio Neural voiceover

## Beat 1 — Empty Stage to First Point

A single anchor appears. Bézier handles extend. The path grows into an elegant curve.

Demonstrates:

- Pen path
- Anchor/handle animation
- Trim-path draw-on
- Agent-created geometry

## Beat 2 — Primitive Construction

Circles, arcs and rectangles combine into a new abstract symbol using Boolean operations.

Demonstrates:

- Parametric primitives
- Alignment and tangency
- Union/subtract/intersect
- Constraint system

## Beat 3 — Live Modifier Stack

One simple star evolves through rounding, offset, twist and radial repetition into a sophisticated graphic field.

Demonstrates:

- Live non-destructive modifiers
- Repeaters
- Animated modifier strength
- Deterministic seed

## Beat 4 — Writing by Hand

The phrase **“MAKE MOTION HUMAN”** is written with a pressure-sensitive brush, followed by a hand-drawn underline and annotation circle.

Demonstrates:

- Centerline brush strokes
- Pressure/velocity profiles
- Natural stroke replay
- Agent handwriting operations

## Beat 5 — Kinetic Variable Type

A condensed mechanical title expands, gains weight, softens and transforms into expressive editorial typography.

Demonstrates:

- Variable-font axes
- Character and word choreography
- Tracking/baseline animation
- Grid-to-human visual transition

## Beat 6 — Original Logo Creation

Geometry from earlier beats resolves into a fresh **M2 VECTOR** emblem and wordmark—not an imported asset.

Demonstrates:

- Original logo construction
- Custom glyph/wordmark editing
- Responsive lockup
- Semantic part naming

## Beat 7 — Logo DNA Reconstruction

A small sample raster badge appears beside its reconstructed vector. A difference wipe shows fidelity; the raster disappears only after approval.

Demonstrates:

- Raster trace
- Primitive recognition
- Path simplification
- Original/vector comparison
- Non-destructive replacement

## Beat 8 — Data Becomes Design

A short numeric series becomes a line chart, then a radial chart, then morphs into the M2 emblem.

Demonstrates:

- Data-driven geometry
- Chart animation
- Path normalization and morphing
- Semantic data binding

## Beat 9 — Procedural World

A dot field flows around typography, reacts to narration emphasis and expands on the musical beat.

Demonstrates:

- Field forces
- Audio/narration reactivity
- Safe-zone avoidance
- High-instance procedural rendering

## Beat 10 — Illustration and Puppet

Simple shapes assemble into a friendly vector character that blinks, waves and speaks one short line.

Demonstrates:

- Illustration construction
- Bones and weighted deformation
- Facial controls
- Voice-driven lip/gesture synchronization

## Beat 11 — Vector Enters Dimension

The M2 emblem extrudes into 3D, receives a brushed-metal material and rotates through cinematic lighting while retaining its original vector profile.

Demonstrates:

- Vector-to-3D bridge
- Extrusion and bevel
- Material and lighting
- 2D/3D continuity

## Beat 12 — Complete Motion System

Logo, typography, procedural field, data graphic, handwriting and character converge into one polished end card.

Final line:

> **DRAW IT. WRITE IT. BUILD IT. MOVE IT.**

Demonstrates:

- Unified scene graph
- Reusable symbols
- Full-track audio choreography
- Responsive composition
- Deterministic final export

## Template inspection features

Every beat should include:

- **Open in Vector Studio**
- **Show Construction**
- **Show Modifier Stack**
- **Show Agent Recipe**
- **Duplicate and Remix**
- **Convert to SVG**
- **Use as Transition** where applicable
- **Explain This Beat** agent action

## Template as acceptance test

The showcase should automatically verify:

- User and agent can edit every demonstrated property
- SVG import/export round-trips
- MP4/WebM/PNG/SVG outputs match Stage
- Paths do not jitter
- Text remains legible across aspect ratios
- Masks and modifiers remain stable
- Procedural seeds are deterministic
- Logo trace approval is non-destructive
- Vector-to-3D retains its profile
- Reduced-motion fallback is available

This template should ship with the feature and appear prominently on the landing page as an interactive proof that M2M is no longer only arranging motion—it is creating visual language from first principles.

## Delivery Status as of v0.08.34 (historical; current release is v0.08.35)

> This status supersedes the older “Remaining Delivery Phases (updated after v0.07.66)” and the earlier Phase 4-only handoff at the end of this research paper. The canonical open-work inventory is [`REMAINING-WORK.md`](REMAINING-WORK.md); this long paper remains research, not a commitment to build every proposal.

| Workstream | Engineering status | Still open |
|---|---|---|
| M2 VECTOR research Phase 1 — Vector Core | Implemented in the product's Phase 4 Vector Workbench: paths/primitives, drawing/node tools, booleans, masks, gradients, symbols, SVG import/export and agent operations. | R0.1 manual owner acceptance only; this is not an unbuilt vector-core feature. |
| M2 VECTOR research Phase 2 — Logo DNA | Browser-side raster trace workflow is implemented: color/monochrome, corner-background isolation, palette, editable color-grouped paths, similarity/complexity, difference heatmap and approve/keep/reject. | Semantic part segmentation, true primitive/typography recognition, dedicated trace-correction UX and a dedicated regression suite are not evidenced; these narrow quality/coverage gaps map to R2. Do not describe the base workflow as unimplemented. |
| M2 VECTOR research Phase 3 — Vector Motion | Draw-on/trim, path motion/morph, repeater copy-count keyframes and seeded modifiers ship with the product's Phase 5 motion system. | Dash-offset and mask-reveal channels, per-node keyframes, gradient-stop animation and logo recipes remain R3 candidates. |
| M2 VECTOR research Phase 4 — Typography Laboratory | Rich-text `*accent*` / `~underline~` / `==highlight pill==` marks, blinking typewriter caret, word-stagger and narration-timed reveals are implemented with Stage/export parity. | Text-on-path, glyph outlines, variable-font/kerning controls, dedicated character/word/line authoring and outline morphing remain R2. |
| M2 VECTOR research Phase 5 — Widgets and Procedural Graphics | The current widget/primitive catalogue, `ProcessFlow` stepper layouts, `BentoRevealGrid`, device compounds and `vectorRepeater` are delivered. | Only the missing dedicated widget families, distribution layouts, linked connectors/cursor actors and advanced editable procedural generators map to R3. |
| M2 VECTOR research Phase 6 — Vector-to-3D and Brand Systems | Phase 4 linked symbols and current bounded 3D primitives/decals are shipped; no generic vector extrusion or full identity system is present. | Identity systems map to R2; a vector-to-3D bridge remains an R5 evaluation, not current runtime support. |
| M2 VECTOR showcase | `Signal Becomes Story` is already present as a 13+ beat preview/showcase family with regression coverage. | Keep it as a cumulative regression/acceptance artifact; update it only as separately approved capabilities ship, not as a future template-build task. |
| Phase 3 — Scene Intelligence | Accepted, per the previous delivery record. | No additional Phase 3 implementation is listed; any autonomy expansion is assigned to R4 (agent loop) and R7 (platform operations). |
| Phase 4 — Vector Workbench | Implementation and automated verification complete. | R0.1 is manual owner acceptance using `PHASE 4 - VECTOR WORKBENCH ACCEPTANCE.md`. |
| Phase 5 — Motion Systems | Implementation and automated verification complete. | R0.2 is owner acceptance of the Motion Systems Lab and lamp scenarios. |
| Phase 5.5 — Context and Continuity | Implementation and deterministic tests complete. | R0.3 is owner acceptance of the six continuity scenarios. Provider changes remain owner-directed; automatic failover is superseded by the no-silent-switch rule. |
| Phase 6 — Creative Intelligence | Deterministic core implemented. | R0.4 is live weak-model acceptance; remaining reference grounding and dedicated brief/re-deal UI map to R4. See `PHASE 6 - CREATIVE INTELLIGENCE.md`. |
| Launch Film / Wisp (older Phase 7 label) | Implementation and regression fixture recorded in `PHASE 7 PROPOSAL - LAUNCH FILM (Reference Gap Analysis).md`. | R0.5 is the in-product Wisp replication acceptance prompt. |
| Rig / Prop Cinema / Autonomy (older Phases 8–10 labels) | Implementation record exists in `PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA, RELIABLE BUILDS.md`. | R0.6 is owner acceptance of the rig/prop/autonomy scenarios. |
| Phase 11 — Production Platform | Proposal mapped to unified Phase R7. | Collaboration/platform work is phased after the authoring/render core; detailed list is in `REMAINING-WORK.md`. |
| Next-Gen foundations | Bounded 3D/timing/export slice shipped in v0.08.33; PR #47 merged. | Remaining proposals and owner-gated work are assigned in `NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md` and `REMAINING-WORK.md`; assignment alone is not implementation approval. |

## Phase Gate Rule

For every scheduled phase: begin implementation only when the owner starts/authorizes that phase; complete its scope, tests/parity checks and fixture; run the repository verification suite and production build; then provide one final owner acceptance handoff. Fix acceptance issues before closing the phase. A phase assignment records roadmap ownership and priority only; it is not implementation approval or a claim of implementation. Code, automated tests and a merged PR do not by themselves equal owner acceptance.

The 2026-11-29 Phase 4 delivery-rule revision remains historical guidance for that phase. Phase 4's implementation handoff is complete, but final acceptance is still open. See [`PHASE 4 - VECTOR WORKBENCH ACCEPTANCE.md`](PHASE%204%20-%20VECTOR%20WORKBENCH%20ACCEPTANCE.md).
