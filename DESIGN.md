---
name: M2M Studio UI
spec: google-labs-code/design.md
version: 1.0.0
theme:
  mode: dark-default
  brand: "#6A3FD0"
  secondary: "#2BB8E6"
  gradient: "linear-gradient(135deg, #8FD7EF 0%, #9897FE 50%, #6A3FD0 100%)"
colors:
  bg-canvas: "#0B0C10"
  bg-surface: "#12141A"
  bg-panel: "#171921"
  bg-elevated: "#1E212B"
  bg-inset: "#0E1015"
  cinema-mat: "#07080B"
  text-primary: "#F4F5F8"
  text-secondary: "#A5AAB8"
  text-muted: "#6F7585"
  text-brand: "#B9A2FF"
  accent: "#6A3FD0"
  accent-2: "#2BB8E6"
  border-subtle: "rgba(255, 255, 255, 0.08)"
  border-strong: "rgba(255, 255, 255, 0.16)"
  border-accent: "rgba(143, 215, 239, 0.45)"
  ok: "#2ECC71"
  warn: "#F5A623"
radii:
  sm: "6px"
  md: "10px"
  lg: "14px"
  pill: "999px"
typography:
  sans: "Inter, system-ui, sans-serif"
  mono: "JetBrains Mono, ui-monospace, monospace"
layout:
  topbarHeight: "50px"
  desktopColumns:
    portrait: "minmax(420px, 1.4fr) minmax(260px, 0.85fr) minmax(340px, 1.05fr)"
    square: "minmax(400px, 1.28fr) minmax(250px, 0.8fr) minmax(380px, 1.2fr)"
    landscape: "minmax(380px, 1.15fr) minmax(240px, 0.72fr) minmax(440px, 1.45fr)"
---

# M2M Studio Design System (`DESIGN.md`)

## 1. Visual Identity & Surfaces
M2M Studio is a cinema-grade 2D, 2.5D, and 3D motion graphics editor.
- **Cinema Mat (`--m2m-cinema-mat`)** surrounds the live Stage canvas so motion graphics and glow effects read with true contrast.
- **Surface Hierarchy** steps cleanly from `--m2m-bg-inset` -> `--m2m-bg-surface` -> `--m2m-bg-panel` -> `--m2m-bg-elevated`.
- **Tokens Only:** Every Studio shell component (`src/shell/*`, `src/inspector/*`, `src/timeline/*`, `src/rail/*`) MUST use `var(--m2m-*)` CSS custom properties. Raw hex colors in Studio shell TSX/CSS are forbidden and enforced by `npm run check:tokens`.

## 2. Desktop 3-Column Architecture
On desktop (`>= 1024px`, excluding `desktopPortraitPhone` and `compactLandscape`), the editor uses a **3-column grid** inside `.m2m-desktop-body`:
1. **Column 1 — Primary Workspace (Left, Widest Column):**
   - Contains the **single-line** primary tab strip (`Layers`, `Slots`, `Assets`, `Props`, `Style`, `Camera`, `Audio`, `AI`, `Rigs`).
   - Tabs MUST stay on one horizontal row (`flex-wrap: nowrap`) with horizontal overflow scroll fallback on narrower desktop widths.
   - `Props`, `Style`, `Camera`, and `Audio` pass `forcedSection` to `InspectorPanel` so duplicate inner sub-tabs are never rendered.
   - `AI` (`AgentRailPanel`) receives generous reading width for Co-Director messages and prompt composition.
   - Independently collapsible via `col1Collapsed`.
2. **Column 2 — Timeline & Beat Tools (Middle Column):**
   - Renders `TimelineDock` in **`layout="vertical"`** mode.
   - Beats stack vertically as scannable storyboard cards with duration, progress status, layer count, and expandable per-beat layer timing tracks.
   - Independently collapsible via `col2Collapsed`.
3. **Column 3 — Dynamic Stage Canvas (Right Column):**
   - Full-height dedicated stage (`StageViewport`) with zero bottom timeline obstruction.
   - `data-aspect` (`9:16`, `4:5`, `1:1`, `16:9`) dynamically tunes the 3-column grid track proportions so `9:16` portrait projects fill the full column height cleanly while `16:9` landscape projects receive wider stage width.
   - Collapsing Column 1 and/or Column 2 expands Column 3 seamlessly for cinema preview.

## 3. Mobile & Compact Preservation Rules (Do's & Don'ts)
- **DO NOT** alter the mobile bottom-sheet layout, `desktopPortraitPhone`, or `compactLandscape` branches.
- **DO NOT** pass `layout="vertical"` to mobile or `compactLandscape` `TimelineDock` instances; they keep `layout="horizontal"`.
- **DO NOT** wrap the desktop Column 1 tab bar onto multiple lines.
- **DO NOT** duplicate `Props | Style | Camera | Audio` inside `InspectorPanel` when driven by the Column 1 tab bar.
