> **ARCHIVED PROPOSAL — NOT CURRENT PRODUCT STATUS.** This large A–Z blueprint is preserved for historical context. It contains speculative concepts and claims that were never shipped or have since been superseded; do not treat it as a source of current product capabilities. Use [`../../plan.md`](../../plan.md) for the current overview and [`../../REMAINING-WORK.md`](../../REMAINING-WORK.md) for the actionable backlog. All open concepts from this blueprint are assigned to unified phases R1–R7 in [`../../REMAINING-WORK.md`](../../REMAINING-WORK.md); see that phase map for ownership, priority and gates. Assignment is not implementation approval or a supported-capability claim.
>
> The original contents are retained below as historical research; old feature claims and release/version references are not maintained.

# M2M Studio — Master Implementation Plan (A–Z)

> **Current capability correction — v0.08.32:** This plan contains historical design/roadmap text. Legacy built-in foreground assembly presets, 3D text heroes, and 3D widget presets are retired and JSON imports reject them. The approved bounded `Primitive3D`, validated face decals, and deterministic `VoxelSwarm3D` subset is supported, alongside human-uploaded `CustomGlb`, 3D background worlds, and camera/rig features. MotionDoc still rejects arbitrary AI-authored mesh payloads and generic sphere/orbit duplicators.

> **Product Identity & Stack:** **`M2M Studio`** (*Miracles2Motion Studio*, paired with the **`M2`** folded-ribbon monogram — where `M²` = `M × M` = *Miracles 2 Motion*), built on **React + Vite + TypeScript** (`Museware` architecture: shared document tree, blueprint-before-pixels, unified 50-step undo/redo, deterministic lint/QA gates, and our custom **`/home/user/m2m-ui-tokens.json`** design system with zero raw shell hex) — fused with **OpenUI Lang (`@openuidev/lang-core` / `@openuidev/react-lang`)** for streaming-first, provider-universal generative output, and an industrial-grade **deterministic Three.js + WebGL2 + Canvas2D + WebCodecs + WebAudio pipeline** that exports portable **`.json`** projects and real **1080p/4K `.mp4`** videos with synchronized sound.

---

## Table of Contents

1. [Executive Summary & Core Architectural Shifts](#1-executive-summary--core-architectural-shifts)
2. [Why OpenUI Lang Replaces Fragile Multi-Provider Tool Schemas](#2-why-openui-lang-replaces-fragile-multi-provider-tool-schemas)
3. [Universal Multi-Provider BYOK Gateway & Offline Engine](#3-universal-multi-provider-byok-gateway--offline-engine)
4. [Typography & Font Architecture (Curated Voices, Custom Fonts, Zero Slop)](#4-typography--font-architecture-curated-voices-custom-fonts-zero-slop)
5. [Sound, Foley, Music & Voiceover Sync Engine (4-Track Audio -> MP4)](#5-sound-foley-music--voiceover-sync-engine-4-track-audio---mp4)
6. [Stage Grounds, Tactile Materials, Featherweight 3D/Shader Worlds & Morphing Backgrounds](#6-stage-grounds-tactile-materials-featherweight-3dshader-worlds--morphing-backgrounds)
7. [2.5D/3D Virtual Cinematography, Camera Components & AI Cinematographer](#7-25d3d-virtual-cinematography-camera-components--ai-cinematographer)
8. [Complex Animation Physics, Shared-Element Morphing & 12 Spatial Transitions](#8-complex-animation-physics-shared-element-morphing--12-spatial-transitions)
9. [3-Tier Icon, Metaphor Card, Bento & Media Architecture](#9-3-tier-icon-metaphor-card-bento--media-architecture)
10. [The Shared `MotionDoc` Schema, OpenUI Bidirectional Sync & Op Engine](#10-the-shared-motiondoc-schema-openui-bidirectional-sync--op-engine)
11. [Deterministic Hybrid 2D + WebGL2 Perspective Frame & `.mp4` Export Engine](#11-deterministic-hybrid-2d--webgl2-perspective-frame--mp4-export-engine)
12. [Video Aspect Ratios, Resolutions, Cinema Viewport & Auto-Reflow Math](#12-video-aspect-ratios-resolutions-cinema-viewport--auto-reflow-math)
13. [Studio Shell, Four User Loops & Platform Safe Zones](#13-studio-shell-four-user-loops--platform-safe-zones)
14. [2026 Frontier Motion Capabilities (World-Canvas, Retention Telemetry, Audio-Reactive, Campaign Packs)](#14-2026-frontier-motion-capabilities-world-canvas-retention-telemetry-audio-reactive-campaign-packs)
15. [Repository Structure, Quality Gates & Phased Build Roadmap](#15-repository-structure-quality-gates--phased-build-roadmap)

---

## 1. Executive Summary & Core Architectural Shifts

Your original workflow (`SKILL.md` + `motion-tokens.json` + `brand-kit.json` + `render.py`) proved a powerful thesis: **strict design constraints + deterministic web motion beat generic AI video slop.** However, pasting context into chat to generate monolithic HTML files hits four ceilings:
1. **Refinement drift:** Fixing one beat requires re-prompting and risking regressions in already-approved beats.
2. **Aesthetic lock-in:** Locking every video to one font (`Inter`), one `#f6f5f0` background, silent playback, and ~6 CSS cards eventually makes videos #10–#50 look repetitive.
3. **Provider fragility:** Relying on one vendor API or deep JSON tool-calling schemas breaks across Claude, Gemini, OpenAI, NVIDIA NIM, and open-weight models.
4. **Export friction:** Screen-recording HTML on a phone (or running local Python Playwright + `ffmpeg`) doesn't work seamlessly in a cloud/Vercel web app and leaves audio as a manual chore in an external editor.

### How We Solve All Four
* **One Shared `MotionDoc` State + 50-Step Undo/Redo (from Museware):** Hand edits in the Inspector/Timeline and AI edits land as atomic operations on the exact same document tree.
* **OpenUI Lang (`@openuidev/lang-core`) Instead of Heavy JSON Tool Blobs:** Models emit a compact, typed, streaming-first declarative language (~55–67% fewer tokens than JSON) that parses progressively as tokens stream and supports surgical statement-level patching (`mergeStatements`) without breaking on provider tool-schema depth limits.
* **Art-Directed Variety Without Slop:** Curated font archetypes + custom font upload, 6 editorial stage moods (including dark stage for `logo-white`), subtle virtual camera rigs, 20+ choreographed card widgets, and a 3-tier duotone icon system.
* **Client-Side Real `.mp4` + Synchronized 4-Track Audio:** A pure mathematical frame evaluator `evaluateFrame(doc, t)` + `OfflineAudioContext` mixes procedural UI foley, BPM music beds, and optional TTS/voiceover directly into a `1080×1920` H.264 + AAC `.mp4` in seconds via WebCodecs (`VideoEncoder` + `AudioEncoder` + `mp4-muxer`), with `ffmpeg.wasm` fallback.

---

## 2. Why OpenUI Lang Replaces Fragile Multi-Provider Tool Schemas

In Museware (`src/types/wire.ts`), two real production failures already showed the weakness of traditional LLM tool calling:
* `400 Recursive JSON schemas are not currently supported` (`$ref` rejection).
* `400 JSON schema exceeds maximum nesting depth of 10 levels` when sending rich component/op unions in `tools[]` on every turn.

When we open the studio to **any user-configured AI provider** (Anthropic Claude, Google Gemini, OpenAI, NVIDIA NIM, Groq, OpenRouter, Mistral, xAI, Ollama), native JSON tool calling gets even worse:
* **Gemini** rejects `additionalProperties` / open catchall objects in `functionDeclarations`.
* **OpenAI strict mode** requires closed schemas on every nested object.
* **NVIDIA NIM / Open-Weight Reasoning Models** (`deepseek-r1`, `llama-3.3-70b`, `qwen2.5`) frequently fail complex multi-tool JSON calls or burn 3× latency emitting verbose JSON syntax.

### The Refined OpenUI Architecture (`@openuidev/lang-core` + `@openuidev/react-lang`)

Instead of stuffing massive AST schemas into provider-specific `tools[]` payloads, we split agent communication into **two clean layers** powered by `thesysdev/openui`:

#### Layer A: Dual OpenUI Component Libraries (Streaming Structured Output)
We define our entire domain using OpenUI’s Zod-backed `defineComponent`, `defineFunction`, and `createLibrary`:

1. **`chatRailLibrary` (Interactive Studio Cards in the Chat Rail):**
   Rendered live via `<Renderer response={stream} library={chatRailLibrary} isStreaming={...} onAction={...} />`:
   * `DirectionPicker([DirectionOption(...)])` — Visual mood + font pairing + sound pack selector cards.
   * `StoryboardBlueprint(title, template, totalSeconds, [BeatRow(...)])` — **Mandatory Pre-Build Numbered Storyboard Gate** (inspired by `saas-animation`’s `storyboard.html` law: *Storyboard first, every time*). Displays 5–10 numbered shots with exact time range, miniature preview frame, headline, **Blue = VO line**, **Yellow = What moves & camera path**, and **Green = `->` How Shot $k$ shape-morphs into Shot $k+1$**. Blocks heavy stage build, 3D modeling, and sound generation until explicit approval (`Approve & Build`); user notes update the numbered storyboard first so structural changes cost near-zero tokens! Collapses to a compact receipt once approved (Museware Law #10).
   * `ClarifyChoice(question, [ChoicePill(...)])` — Single crisp question card.
   * `QAReportCard(score, [QACheckItem(...)])` — Live read-time, contrast, transition contact-sheet, and anti-slop verification receipt.

2. **`motionStageLibrary` (The Video Timeline & Scene Grammar):**
   Generated into the system prompt via `generateSystemPrompt({ library, promptOptions: { editMode: true } })`. Instead of verbose 2,500-token JSON ops, the model streams compact **OpenUI Lang** statements:

   ```text
   root = MotionVideo("Why Linear Animations Feel Robotic", "explainer", cfg, [b1, b2, b3, b4, b5, b6])
   cfg = StageConfig("9:16", "warmPaper", "geometricModern", "cleanGlass", "blurCrossfade", "gentleDrift")

   b1 = Beat("hook", 3.0, "Motion isn’t *decoration*./It’s physics.", null, "solo", false)
   b2 = Beat("concept", 3.0, "Real objects have *weight*.", c2, "stack", false)
   c2 = TimelineKeyframes(["Start", "Ease", "Settle"], 2.2)

   b3 = Beat("mechanism", 3.5, "Compare how your eye/tracks *acceleration*.", c3, "stack", true, pill3)
   c3 = DualRailEasing("Linear", "Cubic Ease")
   pill3 = CalloutPill("Linear feels mechanical. Ease feels alive.")

   b4 = Beat("rule", 3.5, "Start fast, land *softly*.", c4, "stack", false, null, cur4)
   c4 = StaggerBars(["0.2s", "0.5s", "0.8s"], 2)
   cur4 = CursorAction("clickBar", 2)

   b5 = Beat("consequence", 3.0, "Bad timing ~breaks trust~/before words register.", c5, "warning", false)
   c5 = JitterGrid(3)

   b6 = Beat("cta", 3.0, "Follow for simple *motion* lessons.", c6, "cta", false)
   c6 = BrandSignoff(true)
   ```

#### Why This Is Superior in Every Metric
* **Provider-Universal:** Works on *every* text/streaming LLM (Claude, Gemini, GPT-4o/4.1/5, NVIDIA NIM Llama/DeepSeek/Qwen, OpenRouter, local Ollama) because the output is plain streamed text governed by OpenUI Lang’s grammar—zero `tools[]` JSON Schema 400 errors!
* **Live Progressive Materialization:** Using `createStreamingParser(schema, "MotionVideo")`, Beat 1 appears on the stage while Beat 3 is still streaming, and unresolved forward references (`c3` referenced before `c3 = ...`) resolve automatically without crashing!
* **Surgical Scoped Edits (`editMode: true` + `mergeStatements`):** When the user selects Beat 3 and says *"Change the card to a stat counter showing 73% and make the hook punchier"*, the model emits **only**:
  ```text
  b1 = Beat("hook", 3.0, "73% of interfaces move/like *spreadsheets*.", null, "solo", false)
  b3 = Beat("mechanism", 3.5, "Watch how *73%* of eyes/lock onto eased motion.", c3, "stack", true, pill3)
  c3 = StatCounter(73, "%", "Faster visual comprehension")
  ```
  `@openuidev/lang-core`’s `mergeStatements(currentProgram, patch)` merges `b1`, `b3`, and `c3` while leaving `cfg`, `b2`, `b4`, `b5`, and `b6` 100% untouched!
* **Transactional Validation Before Commit:** Every parsed `ParseResult` (`result.meta.errors`) is validated against our runtime Zod `MotionDoc` validator + QA linter before committing a single undo snapshot to the store.

#### Layer B: Minimal Flat Read/Utility Tools (Optional Enhancement, Never Required)
For models with tool support, we expose at most **3 ultra-shallow zero-nesting tools** (`inspect_reference_frames`, `synthesize_voiceover_preview`, `search_icon_vault`)—and for models without native tool calling (e.g., certain reasoning endpoints on NVIDIA NIM), context is injected cleanly via prompt state so **no model ever fails**.

---

## 3. Universal Multi-Provider BYOK Gateway & Offline Engine

Users are never locked into a single vendor. Opening **Settings -> AI Providers** lets them configure any provider in 10 seconds.

### 3.1 Supported Providers & Preset Catalog

| Provider | Auth Input | Endpoint / Transport | Recommended Default Models | Vision (Ref Video) | Optional TTS / Image |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **Meta AI (`api.meta.ai`)** | API Key | `/api/ai/stream` -> `api.meta.ai/v1` | `muse-spark-1.3`, `muse-wonder-1.0` | Yes | Image (`muse-image-1.0`) |
| **Meta Llama API** | `LLM\|...` | `/api/ai/stream` -> `api.llama.com/compat/v1` | `Llama-4-Maverick-17B-128E-Instruct-FP8`, `Llama-4-Scout-17B-16E-Instruct-FP8`, `Llama-3.3-70B-Instruct` | Yes (Llama 4) | — |
| **Anthropic Claude** | `sk-ant-...` | `/api/ai/stream` -> `api.anthropic.com/v1/messages` | `claude-sonnet-4-5`, `claude-opus-4-5`, `claude-haiku-4-5` | Yes | — |
| **Google Gemini** | `AIza...` | `/api/ai/stream` -> `generativelanguage.googleapis.com` | `gemini-2.5-pro`, `gemini-2.5-flash` | Yes (Native Video/Frames) | TTS + Imagen |
| **OpenAI** | `sk-...` | `/api/ai/stream` -> `api.openai.com/v1/chat/completions` | `gpt-4.1`, `gpt-4o`, `o4-mini` | Yes | `gpt-4o-mini-tts` + `gpt-image-1` |
| **NVIDIA NIM** | `nvapi-...` | `/api/ai/stream` -> `integrate.api.nvidia.com/v1` | `meta/llama-3.3-70b-instruct`, `deepseek-ai/deepseek-r1`, `qwen/qwen2.5-72b-instruct` | Yes (Llama Vision / NVLM) | Riva / Flux |
| **OpenRouter** | `sk-or-...` | `/api/ai/stream` -> `openrouter.ai/api/v1` | Any model slug + live model picker | Model-dependent | — |
| **Groq / Mistral / xAI / Together** | API Key | OpenAI-compatible preset | `llama-3.3-70b-versatile`, `mistral-large-latest`, `grok-3` | Model-dependent | — |
| **Custom / Local (Ollama / LM Studio)** | Optional Key | Direct browser fetch (`localhost:11434/v1`) or proxy | Any custom model ID | Optional | — |
| **ElevenLabs (Optional Audio Key)** | `xi-...` | `/api/ai/tts` -> `api.elevenlabs.io` | `eleven_multilingual_v2`, `eleven_flash_v2_5` | — | Studio Voiceover |

### 3.2 Pure Unlimited BYOK, Stateless Streaming Proxy & Zero-Env Vercel Deploy (`vercel.json` + `api/ai/[...path].js`)
* **100% Pure User BYOK — Zero Server Keys, Zero Artificial Caps:** We supply **no server-side keys** and impose **zero usage limits, token budgets, or daily caps** in our code! Users plug in their own key and have unlimited usage until their own upstream key expires (`401/403`), exhausts upstream credits (`402`), or hits upstream provider rate-limits (`429`). Just like `Museware`’s `isKeyFault` classifier, our proxy distinguishes true upstream key/quota statuses (`401/402/403/429`) from payload/model errors (`400/404/5xx`) so a valid key is never falsely blamed.
* **Why a stateless proxy matters:** Calling Meta AI, NVIDIA NIM, Anthropic, or custom endpoints directly from browser `fetch()` triggers CORS errors in production browsers.
* **Zero Server Persistence:** User API keys live **strictly on the client** (`sessionStorage` by default so closing the tab forgets it, or user-toggled `localStorage` vault). On a request, the key travels in an ephemeral header over HTTPS to our stateless `/api/ai/stream` Vercel function, which normalizes provider SSE chunks (`<think>...</think>` reasoning stripping for DeepSeek R1 / o-series, token usage extraction, error codes) into a single unified OpenUI stream and never logs or stores keys on the server.
* **Live Key Verifier (`4s` Deadline Probe) & Model Discovery:** Clicking **"Test Connection"** runs a fast `4000ms`-bounded ping (`POST /api/ai/keytest`), verifies latency, and (where supported by `/v1/models`) populates available models automatically.
* **Zero-Config Vercel Deployment (`vercel.json` Ready Out of the Box):** Ships with a pre-configured `vercel.json` (`framework: "vite"`, `outputDirectory: "dist"`, `api/**/*.js` `maxDuration: 60`, `no-store` headers on `/api/ai/*`, immutable caching on `/assets/*`, and SPA rewrites so refreshing `/projects` or `/studio/:id` never 404s). Importing `miracles2motion/M2M-Studios` on Vercel deploys in 1 click with **zero environment variables needed**!

### 3.3 Keyless Offline Studio Engine (First-Run Magic)
Visitors with **no API key** never hit a paywall or dead screen:
* Ships with **6 fully realized, pre-verified showcase projects** (covering all 6 beat templates, different font archetypes, stage moods, and sound packs) + an interactive **Local Template Remix Engine** so users can generate, scrub, customize fonts/colors/sounds, and **export a real `.mp4` video within 30 seconds of landing**.

---

## 4. Typography & Font Architecture (Curated Voices, Custom Fonts, Zero Slop)

Locking users to `Inter` forever makes every creator’s channel look identical. Giving users an unfiltered list of 1,500 Google Fonts produces instant amateur slop (Lobster, Papyrus, ultra-thin hairline script, broken kerning).

### 4.1 Six Art-Directed Typography Archetypes (Curated Pairings)

Each archetype pairs a **Display Headline Face**, a **UI Card / Pill Face**, and a **Tabular Metric / Mono Face**, complete with tuned optical size, line-height, letter-spacing, and allowed emphasis mechanics:

| ID | Archetype Name | Headline Display | UI Card & Callout | Metric / Counter | Best For | Special Allowed Mechanics |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `precisionGrotesk` | **Precision Grotesk** *(Classic House)* | **Inter** (`800`, `-0.035em`, `lh: 1.12`) | **Inter** (`500`, `600`) | **JetBrains Mono** (`700`) | Product design, SaaS, clean concepts | Ultra-crisp UI authority |
| `geometricModern` | **Geometric Modern** *(Default for M2)* | **Plus Jakarta Sans** or **Sora** (`800`, `-0.03em`, `lh: 1.10`) | **DM Sans** (`500`, `700`) | **Space Mono** (`700`) | AI, Fintech, Startups, M2 Brand | Geometric circular counters & warm modernity |
| `editorialAuthority` | **Editorial Authority** *(Serif + Sans)* | **Instrument Serif** or **Fraunces** (`400`/`600`, `-0.02em`, `lh: 1.06`) | **DM Sans** (`500`, `600`) | **IBM Plex Mono** (`600`) | Myth-busters, essays, psychology, culture | **True Italic `*accent*` emphasis** (replaces faux-bolding!) |
| `swissKinetic` | **Swiss Kinetic** | **Space Grotesk** (`700`, `-0.04em`, `lh: 1.08`) | **Inter** (`500`, `600`) | **Space Grotesk** (`tabular-nums`) | Stat reveals, bold architecture, crypto/infra | Tight architectural tracking, high-impact numerals |
| `humanistCreator` | **Humanist Story** | **Bricolage Grotesque** (`800`, `-0.03em`, `lh: 1.12`) | **Plus Jakarta Sans** (`500`, `600`) | **JetBrains Mono** (`700`) | Creator lessons, marketing, career, habits | Expressive ink traps without losing legibility |
| `systemsMono` | **Systems / Dev** | **IBM Plex Sans** (`700`, `-0.025em`) | **IBM Plex Sans** (`500`) | **JetBrains Mono** (`600`) | Engineering, APIs, security, benchmarks | First-class code/terminal card harmony |

### 4.2 Custom Brand Font Upload (`.woff2`, `.ttf`, `.otf`)
* Inside **Brand Kit -> Typography**, users can upload their own **Custom Display Font** and **Custom Body Font**.
* Uploaded binaries are validated, stored in IndexedDB (`brandKit.customFonts`), registered dynamically in `document.fonts` via the `FontFace` constructor, and passed directly as `ArrayBuffer`s into the Canvas2D MP4 frame renderer—meaning **custom uploaded fonts render pixel-accurately in the exported `.mp4` offline**!

### 4.3 Kinetic Typography Entrance Modes (4 Controlled Styles)
Instead of just one word entrance, a project chooses **one headline choreography** (enforced consistently across the video):
1. `wordBlurRise` — Words rise `2.5cqw` while un-blurring (`1.4cqw -> 0`) at `0.14s` stagger.
2. `editorialMaskSlide` — Each semantic line slides cleanly upward out of an invisible baseline clip mask (`overflow: hidden`, `cubic-bezier(.16,1,.3,1)`). Gorgeous with `Instrument Serif` / `Fraunces`!
3. `scaleSnapLock` — Short 2–4 word punchy statements lock into place from `scale(0.92)` with snappy spring settle (ideal for `kineticType` & `statReveal` templates).
4. `focusPull` — Whole headline enters softly while the `*accent*` phrase sharpens and shifts color `0.25s` after context words establish the frame.

### 4.4 Deterministic Typography Guardrails (Anti-Slop Type Linter)
* **Optical Line Balancer:** Automatically prevents 1-word "widow/orphan" lines at the bottom of a 3-line headline unless the user explicitly inserts a `/` manual line break.
* **Smart Punctuation Normalizer:** Automatically converts straight quotes (`'`, `"`) and `--` into typographic curly quotes (`’`, `“ ”`) and em-dashes (`—`) both in AI output and live Inspector typing.
* **Tabular Numerals Everywhere (`tabular-nums`):** Animated counters (`0% -> 94%`) never wobble horizontally during playback or MP4 capture.
* **Color-Field vs. Dark-Stage Gradient Discipline (`style-rules.md` & `pitfalls.md`):**
  * **Solid ink strictly on colored/light fields** (gradient text vanishes and turns muddy on colored fields!).
  * **On dark/black (`#000` / `obsidianInk`) stages only:** allows *one* payoff phrase in the brand gradient, plus an optional high-craft **Vertical Letter Polish Gradient** (`solid white in top 50% of glyphs -> mid-grey at baseline`).
  * **Masked Card-Title Roll:** Dynamic titles inside cards roll cleanly (`old line up, new line in from below`) behind a soft top/bottom alpha mask so lines never collide; zero wiggly text bounces or scale-pop clichés.
* **Hard Anti-Slop Bans:** No rainbow/multi-stop gradient paragraphs, no neon text-shadows, no comic/handwriting/novelty display fonts, no mixing >2 font families on stage, no unreadable `<4.5:1` thin body weights, and no all-caps paragraphs.

### 4.5 True Volumetric Extruded & Beveled 3D Fonts (`Text3D` Meshes)
What happens when the camera orbits `25°` around flat 2D rasterized text? Flat text looks paper-thin (`0px` Z-thickness). To unlock genuine 3D kinetic typography and Pixar/Spline-style hero titles, our engine includes **real extruded 3D typography (`src/stage/three/text3d.ts`)**:

* **How It Works Offline & Deterministically:** Using **`opentype.js`** on our bundled `.ttf`/`.otf`/`.woff` font binaries (including user-uploaded custom brand fonts!), glyph vector contours (`M, L, Q, C, Z`) are converted into Three.js `ShapePath`s and extruded via **`ExtrudeGeometry`** with smooth multi-segment rounded bevels (`extrudeDepth: 10..32`, `bevelThickness: 2.5`, `bevelSize: 1.8`, `bevelSegments: 5`).
* **Per-Character Independent 3D Physics:** `"94%"` or `"FOCUS"` splits into individual 3D character meshes—each letter can bounce onto the studio floor with squash-and-stretch, rotate in 3D space, catch studio rim highlights on its beveled side walls, and cast real soft contact shadows onto neighboring letters!
* **Curated 3D Font Materials (Zero 1998 WordArt Slop):**
  * `softMatteClay` (warm Pixar/tactile vinyl finish with subtle sheen)
  * `anodizedMetal` (brushed dark titanium or silver studio hardware)
  * `frostedAcrylic` (translucent refractive glass letters)
  * `ceramicEnamel` (smooth glossy studio toy finish)
* **The Golden 3D Font Law (Enforced by Linter):** Never extrude an 8-word paragraph into thick 3D blocks (unreadable WordArt slop!). **`Text3D` is reserved strictly for 1–3 word Hero Impact Tokens or Giant Metrics (`"0%"`, `"23 MIN"`, `"DEEP WORK"`), paired with razor-sharp 2D HUD/Editorial supporting copy.**

---

## 5. Sound, Foley, Music & Voiceover Sync Engine (4-Track Audio -> MP4)

A silent vertical video feels half-finished on Reels/TikTok/Shorts, and forcing creators to manually align 18 tiny clicks and pops in CapCut kills momentum. Because our `MotionDoc` timeline knows the **exact millisecond** of every visual event, we build a **deterministic 4-track WebAudio engine** that previews live in the studio AND muxes directly into the exported `.mp4`!

```text
[Track 1: Procedural Event Foley] ──┐
[Track 2: BPM Ambient / Music Bed] ─┼─► Sidechain Ducking & -14 LUFS Master Limiter ─► WebCodecs AAC ─► .mp4
[Track 3: Voiceover / AI TTS]     ──┘
[Track 4: Beat-Grid Metronome (Studio Preview Only, never exported)]
```

### 5.1 Track 1 — Event-Synced Motion Foley Packs (Zero External Assets Needed + Sample Support)
Synthesized deterministically inside `OfflineAudioContext` (using shaped noise bursts, resonant biquad filters, modal wood/glass resonators, and pitch envelopes) so it works 100% offline with zero copyright claims:

| Sound Pack | Aesthetic Vibe | Transition Sound | Card Entrance | Cursor Click / Toggle | Stat Counter / Bars | Warning Beat |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`warmTactile`** *(Default)* | Felt, warm wood & paper | Soft brushed-air whoosh | Warm muted marimba/wood pop | Crisp mechanical micro-switch | Soft wooden felted ticks | Low warm analog pulse |
| **`cleanGlass`** | Apple / Linear UI minimal | Subtle filtered air sweep | Pure harmonic sine droplet | Tactile glass tap | Delicate high-Q crystal ticks | Muted amber sub-tone |
| **`editorialAnalog`** | Vox / film documentary | Subtle 16mm frame advance | Soft paper card settle | Vintage camera shutter tap | Subtle mechanical counter | Warm tape low-end hum |
| **`silent`** | Pure visual export | Off | Off | Off | Off | Off |

* **Anti-Spam Foley & Semantic Sound Laws (`mix.py` & `sound-and-music.md`):**
  * **Event-Bus Binding (`window.EVENTS`), Never Raw Timestamps:** Every visual beat, card flip, morph, and landing emits `{ name: 'card.open', t }` (quantized via `ceil(t * POST) / POST` on posterized 2D). Sound cues bind to event names (`event: "card.open"`), so re-timing a beat on the timeline re-times every sound cue automatically with **`0.0 ms` drift**!
  * **Waveform Envelope `align: 'peak' | 'start' | 'end'`:** Computes a `10ms` smoothed amplitude envelope `env(s)` on every cue so **`align: 'peak'`** (`argmax(env)`) lands the loudest transient of a whoosh/pop/hit dead-on the visual frame, **`align: 'start'`** (`onset > 8%`) places beds, and **`align: 'end'`** (`tail > 5%`) lands risers squarely *on* the reveal—verified by an automated **Sub-Frame Sync Check (`worst offset < 1 frame`, `-20 LUFS` SFX stem, `-1.0 dBFS` peak ceiling)**.
  * **Strict Motion-to-Sound Mapping:** **Whooshes (`-26` to `-33 dB`) ONLY for spatial/camera moves**—a cut or shape-morph gets a soft pop, tonal click, or sub hit, never a fake whoosh! Sequential flips use a **rising pitch ratchet (`pitch: 0.90 -> 1.30`)** so repeated samples never sound robotic. Zero cheesy dings, bells, hums, or typing clacks.

### 5.2 Track 2 — Beat-Grid, Background Music Bed & BPM Suno Prompt Generator
* **Built-In Procedural Ambient Beds (Royalty-Free):** 4 clean, non-cheesy generative stems (*Warm Sub Pulse*, *Minimal Pluck Grid*, *Editorial Drone*, *Lo-Fi Rhodes Chord*) plus layered filtered-air beds (`fade_in`, `fade_out`, and envelope lift into the final reveal) locked to the project’s BPM (`97`, `110`, `120`, or `128 BPM`).
* **BPM-Matched Suno / AI Music Prompt Generator:** When users want a rich external track, the Studio computes the exact pulse BPM of the visual edits and generates 2–3 copy-ready **Style + `[Intro / Build / Drop / Outro]`** prompts timed so the musical **Drop lands on the Resolution/Reveal beat**, then mixes uploaded music **`-8` to `-10 dB` under SFX/VO** so tactile UI foley still reads clearly.
* **Custom Audio Upload:** Drag-and-drop any `.mp3`, `.wav`, or `.m4a` soundtrack -> renders an interactive **waveform in the Studio Timeline**, trims to video length, applies a smooth `1.2s` S-curve fade-out on the CTA hold, and ducks `-8 dB` automatically whenever voiceover is speaking.

### 5.3 Track 3 — Voiceover & Script-to-Speech Sync (Mic, Upload, or BYOK TTS)
* **Golden Voiceover Pacing Law (`~2.2 words/second`):** Enforces breathing room (`10s ≈ 18–22 words`, leaving the final `2.0s` silent for the CTA end card) with per-line delivery notes and truthfulness guardrails (zero invented stats or unverified claims).
* **Three Narration Workflows (Sound Finalized After Picture Approval):**
  1. **In-Studio Beat Recorder:** Click the mic icon on a beat (or across the full script teleprompter) to record voice straight from the browser with live waveform capture.
  2. **Audio File Import:** Drop a voice recording and drag beat dividers on the waveform.
  3. **BYOK AI Voiceover:** If the user configured an **OpenAI**, **ElevenLabs**, or **Gemini** key (only invoked on explicit user click so paid credits are never spent unasked), generate clean voiceover per beat—and trigger **"Auto-Sync Timing to Voice"**, setting each beat’s duration to `max(readTimeFloor, audioDuration + 0.4s)`!

---

## 6. Stage Grounds, Tactile Materials, Featherweight 3D/Shader Worlds & Morphing Backgrounds

> **Research Synthesis (`Leonxlnx/taste-skill` + `MengTo/Skills`):** Studying `taste-skill`’s `backgrounds.css` / `effects` library and `MengTo/Skills`’s `3d-paper-material`, `interactive-topography`, `relight-painted-surfaces`, and 14 SVG illustration kits reveals **five laws that make backgrounds look `$20k-agency` instead of cheap wallpaper:**
> 1. **Text-Zone Auto-Clearance Mask:** Grids, dots, crosshairs, and contours NEVER draw at full strength right behind headline letters—an eased radial clearance mask attenuates background pattern detail inside the active reading zone so **7:1 text contrast holds on every single frame**.
> 2. **OKLCH Two-Tone Neighbor Harmony (`--g-hue` + Warm Sand/Sky Counter-Light):** Instead of monotone washes, pairing the brand accent hue (`chroma <= 0.12`) with a subtle second counter-light (`sand`, `sky`, or `sage` in the opposite corner, 5-stop eased radials so zero Mach-band rings show) creates studio depth.
> 3. **Procedural GPU Fiber & Relief Baking Over Tiled JPEGs:** Tiled 512px paper/cardboard PNGs look fake and show seams. Baking physical fiber, tooth, corrugated flutes, and deckle edges procedurally on GPU/SVG (`0 KB` network cost!) looks real even in macro `1.8x` camera zooms.
> 4. **`1-Draw-Call` Shader & `InstancedMesh` Budget:** Even the wildest moving 3D/shader backgrounds run in **1 fullscreen fragment quad or 1 GPU `InstancedMesh` (`<1.5ms/frame`)**, staying 100% deterministic via `uTime = t`.
> 5. **The "One Loud Thing" Harmony Gate (`taste-skill` Effect Rule):** Busy 3D foregrounds (`3dTactileClay`) automatically pair with calm tactile/studio grounds; clean foregrounds (`KineticType`, `StatCounter`, minimal cards) unlock rich living shader, 3D, or morphing illustration grounds!

Both **the User (via Visual Ground Picker)** and **the AI (automatically via OpenUI Lang `BackgroundSpec`)** can choose or compose across **5 Distinct Background Families (32+ Grounds)**:

### 6.1 Family A — Architectural Grids & Precision Technical Grounds (Zero-WebGL Vector)
* **`swissHairlineGrid`** — `1px` architectural column/row rules (`12%` ink) fading cleanly away from the center text zone.
* **`crosshairLedger`** — Precision `+` registration marks at grid intersections (inspired by `taste-skill` technical grounds).
* **`dotMatrixMargin`** — Fine geometric dot field breathing gently at stage margins.
* **`isometricBlueprint`** — `30°` isometric drafting lines that align seamlessly with `isometricLeft`/`Right` 2.5D cards!
* **`perspectiveHorizonGrid`** — Receding 3D floor grid (`horizon` lit rim) giving instant spatial depth under floating cards.
* **`gridPulseBeams`** — Subtle luminous data packets traveling along grid lines in sync with the `120 BPM` beat clock (`grid-pulse`).
* **`concentricArcs`** — Minimalist rising compass/orbital rings (`arcs`), ideal for Hook and CTA frames.

### 6.2 Family B — Tactile Physical Material Stocks (Procedural Fiber, Flute & Tooth Relief)
Inspired directly by `MengTo/Skills/3d-paper-material` (`washi`, `cotton rag`, `kraft`)—baked procedurally at load into normal/albedo buffers with raking key-light relief:
* **`corrugatedCardboard`** *(Kraft Studio Stock)* — Unbleached `#b29572` kraft board with domain-warped wood-pulp fibers, rounded bark flecks, subtle **sinusoidal corrugated flute ribs** catching directional light, and optional **die-cut / torn deckle cardboard cards** with 3-layer physical edge thickness casting warm brown shadows!
* **`cottonRagWatercolor`** — `#f2efe7` cold-press archival paper with 430-freq tooth relief and subtle laid/chain lines.
* **`japaneseWashiBacklit`** — `#f0e8d2` long kozo fibers with warm back-lit sun-patch translucency glowing softly through thinner fiber clouds.
* **`warmPaperClassic`** — Original `#f6f5f0` warm house stock + 3 slow-drifting brand-tinted atmospheric blobs + fine `fractalNoise` (`baseFrequency=1.2`, 2 octaves — *"fine like film, never like sand"*).
* **`risographPrint`** — Warm cream stock with ordered halftone grain & subtle 2-color ink registration offset.
* **`wovenBookcloth`** — Fine warp-and-weft linen thread sheen (`roughness: 0.88`).
* **`obsidianAnodized` & `brushedTitanium`** — Deep `#090b10` matte dark stage (unlocking **`logo-white`**) with subtle x.ai-style cool/brand corner light pool + static Bayer dither so dark H.264 MP4s never band!

### 6.3 Family C — Slick Single-Pass GLSL Shader Grounds (`1 Draw Call`, `<0.8ms/frame`)
Adapted from modern creative-coding & `taste-skill/assets/effects` patterns—driven purely by deterministic `uTime`, `uBrandHue`, and `uBeatImpulse`:
* **`silkFolds`** — Flowing 3D-shaded satin/silk drapery folds undulating slowly in studio key light.
* **`auroraCurtains` / `liquidMesh`** — 5-stop OKLCH painterly color-field mesh with fine film grain.
* **`topographicSeismic`** *(from `interactive-topography`!)* — Razor-sharp `fwidth()` antialiased elevation contour lines (`0.6px` minor + `1.0px` index contours) where **every card landing or cursor click triggers a physical seismic wavefront ripple** across the contour lines!
* **`flutedGlassRefraction`** — Architectural vertical reeded/ribbed glass refracting slow color shapes behind it (`fluted-glass`).
* **`volumetricGodRays` & `waterCaustics`** — Soft diagonal light shafts (`god-rays`) or calm refractive caustics shifting with camera parallax.
* **`bayerOrderedDither` / `halftoneScreen` / `lineEngraving` / `asciiShade`** — Crisp 2026 technical-editorial shader treatments for AI, code, security, and hardware topics.

### 6.4 Family D — Featherweight Three.js 3D Background Worlds (`1–2 Draw Calls`, `<1.5ms/frame`)
How do we run jaw-dropping moving 3D websites/worlds in the background **without** lag or heavy assets? By forbidding multi-material mesh soup and building every 3D background on **`THREE.InstancedMesh` or GPU Vertex Displacement**:
* **`dotTerrainWave`** — `12,000` instanced micro-dots forming a receding 3D perspective landscape undulating smoothly (`1` draw call!).
* **`dottedGlobe3D` / `orbitalConstellation`** — Minimalist rotating geodesic point-globe or spatial node network in deep Z-space (`z = -180mu`), softened naturally by camera Depth-of-Field.
* **`architecturalSunlitBlinds`** *(inspired by `light-a-threejs-workspace`)* — Clean studio wall grazed by warm late-afternoon sunlight & gently swaying venetian-blind/window-frame gobo shadows!
* **`painterlyRidgelines`** — 4 parallax-layered atmospheric mountain/horizon ridgelines receding into soft mist.
* **`kineticMonoliths3D`** — Instanced matte-clay or brushed-metal architectural blocks subtly rising/rotating in deep background space in rhythm with the BPM clock.

### 6.5 Family E — Morphing Story Illustrations, Picture Grounds & AI-Generated Backgrounds
Yes—**both user pictures AND AI-generated / morphing illustrations are first-class!**

1. **Morphing Story-Arc Vector Illustrations (`MorphingIllustrationBg` in OpenUI Lang):**
   * Drawing on structured SVG illustration kits (`flat`, `grainy-gouache`, `isometric-mono`, `halftone-line`, `framed-panel`), the AI can author a **multi-state background scene** whose shapes, horizon geometry, lighting vector (`relight-painted-surfaces`), and palette **morph continuously from Beat 1 -> Consequence -> CTA**!
   * *Example:* Beat 1 opens over a calm, balanced geometric skyline -> on Beat 5 (*Consequence*), the background illustration’s sky shifts to warm amber dusk while shapes tilt into chaotic tension -> on Beat 6 (*Resolution/CTA*), shapes snap into crisp harmonic alignment!
2. **Picture / Photo Backgrounds + BYOK AI Background Generator (`generate_background`):**
   * **3 Image Sources:** Upload any custom photo/texture, pick from curated open-license editorial photography presets, OR ask the AI (*"Generate a minimalist warm concrete architectural study background"*)—routed through any image-capable BYOK provider (**OpenAI `gpt-image-1`**, **Gemini Imagen / Flash-Image**, **NVIDIA NIM Flux / SDXL**, **Together / OpenRouter**).
   * **Automatic Readability & Cinema Treatment Pipeline (Zero Busy-Photo Slop!):** Raw unedited photos behind text destroy readability. Every picture background automatically passes through a selectable **Optical Stage Filter**:
     * `cinemaScrim` — Smooth OKLCH gradient scrim + vignette engineered to guarantee `>= 7:1` headline contrast in the text zone.
     * `rackFocusBokeh` — Creamy `85mm f/1.4` optical blur while text/cards are active, racking sharp during beat transitions!
     * `duotoneInkGrade` — Maps image luminance cleanly into your Brand Kit’s Ink + Accent palette (`duotone-grade`).
     * `depthParallax25D` — Subtle Ken-Burns camera drift + 3D tilt parallax so still pictures feel alive inside the video!

### 6.6 Physical Key-Light & Non-Negotiable Anti-Slop Gate
* **Virtual Key-Light Vector (`azimuth: -35°, elevation: 60°`):** Drives consistent 2-layer shadows (`contact` + `ambient`) and `1px` specular card bevel rims across *every* background family.
* **Zoom-Safe Hairline Law (`>= 3.5px` at 1080p, Integer Offsets — from `pitfalls.md`):** 1–2px grid lines shimmer and vanish when resampled during camera push-ins! All drifting/architectural grid grounds render at `~3.5px` width (scaled by `SCALE`), low opacity (`10–14%`), and `Math.round()` offsets so they never alias or flicker.
* **`lintAntiSlop(doc)` + `lintBackgroundHarmony(doc)`:** Enforces `>= 7:1` text-zone contrast on every ground, bans cheap 2-stop rainbow/neon linear gradients, bans tiling low-res textures, adds a thin contrasting edge rim if a white object enters a white ground, and enforces the **One-Loud-Thing Rule** (never stacking a chaotic shader ground behind an already-dense 3D diorama).

---

## 7. 2.5D/3D Virtual Cinematography, Camera Components & AI Cinematographer

In older web-animation workflows, the camera is a dead, bolted-down `0°, 0°` rectangle. Modern motion design (Screen Studio, Linear, Stripe, Apple, Jitter, Remotion) treats **the Camera and Depth Planes as first-class animated components**!

### 7.1 Multi-Plane 3D Stage Space (`Z`-Depth Parallax)
Every beat lives inside a real **3D frustum (`fov: 38°–55°`, `perspective: 1200mu`)** with four canonical depth planes:
* **`z = -140mu` (Atmosphere Plane):** Drifting blobs / architectural grid (moves slowest during camera pans, softly blurs when `dof` is active).
* **`z = -25mu` (Typography Plane):** Scene headline & context badges.
* **`z =   0mu` (Hero Surface Plane):** The primary UI Metaphor Card / Bento Grid / Device Window.
* **`z = +55mu` (Foreground Action Plane):** Floating Callout Pill, animated Cursor, click-ripple rings, or detached floating UI badges (hovering physically *above* the card with cast shadow onto `z = 0`!).

Whenever the camera pans `(panX, panY)` or orbits `(pitchX, yawY)`, these four planes shift with **true optical parallax** automatically.

### 7.2 Camera as First-Class OpenUI Components (`CameraRig`, `CameraShot`, `FocusTarget`)
Instead of a single static global preset, **both the AI and the user (via Timeline Camera Track)** compose camera angles and moves as explicit OpenUI Lang statements!

```text
// Example inside OpenUI Lang for Beat 3 (Mechanism Hero Moment) & Beat 4 (Rule):
cam3 = CameraRig([
  CameraShot(0.0, 1.1, "isometricShowcase", 1.18, "card",      "springCinema"),
  CameraShot(1.1, 2.6, "macroFollow",       1.72, "activeDot", "smoothTrack"),
  CameraShot(2.6, 3.5, "editorialSettle",   1.04, "stack",     "softLand")
], dof=0.35, shutterBlur=true)

cam4 = CameraRig([
  CameraShot(0.0, 1.4, "frontClean",        1.00, "stack",     "gentle"),
  CameraShot(1.4, 2.7, "cursorAutoZoom",    1.65, "cursor",    "screenStudioSpring"),
  CameraShot(2.7, 3.5, "frontClean",        1.00, "stack",     "softLand")
], dof=0.25, shutterBlur=true)
```

### 7.3 Curated Camera Angle Presets + Full 6-DoF Keyframe Overrides
Users and AI can pick named art-directed camera angles (guaranteeing tasteful framing) OR dial exact **6-Degrees-of-Freedom (`panX`, `panY`, `dollyZ / zoom`, `pitchX`, `yawY`, `rollZ`)** in the Inspector:

| Angle Preset | 3D Transform (`pitchX`, `yawY`, `rollZ`, `zoom`) | Visual Feel & Best Use Case |
| :--- | :--- | :--- |
| **`frontClean`** | `(0°, 0°, 0°, 1.00x)` | Crisp front-on legibility for Hooks, Kinetic Type, and fast reading beats. |
| **`gentleDrift`** | `(0°->1.5°, 0°->-2°, 0°, 1.00x->1.03x)` | Subtle handheld/cinema breath so no beat ever feels like a frozen JPEG. |
| **`isometricLeft`** | `(+16°, -22°, +3.5°, 1.16x)` | Signature Apple/Linear 2.5D angled UI showcase with physical card depth & rim light. |
| **`isometricRight`** | `(+16°, +22°, -3.5°, 1.16x)` | Counter-angle showcase (great for Before/After or contrasting Myth vs. Truth). |
| **`heroTiltReveal`** | `(+24° -> 0°, 0°, 0°, 0.92x -> 1.04x)` | Card rises from an architectural low tilt and locks flat into camera as it settles. |
| **`dutchEditorial`** | `(+4°, -6°, -2.8°, 1.08x)` | Restrained Vox/documentary tension angle (powerful on Consequence / Myth beats). |
| **`macroCursorZoom`** | Auto-aims `(panX, panY)` at cursor `(x,y)` at `1.55x–1.85x` | **Screen Studio signature look:** zooms smoothly into the exact button/bar being clicked, with shallow Depth-of-Field softening outer edges! |
| **`topDownTabletop`** | `(+28°, 0°, 0°, 1.12x)` | Architectural drafting-table perspective for Process Flows, Timelines, and Bento Grids. |
| **`orbitSweep`** | `(+12°, -18° -> +18°, 0°, 1.14x)` | Smooth horizontal arc orbit across a Hero Stat Counter or 3D Icon Showcase. |

### 7.4 Which AI Models Can Control Camera Angles & Cinematography? (And How We Make Every Model Succeed)
A key architectural question: *Can every BYOK provider handle 3D camera choreography without making viewers dizzy or clipping text off-screen?*

1. **Universal Access via Semantic OpenUI Primitives:**
   * Because `CameraShot` uses **semantic targets** (`focus="card" | "headline" | "cursor" | "pill" | "tile[2]"`) instead of forcing the LLM to guess raw pixel coordinates like `x: 412, y: 788`, **every supported provider** (Claude, Gemini, OpenAI, NVIDIA NIM Llama/Qwen/DeepSeek, Groq, Mistral) can author sophisticated camera moves reliably! Our deterministic layout engine resolves `"cursor"` or `"tile[2]"` to exact `[x, y, z]` coordinates at render time!
2. **Tiered AI Cinematographer Capability Matrix:**
   * **Tier A — Spatial Architect + Vision Models (`claude-sonnet-4-5` / `opus-4-5`, `gemini-2.5-pro`, `gpt-4.1` / `o4-mini`, `deepseek-r1` on NVIDIA NIM):** Unlock **Multi-Shot Continuity & World-Camera Planning**—matching exit velocity/angle of Beat `N` to entry velocity/angle of Beat `N+1`, and (for Vision models like Gemini 2.5 Pro / Claude 4.5 / GPT-4o) **reverse-engineering camera zooms, tilts, and whip-pans directly from a reference `.mp4` video**!
   * **Tier B — Fast Builder / Smaller Open Models (`gemini-2.5-flash`, `llama-3.3-70b`, `haiku-4-5`, local Ollama):** Guided by preset `CameraArc` templates (*"Restrained Editorial"*, *"Screen-Studio Product Tour"*, *"Dynamic Kinetic"*, *"Locked Minimal"*) so smaller models pick proven cinematic arcs rather than improvising chaotic angles.
3. **Deterministic Cinematography Guardrails (`lintCameraRig` + `tracks.ts`):**
   * **Readability Angle Clamp:** Automatically clamps `|pitchX| <= 28°`, `|yawY| <= 28°`, `|rollZ| <= 5°` whenever readable text is active, and eases back toward `0°` if headline word count exceeds 6 words.
   * **Safe-Zone Frustum Solver:** Ensures that even at `1.75x` zoom or `22°` isometric yaw, the target focal element never crosses outside the visible viewport aperture!
   * **Fritsch–Carlson Monotone Cubic Hermite Splines (`mono()` ported from `tracks.py`) + Log-Space Optical Zoom:** Standard Catmull-Rom splines overshoot between keys, causing subtle backward camera wobbles and handover kinks! We drive every multi-key move with **one continuous Fritsch–Carlson monotone spline (`mono()`)** that mathematically **never overshoots or reverses**, paired with **Log-Space Distance Pulls** (`D = Math.exp(lerp(Math.log(d0), Math.log(d1), outExpo(k)))`) for fast-then-long-slow cinema pull-backs, and **Quaternion Shortest-Path Continuity** (`qPrev.dot(q) < 0 -> negate`) so 3D rotations never spin the long way round!
   * **Non-Reversing Camera Law & Locked End-Card Rule (`style-rules.md`):** Camera direction never reverses (`≤ 90°` turns; never zoom-in then zoom-out on the same subject). On the final **CTA / End Card**, camera drift locks to `0` and the brand logo centers strictly by its **visible ink bounding box** (never raw PNG file bounds!).

---

## 8. Complex Animation Physics, Shared-Element Morphing & 12 Spatial Transitions

To go far beyond basic CSS fades and slides, our motion core (`src/stage/physics.ts` & `src/stage/transitions.ts`) implements **modern procedural motion-graphics primitives** while staying **100% deterministic at any scrubbed timestamp `t`**:

### 8.1 Closed-Form Analytical Spring Physics + Custom Bezier Curves
* Standard game-loop springs break scrubbing because frame `300` depends on frame `299`. Instead, we solve the **exact closed-form damped harmonic oscillator equation** $x(t) = 1 - e^{-\zeta \omega_0 t}(\cos(\omega_d t) + \frac{\zeta \omega_0}{\omega_d}\sin(\omega_d t))$ (covering underdamped, critically damped, and overdamped regimes)!
* **Presets:** `springSnappy` (`stiffness: 380, damping: 28`), `springBouncy` (`stiffness: 320, damping: 18` — tactile card/pill pop), `springCinema` (`stiffness: 140, damping: 24` — heavy camera rig), `springMicro` (`stiffness: 520, damping: 34` — cursor/toggle click), plus interactive **Spring & Bezier Curve Editor** in the Inspector!

### 8.2 Shared-Element Morphing ("Magic Move" / `MorphLink` Across Beats!)
One of the biggest secrets of high-retention 2026 motion videos is **object permanence across cuts**:
* Any element in Beat `N` and Beat `N+1` tagged with the same `morphId` (e.g., `morphId="hero-surface"` or `morphId="key-word"`) **does not fade out and fade in**!
* Instead, the engine interpolates its bounding box `(x, y, w, h)`, `cornerRadius`, background color, 3D tilt, and typography scale seamlessly from Beat `N`’s layout into Beat `N+1`’s layout!
  * *Example 1 (Pill -> Full Card Expansion):* Beat 2’s accented callout pill physically expands and unfolds into Beat 3’s full UI Mechanism Card!
  * *Example 2 (Kinetic Word Carryover):* In Beat 1 (*"Motion isn’t decoration. It’s **physics**."*), the word **`physics`** stays alive on stage while other words dissolve, gliding upward to become the first word of Beat 2 (*"**Physics** gives digital interfaces weight."*)!

### 8.3 Twelve Studio-Grade Transition Architectures (Beyond Basic Crossfades)
While `SKILL.md` wisely bans cheesy 90s PowerPoint spins, flips, cube rotations, and RGB glitch slop, modern motion studios rely on **spatial, optical, and match-cut transitions**:

1. **`blurCrossfade`** — Signature optical defocus (`0 -> 3mu` Gaussian blur + opacity overlap).
2. **`magicMoveMorph`** — Shared-element geometry & word carryover morphing (Keynote/Jitter flagship feel).
3. **`zPortalFlyThrough`** — Camera dollies *forward along Z* (`1.0x -> 3.2x`) directly through an inner card frame or badge of Beat `N`, emerging seamlessly inside Beat `N+1` (`0.42x -> 1.0x`)!
4. **`whipPanDirectional`** — Fast cinema camera pan (Left/Right or Up/Down) across adjacent world space with authentic **`180°` directional shutter motion blur** peaking at the cut midpoint!
5. **`irisOriginReveal` / `floodShapeMorph` (*"Every Shot Transforms Into the Next"* — `template-2d.html` & `style-rules.md`)** — Instead of lazy cross-dissolves, the outgoing shot’s hero shape (`circle`, `roundedRect`, card, or badge) executes a **1-pose `8%` squash anticipation**, expands to swallow the frame, **floods with Shot `k+1`’s background color first (`0% -> 12%`)**, and then eases Shot `k+1` in (`scale: 0.93 -> 1.0` over `12% -> 100%`)! Curves never invert through straight (`bend to target curvature first`), and multi-part ring assemblies travel at one shared angular velocity.
6. **`hingedDepthSwing` & `edgeOnOrbitSwap` (`engine-3d.md`)** — Architectural 2.5D plane handoff OR a continuous camera orbit around a 3D card that **invisibly swaps the hero object on the exact frame the card is edge-on (`dot(camDir, cardNormal) === 0`)**, plus **Backwards Grid Pull-Through** (camera locks on 1 card while an infinite `mod3` 3×3 grid flies in around it and slots it into place!).
7. **`verticalEditorialPush`** — High-tension `cubic-bezier(.76, 0, .24, 1)` vertical film-strip push with parallax differential between headline and card.
8. **`softScaleThrough`** — Subtle layered depth scale (`1.0 -> 1.08` out, `0.94 -> 1.0` in).
9. **`splitColumnShutter`** — Clean 3-column Swiss architectural staggered mask wipe (`0.06s` column offset).
10. **`baselineMaskWipe`** — Crisp full-bleed wipe synchronized with a dividing hairline rule.
11. **`focusRackDissolve`** — Camera racks virtual focus (`dofBlur` peaks across foreground and background simultaneously, then pulls sharp onto the next scene).
12. **`worldCameraContinuous`** — **Zero cuts!** All 6 beats live on one **Infinite 2D/3D World Canvas**, and transitions are pure continuous virtual camera flights from station to station!

### 8.4 Complex Internal Micro-Animations & Choreography Capabilities
* **Velocity-Proportional Directional Motion Blur (`180°` Shutter):** Fast slides, whip pans, rolling digits, and flying cards compute instantaneous velocity `(vx, vy) = (pos(t) - pos(t - 1/fps))` and apply true directional motion blur along the movement angle—making `30fps` MP4 exports look buttery smooth!
* **Spline-Path Cursor with Tilt & Auto-Zoom:** Cursors travel on curved Bézier arcs (never stiff straight lines), bank subtly (`±8°`) with horizontal velocity, compress on click (`scale: 0.84` spring), emit expanding dual concentric rings, and trigger real UI state changes inside the card.
* **Slot-Machine Odometer Reels (`OdometerCounter`):** Instead of plain text swapping numbers, multi-digit metrics (`$14,820` or `98.4%`) roll each digit column independently on vertical momentum reels with staggered settle!
* **SVG Trim-Path & Shape Morphing:** Smooth stroke drawing (`stroke-dashoffset`), animated routing arrows between process nodes, and normalized control-point shape morphing (`Circle <-> Squircle <-> Shield <-> Checkmark`).
* **Variable-Font Optical Axis Animation:** Smoothly animates font `wght` (`500 -> 800`) and tracking (`0em -> -0.035em`) on the `*accent*` word as it lands, plus animated marker/pill highlight sweeps drawn behind key phrases.
* **Multi-Step Internal Beat Sequencer (`SubSteps`):** A single 4.0s Hero Beat can choreograph a 4-step mini-story (`t=0.7s` isometric card lands -> `t=1.2s` camera zooms to toggle -> `t=1.7s` cursor clicks toggle ON -> `t=2.0s` bars spring up + counter rolls -> `t=2.8s` camera settles back + Callout Pill pops).
* **Hand-Crafted Posterized 2D Indie Feel (`posterizeFps: 8 | 12` — from `template-2d.html` & `pitfalls.md`):**
  * Optional tactile 2D animation mode (`tp = Math.floor(t * POST + 1e-6) / POST`) that **automatically locks export frame rate to `24 fps`** (`24/12 = 2` or `24/8 = 3` exact frames per pose—avoiding the `25/8` uneven-hold bug!), adds deterministic seeded **`1–2px` per-pose Line Boil**, `SCALE`-multiplied **Hard Sticker Shadows** (`16*SCALE, 18*SCALE, blur=0`), celebratory **radial Ink Pop Bursts**, **`source-atop` Wordmark Light Sweeps**, and a **Typing URL Search-Box CTA** with blinking caret!

---

## 9. 3-Tier Icon, Metaphor Card, Bento & Media Architecture

Addressing icons and rich visual components: **stock outline packs (Lucide/Feather) look cheap on motion cards, while unrestricted LLM raw `<svg>` generation produces crooked slop.** (Lucide is used *strictly* for small `16px` Studio Shell chrome buttons, never inside the video stage!)

### Tier 1: Built-In Duotone Motion-Glyph Vault (~120 Curated Stage Icons)
* Flat, filled, rounded geometry (`rx >= 2`), strictly bound to **two semantic color slots** (`primary = brand.accent`, `secondary = brand.accentSoft` or `warning` equivalents).
* Organized across 10 domains: *Motion & Design, Finance & Pricing, AI & Compute, Security & Privacy, Growth & Marketing, Productivity & Time, Code & Infra, Commerce, Communication, Health & Habits*.
* **Tagged Animatable Sub-Parts:** Padlock shackle snaps, clock hands sweep, toggle thumb slides, checkmark draws via trim-path, shield pulses, key turns, radar sweeps, sliders drag.

### Tier 2: 24 Choreographed UI Metaphor Cards & Spatial Scenes (OpenUI Stage Components)
1. `TimelineKeyframes` (diamond pops + sweeping playhead)
2. `DualRailEasing` (2 dots comparing motion curves/speeds)
3. `StaggerBars` (ordered horizontal bars + optional cursor click)
4. `JitterGrid` (3×3 unstable tiles inside amber warning border)
5. `OdometerStat` (rolling vertical digit reels + unit + trend badge)
6. `BeforeAfterWipe` (split card with animated vertical mask wipe + drag handle)
7. `ProcessFlow` (3–4 connected step nodes with animated routing strokes)
8. `LockSecurity` (animated padlock + concentric ripple ring)
9. `WalletKey` (ownership card + sliding key)
10. `ChatSequence` (2–3 clean message bubbles + typing indicator -> message pop)
11. `FocusSpotlight` (grid where noise dims to `22%` + blurs while 1 hero tile elevates in `Z`)
12. `CoinStack` (runway/cost stack growing or draining)
13. `ToggleChoice` (bad habit switches OFF, good rule switches ON with cursor)
14. `BarGrowth` (vertical columns springing upward left-to-right + delta callout)
15. `SparklineTrend` (smooth bezier area curve drawing left-to-right with live value tooltip following the tip!)
16. `DonutMetric` (clean ring arc sweeping to target percentage)
17. `CodeDiffWindow` (macOS/minimalist window frame typing or highlighting `- old` / `+ new` lines with camera macro zoom!)
18. `TerminalRunCard` (clean CLI prompt typing a command -> instant green checkmark output)
19. `ComparisonPair` (2.5D angled side-by-side *Myth* vs *Reality* cards)
20. `BentoRevealGrid` (**2026 Signature Scene:** 3–4 modular Bento tiles where the camera starts zoomed in `2.2x` on Tile 1, whip-pans to Tile 2, and pulls back to reveal the complete Bento board!)
21. `LayeredStackFan` (3 stacked UI cards fanning out in 3D `Z`-depth like Apple Wallet / Linear issues)
22. `FunnelConversion` (3-stage horizontal/vertical narrowing bars showing drop-off)
23. `IconShowcase` (Tier-1 or Tier-3 duotone icon at `22mu` hero scale with 2.5D tilt + subtle orbit ring)
24. `DeviceFrameCard` (user-uploaded real product screenshot or short clip inside a minimalist phone/browser bezel with Screen-Studio cursor zoom!)

### Tier 3: Constrained AI Geometric Icon Composer + Custom SVG Normalizer
* **When a topic needs a niche icon outside the 120-glyph Vault:** The AI defines `CustomGlyph(id, [Primitive(...)])` using **OpenUI Lang geometric primitives** (`RoundedRect`, `Circle`, `Pill`, `Arc`, `Ring`, `RoundedPolygon` on a `24×24` grid, max 7 shapes, locked to `primary` / `secondary` token colors, `cornerRadius >= 1.5`). Mathematically crisp, zero freehand bezier slop.
* **User Upload + Smart Edge-Flood Cutout, Layer Splitter & WebGL2 Puppet-Pin Rig (`key.py`, `split.py`, `grid.py`, `puppet.js` ported to Client TS):**
  * **Edge-Seeded Flood-Fill Matte Cutout:** Removes single-color backgrounds from brand logos (all 3 **M2** logos) and brand illustrations with **`keepPockets`** (preserves enclosed background-colored details!) and **`noBottom`** (prevents bottom-cropped trousers/figures from leaking!), `0.8px` feathering, speck removal (`>300px`), and **Loud-Red (`#FF3C3C`) `100px` Coordinate Grid Preview** so Vision AI can read exact `[x, y]` coordinates!
  * **WebGL2 Puppet-Pin Character Warper (`src/stage/puppet2d.ts`):** Builds a `64`-column `4×4` alpha-culled triangle mesh over any cutout character with inverse-distance rigid pin blending (`dx, dy, rot, s, ox, oy`), **planted foot anchor pins**, and phase-shifted secondary motion (head `1 frame` late, hair `2 frames` late, chest breathing)—while overlapping non-human props (folders, coins, arrows) are redrawn as clean `#111`-outlined vector layers so cut edges never break!

### Tier 4: Volumetric 3D "Pixar-Clay / Tactile Studio" Diorama & SDF Hardware Engine (`src/stage/three/`)
What if a user asks for **"3D Pixar-style motion graphics"** or **studio hardware product shots** rather than flat/2.5D UI cards? While no browser engine renders feature-film human hair simulations, what makes modern **"Pixar / Blender / Spline / Apple Hardware"** explainers feel magical is **tactile PBR shading, single-source studio key lighting, smooth SDF/chamfered geometry, and Disney’s 12 Principles of Animation**.

We build a **Deterministic Three.js Volumetric Stage Tier (`renderMode: "3dTactileClay" | "hybridCinema"`)**:
1. **Why It Never Looks Like Cheap 1999 WebGL:**
   * **Cinematic Single-Key-Light Mode (`kit.py`) OR Softbox Cyclorama (`PMREMGenerator`):** Supports both high-drama **Single Large Rectangular Area Key-Light (`70–90mm` long macro lens on near-black `#050507` world)** for Apple/Blender-style hardware shots AND warm/cool 3-point softbox HDRI for playful Pixar-clay scenes!
   * **In-Browser Procedural SDF Surface-Nets 3D Modeler (`src/stage/three/sdfMesh.ts`, ported from `mesh_from_sdf.py`):** Even **without** Blender or a `.glb` file, a ~70-line `WebWorker` port of `smin` (smooth union), `smax` (smooth boolean pocket cut), `ellipsoid`, `pill`, `rounded_pocket`, `chaikin` profile rounding, `revolve` (lathed caps/bells/bottles), and **Surface Nets dual-grid quad extraction** lets the AI sculpt smooth, watertight, curved 3D hardware & product bodies (with curved recessed vents sunk by `a²/R` so details never stand proud!) right in the browser!
   * **Apple iPod `flatSilhouette` + 1-Frame Negative Shutter Flash Mode (`kit.py` & `blender.md`):** Toggleable unlit pure-white silhouette mode where only named functional accents (`grille`, `vent`, `screen`) stay pure black—with an optional **shaded -> 1-frame inverted negative flash + `Synth Shutter` -> flat silhouette** mid-motion transition!
   * **Tactile PBR Shaders (`MeshPhysicalMaterial`):** `pixarSoftClay` (subsurface-like wrap sheen + `0.46` roughness), `glossyVinylToy` (`0.85` clearcoat), `frostedGlassDome` (real transmission/refraction), `brushedMetal`, and `mattePaperCraft`.
   * **Zero Sharp CGI Edges:** Every 3D primitive (`RoundedBox`, `SuperellipseOrb`, `Capsule`, `Torus`, `BeveledCoin`, `ExtrudedGlyph3D`, `Text3D`) enforces filleted/chamfered edges + soft ground-plane **Contact Shadows** + curved infinite **Studio Cyclorama Cove**.
2. **Disney’s Animation Principles Built Into the Physics Math:**
   * **Volume-Preserving Squash & Stretch:** On bounce impact, `scaleY = s(t)` while `scaleX = scaleZ = 1 / Math.sqrt(s(t))` so total object volume (`sx * sy * sz === 1`) is physically conserved!
   * **Anticipation Dip:** Objects wind back `-8%` for `0.12s` before launching upward or sideways.
   * **Secondary Follow-Through & Overlap:** Attached sub-parts (orbiter rings, clock hands, lid tops, expressive mascot eyes/antennae) lag `0.08s` behind parent velocity with spring settle.
3. **16 Parametric 3D Diorama Assemblies + Expressive Mascot Primitives + `.glb` Import:**
   * Built-in OpenUI 3D assemblies: `ClayDominoChain` (literal 3D rounded dominoes toppling in chain reaction!), `FocusCoreDome`, `BouncingMarblesScatter`, `Tower3DBars`, `Vault3DSafe`, `BalanceScale3D`, `MagnetAttract3D`, `RocketStage3D`, `ClockworkGears3D`, `CoinStack3D`, `FunnelDrop3D`, `ToggleSwitch3D`, `FloatingIslandPedestal`, `Text3DMonument`, and **`ExpressiveClayOrb`** (a charming Pixar-lamp-inspired tactile geometric mascot with procedural blink, curious head-tilt, anticipation hop, and expressive squash-bounce!)—plus drag-and-drop **`.glb` 3D model support**!

---

## 10. The Shared `MotionDoc` Schema, "Alien Director Mind" & OpenUI Sync

### 10.1 Thinking Across the Entire Spectrum: Inside the "Alien Creative Director Mind"
What actually goes through the AI’s mind when you give it a simple 1-sentence prompt like:
> *"I want a 3D Pixar motion graphics video on why multitasking destroys deep work, with a 30-second limit."*

Instead of blindly dumping 6 slow 5-second bullet slides, our **Agent Director Prompt & OpenUI Planner** executes a **5-Pass Creative Director Reasoning Pipeline**:

1. **Pass 1 — Complexity Tier & Runtime Routing (`6s` to `60s` Flexible Budget):**
   * Detects **"30-second limit"** -> overrides the `20s` default to a **`30.0s` ceiling** (target `28.0s–29.5s`).
   * **Crucial Pacing Law:** Longer videos NEVER stretch individual scenes to a boring 5–6 seconds! Instead, `30s` scales the narrative structure from 6 beats to **8–9 beats** (`~3.2s` average per beat, locked to the `120 BPM` grid) with mid-beat camera cuts.
   * Selects **Render Mode** along our 4-Tier Spectrum:
     * **Level 1 (`2dMinimal`):** Crisp flat paper/grid, duotone icons, zero 3D tilt (original `SKILL.md` purity).
     * **Level 2 (`2.5dSpatial`):** Isometric UI cards, Z-parallax, Screen-Studio cursor zoom (Apple/Linear product style).
     * **Level 3 (`3dTactileClay`):** Full Three.js Pixar-clay cyclorama, `Text3D` hero tokens, squash-and-stretch dioramas, `playfulClay` foley! *(Selected for this prompt!)*
     * **Level 4 (`hybridCinema`):** Volumetric 3D centerpiece floating behind crisp 2D editorial HUD typography.
2. **Pass 2 — Object Permanence & Physical Cause-and-Effect Metaphor:**
   * An elite motion director doesn’t illustrate 9 unrelated clip-art nouns—it casts **one continuous physical hero object** that transforms across the 30 seconds:
     * *Beats 1–2 (0–6.5s, Hook & Setup):* A warm glowing **Focus Core Orb** levitating calmly on a soft-clay pedestal + extruded `Text3D("1 THING")`.
     * *Beats 3–4 (6.5–13.5s, Interruption):* Camera whip-pans as bouncy clay **Notification Cubes** pelt the orb—triggering squash-and-stretch collisions!
     * *Beats 5–6 (13.5–20.5s, Consequence — "Attention Residue"):* `Text3D("23 MIN")` slams onto the floor with camera micro-shake; `ClayDominoChain` topples as the orb splits into scattered, wobbly mini-marbles.
     * *Beats 7–8 (20.5–26.5s, The Rule & Resolution):* A refractive **`FrostedGlassDome`** lowers over the rejoined Focus Core, bouncing distractions harmlessly off the exterior while the core glows 2× brighter.
     * *Beat 9 (26.5–29.5s, Brand CTA):* Smooth crane pull-back to the **M2 Signoff Card**.
3. **Pass 3 — Camera Lens & `Text3D` Hierarchy:**
   * Pairs `Text3D` hero impact tokens (`"1 THING"`, `"23 MIN"`) with clean 2D editorial sentences (`geometricModern` / `humanistCreator`) so reading speed stays effortless, and scripts a continuous 9-shot Three.js camera rig (`lowAngleHero` -> `whipPan` -> `dollyZoomTension` -> `orbitDome` -> `cranePullBack`).
4. **Pass 4 — Physics & Sound Pairing:**
   * Activates `physicsProfile: "pixarSquash"` + `soundPack: "playfulClay"` (soft rubbery pops, marimba ticks, tactile glass dome *thock*, `-14 LUFS` master).
5. **Pass 5 — Storyboard Approval -> Streaming OpenUI Lang -> Deterministic 3D/QA Gate:**
   * Presents the 9-beat 30s Storyboard Card in the Chat Rail first (or builds immediately on request), streams compact OpenUI Lang (`Stage3D`, `Text3D`, `ClayAssembly`, `CameraShot`), and runs `lintAntiSlop` + `lintCameraFrustum` + `lintReadTime` before finishing.

### 10.2 The Unified `MotionDoc` Schema

Just like Museware, **there is only one source of truth**: `MotionDoc`.

```ts
interface MotionDoc {
  id: string;
  version: '1.0';
  title: string;
  renderMode: '2dMinimal' | '2.5dSpatial' | '3dTactileClay' | 'hybridCinema';
  template: 'explainer' | 'mythBuster' | 'statReveal' | 'kineticType' | 'microTutorial' | 'beforeAfter' | 'productTour' | 'bentoShowcase' | 'story3d';
  canvas: {
    aspect: '9:16' | '4:5' | '1:1' | '5:4' | '4:3' | '16:9';
    resolution: '720p' | '1080p' | '1440p' | '2160p';
    fps: 24 | 30 | 60;
    targetDurationSec: number; // Flexible 6s..60s (default 18.5s; e.g. 30s -> 8-9 beats)
    safeZonePreset: 'tiktok' | 'reels' | 'shorts' | 'linkedin' | 'universal' | 'none';
  };
  background: {
    family: 'grid' | 'materialStock' | 'shader' | 'threeWorld' | 'morphIllustration' | 'photo';
    preset:
      | 'swissHairlineGrid' | 'crosshairLedger' | 'dotMatrixMargin' | 'isometricBlueprint' | 'perspectiveHorizonGrid' | 'gridPulseBeams' | 'concentricArcs'
      | 'warmPaperClassic' | 'corrugatedCardboard' | 'cottonRagWatercolor' | 'japaneseWashiBacklit' | 'risographPrint' | 'wovenBookcloth' | 'obsidianAnodized' | 'brushedTitanium'
      | 'silkFolds' | 'auroraCurtains' | 'topographicSeismic' | 'flutedGlassRefraction' | 'volumetricGodRays' | 'waterCaustics' | 'bayerOrderedDither' | 'halftoneScreen' | 'lineEngraving'
      | 'dotTerrainWave' | 'dottedGlobe3D' | 'architecturalSunlitBlinds' | 'painterlyRidgelines' | 'kineticMonoliths3D'
      | 'morphStoryHorizon' | 'customPhoto' | 'aiGeneratedPhoto';
    textZoneClearMask: boolean;  // Taste-Skill law: attenuates busy ground detail behind headline for >=7:1 contrast
    counterLightTone: 'sand' | 'sky' | 'sage' | 'brand' | 'none'; // OKLCH 2-tone corner light harmony
    photoSpec?: {
      srcDataUrl?: string;
      aiPrompt?: string;
      treatment: 'cinemaScrim' | 'rackFocusBokeh' | 'duotoneInkGrade' | 'depthParallax25D';
    };
    morphStates?: MorphIllustrationState[]; // Beat-synced sky/horizon/shape morph targets
  };
  style: {
    stageMood: 'warmPaper' | 'alabasterGrid' | 'obsidianInk' | 'editorialIvory' | 'mineralSlate' | 'brandWash' | 'studioCyclorama';
    material3d: 'pixarSoftClay' | 'glossyVinylToy' | 'frostedAcrylic' | 'brushedMetal' | 'mattePaperCraft';
    physicsProfile: 'uiCrisp' | 'editorialSmooth' | 'pixarSquash'; // Enables anticipation + volume-preserving squash & stretch
    typeArchetype: 'precisionGrotesk' | 'geometricModern' | 'editorialAuthority' | 'swissKinetic' | 'humanistCreator' | 'systemsMono';
    headlineEntrance: 'wordBlurRise' | 'editorialMaskSlide' | 'scaleSnapLock' | 'focusPull' | 'extruded3dPop';
    transition:
      | 'blurCrossfade' | 'magicMoveMorph' | 'zPortalFlyThrough' | 'whipPanDirectional'
      | 'irisOriginReveal' | 'hingedDepthSwing' | 'verticalEditorialPush' | 'softScaleThrough'
      | 'splitColumnShutter' | 'baselineMaskWipe' | 'focusRackDissolve' | 'worldCameraContinuous';
    cameraArcPreset: 'editorialRestrained' | 'screenStudioTour' | 'isometricShowcase' | 'pixarCinema' | 'worldFlight' | 'lockedMinimal' | 'custom';
    shutterMotionBlur: boolean;
    specularLighting: boolean;
    filmGrain: boolean;
    seamlessLoop: boolean;
  };
  brandKit: BrandKit;
  audio: {
    soundPack: 'warmTactile' | 'cleanGlass' | 'editorialAnalog' | 'playfulClay' | 'silent';
    sfxVolume: number;
    bpm: 110 | 120 | 128;
    musicBed: 'none' | 'warmPulse' | 'minimalPluck' | 'editorialDrone' | 'lofiChord' | 'custom';
    musicVolume: number;
    audioReactivePulse: boolean;
    customMusicDataUrl?: string;
    voiceoverEnabled: boolean;
  };
  beats: BeatNode[];         // Supports 2D Cards, 2.5D Bento/Windows, AND 3D Diorama + Text3D nodes!
  customGlyphs: Record<string, CustomGlyphSpec>;
  captions: {
    enabled: boolean;
    style: 'minimalPill' | 'wordHighlight';
  };
}
```

### 10.3 Bidirectional Sync (`MotionDoc` <-> OpenUI Lang + 50-Step Shared Undo)
1. **Serializer (`docToOpenUILang(doc)`):** Deterministically serializes the current `MotionDoc` (including manual camera keyframes, beat timings, and copy tweaks) into compact OpenUI Lang before every AI turn—so the AI **always respects your hand edits**.
2. **Streaming Applier (`openUILangToOps(program)`):** Parses streamed OpenUI Lang (or surgical `mergeStatements` patches), validates against `lintAntiSlop` + `lintCameraRig` + `lintReadTime`, and commits one transactional snapshot to the **50-step shared Undo/Redo stack**.
3. **Property & Camera Locks:** Pin any beat, camera angle, font, or Brand Kit field so AI edits are mathematically blocked from altering locked choices.

### 10.4 The `project.json` Flight-Recorder & AI Provider Diagnostic Schema (Museware-Style X-Ray Debugging)
Modeled directly on `Museware`’s `projectSchema` (`opLog` + `rail` + auto-recovery in `src/persist/schema.ts`) and expanded with a full **AI & Studio Flight Recorder**, exporting **`project.json`** gives us complete X-Ray visibility into both user interactions and exact AI provider/model behavior—eliminating all second-guessing when tuning prompts, parsers, or providers:

```ts
export interface M2MProjectExport {
  format: 'm2m-studio/1';
  schemaVersion: 1;
  exportedAt: string;
  appMilestone: string;               // e.g. 'M4-openui-byok'
  name: string;
  doc: MotionDoc;                     // Full lossless MotionDoc, Beats, CameraRig, BrandKit & Tokens
  tokens: OpenUIThemeSpec;            // Active m2m-ui-tokens.json snapshot
  blueprint?: {                       // Current Numbered Storyboard approval state
    shotsSummary: string;
    approved: boolean;
    updatedAt: number;
  };
  rail: RailEntry[];                  // Complete chat & interactive card history (pending/answered/cancelled)
  opLog: Array<{                      // Chronological mutation log (User vs. Agent)
    id: string;
    at: number;
    source: 'user' | 'agent' | 'system';
    action: string;                   // e.g. 'inspector.camera.yawY', 'agent.mergeStatements', 'timeline.resizeBeat'
    summary: string;
    qaScoreAfter: number;
  }>;
  diagnostics?: {                     // Included by default for transparent debugging (optional toggle off for client handoff)
    environment: {
      viewport: { width: number; height: number; layoutMode: 'desktop' | 'mobile' };
      webgl2Available: boolean;
      webCodecsSupported: boolean;
      rendererGpuTier: string;
    };
    uiInteractionLog: Array<{         // Ring buffer (last 250 UI interactions)
      at: number;
      route: string;
      event: string;                  // Clicks, scrubs, aspect switches, modal opens, audio previews, errors
      detail?: Record<string, unknown>;
    }>;
    aiFlightLog: Array<{              // Deep per-turn AI Provider & Model Telemetry (API keys strictly REDACTED!)
      turnId: string;
      at: number;
      phase: 'clarify' | 'storyboard' | 'build' | 'patch' | 'vision_ref' | 'tts' | 'bg_gen';
      provider: string;               // 'anthropic' | 'gemini' | 'openai' | 'nvidia' | 'openrouter' | 'groq' | 'ollama' | 'offline'
      model: string;                  // Exact model slug (never any secret/key!)
      httpStatus: number | null;
      timing: { ttftMs: number | null; totalMs: number; streamChunks: number; aborted: boolean };
      usage?: { promptTokens?: number; completionTokens?: number; reasoningCharsStripped?: number };
      promptDigest: { aspectRatio: string; complexity: string; beatCount: number; lockedPaths: string[] };
      rawModelOutput: string;         // Exact raw OpenUI / text output from the model so syntax quirks are 100% visible
      openUiParse: {
        validStatements: number;
        recoveredStatements: number;
        syntaxWarnings: string[];
        unknownComponents: string[];
      };
      linterReactions: {              // How our guardrails reacted to the model's output
        autoHealed: string[];         // e.g. 'Clamped Beat 3 yawY from 38deg -> 28deg', 'Extended Beat 2 hold +0.4s for read-time'
        rejectedOps: string[];
        autoRetryTriggered: boolean;
      };
      error?: { code: string; message: string; upstreamBody?: string };
    }>;
    renderDiagnostics: Array<{        // Audio sync & WebCodecs .mp4 export telemetry
      at: number;
      kind: 'audio_sync_audit' | 'mp4_export' | 'transition_contact_sheet';
      fps: number;
      resolution: string;
      durationMs: number;
      worstAudioOffsetMs?: number;
      encoderUsed?: 'webcodecs-hw' | 'wasm-fallback';
      warnings: string[];
    }>;
  };
}
```
* **Hard Secret Sanitizer (`redactSecrets.ts`):** Runs across every log field before saving to IndexedDB or exporting `project.json`, guaranteeing `sk-...`, `AIza...`, `nvapi-...`, `xi-...`, `github_pat_...`, and `Bearer ...` strings can **never** appear inside `project.json`.

---

## 11. Deterministic Hybrid 2D + WebGL2 / Three.js Volumetric Frame & `.mp4` Export Engine

### How We Export Everything from Crisp 2D Cards to 3D Pixar-Clay & Extruded `Text3D` Straight to `.mp4`
A critical engineering detail: standard HTML `<canvas>` 2D (`ctx.setTransform`) only supports flat 2D affine transforms—it **cannot** do true 3D perspective foreshortening, volumetric beveled `Text3D`, soft-clay PBR shading, shallow Depth-of-Field blur, or `180°` directional shutter blur on its own! Meanwhile, `render.py` required local Python + Playwright + `ffmpeg` (which breaks on Vercel).

**Our Unified Three.js + Supersampled 2D Compositor (`src/stage/compositor.ts`):**
1. **Pure Mathematical Scene Evaluator (`computeSceneState(doc, timeSec)`):**
   * Evaluates closed-form springs, volume-preserving squash-and-stretch (`sx*sy*sz=1`), Catmull-Rom 6-DoF camera matrices, `MagicMove` bounding-box interpolations, word stagger states, odometer digit offsets, 3D assembly transforms, and instantaneous velocity vectors `(vx, vy, vz)` for **any timestamp `t`**.
2. **Dual/Hybrid Layer Pass + `gl3d.js` Razor-Sharp 2.5D Panel Optimizations:**
   * **Dirty-Keyed `2×` Supersampled UI Panels (`panel(w, h, pad, draw)` with `JSON.stringify(args)` memoization):** Redraws and uploads mipmaps (`LINEAR_MIPMAP_LINEAR` + `8× EXT_texture_filter_anisotropic`) **only** when panel arguments change! Phones are built as clean multi-slice depth stacks (`2×` screen + black glass + `12` thin titanium edge slices + dynamic island + sliding glass-sheen band, omitting error-prone side buttons, and overlaying high-res vector icons on macro close-ups so nothing ever pixelates at 4K!).
   * **View-Ray Depth Sort with Overlay `bias` (`d = dot(pos - eye, fwd) - bias`):** Guarantees stacked card art (`bias: 8`) and crisp UI/headline text (`bias: 400+`) never depth-fight or hide behind 3D cards (`pitfalls.md`)!
   * **Hardware Trilinear Mip-Bias DoF + Glossy Mirrored Floor Reflection (`gl3d.js`):** Computes optical defocus `uB = min(7, blur + aperture * |d - focus| / focus)` straight in texture mipmap bias, plus optional **Mirrored Studio Floor (`floorY`)** with exponential vertical falloff `0.2 * exp(-(floorY - y) / 160)` and `+1.5` reflection blur, and a moving **Specular Sheen Band (`uSh`, `uShP`)**!
   * **Volumetric 3D Pass (`Three.js WebGLRenderer` + `opentype.js` `Text3D` + `sdfMesh.ts`):** Whenever `3dTactileClay` or `hybridCinema` elements are present, the **exact same Three.js camera frustum** renders chamfered soft-clay/SDF meshes, extruded beveled **`Text3D`**, and soft contact shadows in unified 3D space!
3. **12-Subframe `180°` Temporal Shutter Accumulation & Multi-Point Transition Contact Sheet Audit:**
   * **`12` Sub-Frames Over `180°` Shutter (`SUB = 12`, running mean `alpha = 1 / (i + 1)`):** `pitfalls.md` proved `5` sub-frames leaves visible ghost copies on fast moves, whereas **`12` temporal sub-frames** during `.mp4` export yields zero-ghost cinema motion blur!
   * **Automated Transition Contact-Sheet Self-Audit (`contact_sheet.py` logic):** Before export or AI signoff, samples `3–4` timestamps *inside every transition window* (not just static holds!) to catch curve inversions, text-on-same-color collisions, or sub-meshes poking through closed lids (`straight-out translation before rotation` clearance rule!).
4. **Hardware-Accelerated WebCodecs `.mp4` Muxer + Universal `renderAt(t)` Contract:**
   * Zero-copy `new VideoFrame(compositorCanvas, { timestamp })` -> **WebCodecs `VideoEncoder`** (`avc1.640028` H.264 High Profile, `bt709`, 10–16 Mbps) + **WebCodecs `AudioEncoder`** (`mp4a.40.2` AAC-LC 48kHz from our `EVENTS`-synced `OfflineAudioContext` mix) -> **`mp4-muxer`** fast-start `.mp4` (plus **Transparent Alpha WebM VP9 / ProRes-ready PNG sequence** option for video editors!).
   * **Universal Standalone `.html` Page Contract (`window.renderAt(t)`, `window.TOTAL`, `window.ready`, `window.EVENTS`, `?t=`, `?scale=2`):** Every exported `.html` honors the exact `render.mjs` deterministic contract—meaning power users can also render 4K/ProRes 4444 via local headless Chrome (`--gpu`) or bridge into headless local Blender (`kit.py`) seamlessly!

### Export Deliverables
* **Real Video (`.mp4`)** — `720p` / `1080p` / `1440p` / `4K`, `24` / `30` / `60 fps`, H.264 + AAC audio.
* **Multi-Aspect Campaign Pack (`.zip`)** — 1-click batch render of `9:16` Reel + `16:9` Widescreen + `1:1` Square + Cover `.png` + `.srt` captions + `.json` project!
* **Motion Project (`.json`)** — Lossless `MotionDoc` + embedded Brand Kit & custom glyphs.
* **Standalone Interactive Artifact (`.html`)** — Portable CSS-3D single-file HTML player.
* **Cover Frame & 6-Beat Storyboard Sheet (`.png`)** — High-res hero thumbnail or client approval sheet.

---

## 12. Video Aspect Ratios, Resolutions, Cinema Viewport & Auto-Reflow Math

### 12.1 How Our Viewport Differs Fundamentally from Museware’s Screen Switcher
In **Museware**, the center canvas simulated a **scrolling browser/device viewport** with responsive CSS breakpoints (`Compact 390px` · `Medium 768px` · `Expanded 1280px`), where pages grew taller vertically as you added content.

A **Motion Video Studio** works completely differently:
* **Fixed Cinema Composition Frame (Zero Vertical Scrollbars):** The stage is a bounded camera aperture—like After Effects, Remotion, or DaVinci Resolve—floating inside a quiet, letterboxed/pillarboxed **Cinema Mat** with automatic `Fit to Viewport` scaling (`Fit`, `50%`, `75%`, `100%`, `Space + Drag` pan).
* **Aspect Ratio × Pixel Resolution Matrix (Instead of Phone/Tablet/Desktop):** Switching formats reshapes the camera frame immediately and displays live broadcast metadata in the stage corner (`1080 × 1920 px · 9:16 · 30 fps · H.264`).

### 12.2 Supported Aspect Ratios & Exact Export Pixel Matrix

Every preset guarantees **even pixel dimensions (`width % 2 === 0 && height % 2 === 0`)**—a hard requirement of hardware H.264 `yuv420p` encoders so exports never fail on odd pixel counts:

| Aspect Ratio | Orientation / Name | Primary Platforms | `720p` (Fast Draft) | `1080p` (Full HD Default) | `1440p` (2K Crisp) | `2160p` (4K Master) |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| **`9:16`** | Vertical Fullscreen | TikTok, IG Reels, YouTube Shorts, Stories | `720 × 1280` | **`1080 × 1920`** | `1440 × 2560` | `2160 × 3840` |
| **`4:5`** | Social Portrait | Instagram Feed, LinkedIn Mobile, X Portrait | `720 × 900` | **`1080 × 1350`** | `1440 × 1800` | `2160 × 2700` |
| **`1:1`** *(Square / 4×4)* | Universal Square | LinkedIn, X/Twitter, IG Carousel, Embeds | `720 × 720` | **`1080 × 1080`** | `1440 × 1440` | `2160 × 2160` |
| **`5:4`** | Editorial Horizontal | Dribbble, Design Showcases, X Desktop | `900 × 720` | **`1350 × 1080`** | `1800 × 1440` | `2700 × 2160` |
| **`4:3`** | Classic Showcase | Product Hunt, Bento Docs, iPad / Slides | `960 × 720` | **`1440 × 1080`** | `1920 × 1440` | `2880 × 2160` |
| **`16:9`** | Widescreen Cinema | YouTube, Website Hero Video, Pitch Decks, Loom | `1280 × 720` | **`1920 × 1080`** | `2560 × 1440` | `3840 × 2160` |

*(Frame rates supported across all formats: **`24 fps`** cinematic, **`30 fps`** social standard, **`60 fps`** ultra-smooth UI motion.)*

### 12.3 Solving the `cqw` Scaling Trap: The `1080` Minor-Axis Motion Unit (`mu`)
In your original `SKILL.md`, every size used `cqw` (`1%` of stage **width**), because `9:16` was the only aspect ratio. Look what happens if you naively keep `1cqw = 1% of width` when switching from `9:16` (`1080×1920`) to `16:9` (`1920×1080`) or `1:1` (`1080×1080`):
* On `16:9`, the width almost doubles (`1920px`) while the height shrinks in half (`1080px`)—so an `8cqw` headline + `20cqw` top padding + `66cqw` card **explodes to 2× size and clips right off the bottom of the frame!**

**Our Mathematical Solution (`1mu = min(stageWidth, stageHeight) / 100`):**
* Notice in the table above that at `1080p`, **every single aspect ratio has `1080px` as its shorter side** (`1080×1920`, `1080×1350`, `1080×1080`, `1350×1080`, `1440×1080`, `1920×1080`)!
* By anchoring our **Motion Unit (`1mu`)** to `1%` of the **minor axis** (`min(W, H) / 100`, implemented in CSS via `1cqmin` on `container-type: size` and identically in Canvas2D via `Math.min(W, H) / 100`), an `8mu` headline (`86.4px` at 1080p), `5mu` card radius, `0.7mu` stroke, and `7mu` cursor stay **100% optically proportional across all 6 aspect ratios**—and on `9:16`, `1cqmin === 1cqw`, preserving 100% exact numeric compatibility with your original `motion-tokens.json`!

### 12.4 Intelligent Aspect-Class Layout Auto-Reflow
Switching aspect ratios in the Topbar doesn't squash or crop the video—it triggers **deterministic composition reflow** across three aspect classes (with optional per-beat manual override):

```text
┌───────────────────┐   ┌───────────────────┐   ┌───────────────────────────────────┐
│   [ Headline ]    │   │   [ Headline ]    │   │                 │                 │
│                   │   │   ┌───────────┐   │   │  [ Headline ]   │  ┌───────────┐  │
│   ┌───────────┐   │   │   │  UI Card  │   │   │  [ Callout  ]   │  │  UI Card  │  │
│   │  UI Card  │   │   │   └───────────┘   │   │                 │  └───────────┘  │
│   └───────────┘   │   └───────────────────┘   └───────────────────────────────────┘
│   (Safe Zone 20%) │     Square / Medium         Widescreen Split (16:9, opt 4:3)
│    Tall (9:16)    │     (1:1, 4:5, 5:4)         Headline Left · Card Right
└───────────────────┘
```

1. **Tall Vertical (`9:16`):** Classic upper-middle vertical stack (`Headline` -> `10mu` gap -> `66mu` `Card` -> `Pill`), reserving the bottom `20%` and right `14%` for TikTok/Reels/Shorts app UI overlays.
2. **Portrait & Square (`4:5`, `1:1`, `5:4`):** Optically true vertical centering (no huge empty bottom 20% dead zone since feed posts don’t overlay buttons over the bottom quarter), tighter `7mu` headline-to-card gap, and balanced card width (`64mu–72mu`).
3. **Widescreen (`16:9` & optional `4:3`):**
   * `solo` (Hook) and `cta` (Brand Signoff) beats stay dramatically centered across the wide stage (`max-width: 110mu`).
   * `stack` & `warning` beats (`Headline + Card`) automatically reflow into an **Editorial Two-Column Cinema Split**: Headline + Callout Pill on the left (`45%` width, left- or center-balanced), Choreographed UI Card on the right (`55%` stage showcase)—turning a vertical TikTok explainer into a YouTube / Pitch-Deck / Website-Hero widescreen video in **one click**!

### 12.5 Broadcast & Social Guides HUD (Stage Viewport Controls)
Right in the Cinema Stage header bar, users can toggle non-exported visual guides:
* **Action / Title Safe Zones:** Platform-accurate translucent masks for *TikTok*, *IG Reels*, *YouTube Shorts*, *LinkedIn Feed*, or *Broadcast 90% Title Safe*.
* **Composition Grid:** Rule-of-thirds hairlines + optical center crosshair + 3D Horizon/Frustum gizmo when editing camera angles.
* **Mat Surround Toggle:** View the frame against a dark cinema surround, neutral studio grey, or clean paper mat to judge edge contrast accurately.

---

## 13. Studio Shell, Four User Loops & Platform Safe Zones

Modeled directly on Museware’s battle-tested workspace ergonomics and styled strictly from **`/home/user/m2m-ui-tokens.json`** (`M2M Studio UI` — fusing Meta Astryx monochrome color-grading discipline + Figtree typography, macOS 27 desktop pro control density + Liquid Glass viewport HUDs + Dynamic-Island render pill, iPhone 17 Pro Max `#090A0D` OLED Cinema Mat depth, Windows 11 Pro crisp `6dp` timeline clips + `3dp` active selection indicator + `2dp` bottom-focus numeric scrubbers, and the exact `M2` ribbon gradient `#8FD7EF -> #9897FE -> #6A3FD0`; enforced by `npm run check:tokens` so zero raw hex leaks into shell components):

### 13.1 The 3-Screen Product Journey (`Landing /` -> `Projects Hub /projects` -> `Studio /studio/:id`)
Users are **never** thrown cold from a marketing link into an intimidating 40-button timeline editor! Every journey flows through three purpose-built spaces:

1. **Screen 1 — `taste-skill` Award-Grade Landing Page (`/` — `Landing.tsx`, Built *After* the Core Engine So Every Demo Is 100% Real!):**
   * Following `Leonxlnx/taste-skill`’s software laws (*"figma.com and x.ai are the bar: show the real thing at true size in one `app-frame`, 1 section per screen, equal edges, 60–80 words per screen, zero captions under visuals, <= 4 live WebGL contexts"*):
     * **Hero (`100svh` alone on Screen 1):** Plain, confident voice naming what `M2M Studio` does; subtle `silkFolds` / `ruled` architectural ground with M2 cyan-to-violet counter-light; and the **real live `M2M Studio` engine running interactively inside the hero `app-frame`** (visitors can switch `9:16` · `1:1` · `16:9`, flip `2D -> 2.5D -> 3D Clay`, scrub beats, or type a prompt directly!). Primary verb+object CTAs: **`Open Projects Hub`** & **`Generate a Video`**.
     * **Screen 2 (Pulsing Architecture Moment):** Interactive 3-lane diagram (`Prompt / Script` -> `Numbered Storyboard Gate` -> `WebCodecs 1080p/4K .mp4 + 4-Track Audio`) + real full-color provider badges (*Claude, Gemini, OpenAI, NVIDIA NIM, Ollama — or 100% Keyless Offline*).
     * **Screen 3 (Live `3s` Hover Micro-Loops on Lit `m2m-ui-tokens` Panels):** Asymmetric showcase where hovering each card plays a real deterministic `3s` loop: *(a) Flood-First Shape Morph*, *(b) 6-DoF Camera & Screen-Studio Cursor Zoom*, *(c) Tactile Cardboard & Seismic Topography Grounds*, *(d) Volumetric 3D Clay & `Text3D`*.
     * **Screen 4 (Multi-Aspect Campaign Reflow Proof & Clean Entry Footer):** Live switcher reflowing one `MotionDoc` across `9:16`, `1:1`, and `16:9` Split.

2. **Screen 2 — Dedicated Projects Hub (`/projects` — `ProjectsHub.tsx`, The Calm Creative Lobby):**
   * **Top Creation Composer ("4 Front Doors"):** Prompt bar with Aspect Ratio pill (`9:16` · `1:1` · `16:9` · `4:5`) & Complexity pill (`Auto` · `2D` · `2.5D` · `3D Clay`), plus 1-click doors for **`New Blank Project`**, **`Paste Script / Thread`**, **`Clone Reference .mp4`**, and **`Import .json`**.
   * **Your Saved Projects Grid (IndexedDB):** Aspect-accurate cards framed in `#090A0D` cinema mats with **`2.5s` hover-scrub preview**, duration/resolution badges, Duplicate, Rename, Export `.json`, and Delete.
   * **Starter Showcase Vault (Zero-Key First-Run Magic):** 6 pre-built, editable showcase films (*SaaS UI in 3D Space*, *Tactile Cardboard Myth-Buster*, *Pixar-Clay Deep Work 30s*, *Hand-Crafted 2D Posterized Ad*, *Dark Anodized Hardware Reveal*, *16:9 Bento Launch*) so first-time visitors with `0` projects and `0` API keys can open, customize, and export a real `.mp4` immediately.
   * **Brand Kits Vault & BYOK Provider Header Pill:** Manage your **M2** & client Brand Kits and test API keys peacefully before entering the editor.

3. **Screen 3 — The Studio Workspace (`/studio/:projectId` — `Editor.tsx`).**

### 13.2 Unique Desktop vs. Mobile Ergonomics (Two Purpose-Built Instruments on One `MotionDoc`)
Lazy web editors squish a 4-column desktop NLE onto a `390px` phone screen—creating unreadable postage-stamp canvases and tiny sliders. Instead, **Desktop (`>= 1024px`)** and **Mobile (`< 768px`)** each get a **uniquely choreographed native layout** editing the exact same `MotionDoc`:

#### A. Desktop View (`>= 1024px`) — *"The Cinema Director’s Precision Desk"* (4 Simultaneous Zones)
* **Topbar (`52dp`):** `M2` ribbon mark + breadcrumb (`Projects / Project Name`) + IndexedDB save chip, Undo/Redo (`Cmd+Z`), **Format Matrix Pill (`9:16`–`16:9` × `720p`–`4K` × `24/30/60fps`)**, Safe-Zone HUD toggle, BYOK Model badge, QA Score pill, and **`Export MP4`** M2 CTA.
* **Left Rail (`264dp` — Storyboard & Brand Vault):** Vertical Beat cards with `3dp` M2 active bar, live mini thumbnails, Read-Time dot, Hook A/B/C tabs, `@dnd-kit` reorder, and Brand Kit switcher.
* **Center OLED Cinema Well (`#090A0D`) + Bottom 4-Lane Timeline Dock (`228dp`):**
  * Floating `glass_hud_bar` (`Fit / 50% / 100%`, 3D Orbit handle, Safe Zones) + `live_render_island` status pill.
  * 4-Lane Precision Timeline (*Visual Energy Curve*, *Scene Beats & Morph Links*, *Camera Shot Keyframes*, *Audio Waveform & `EVENTS` Foley Ticks*) + full keyboard shuttle (`Space`, `J/K/L`, `[` `]`, `Cmd+K`).
* **Right Rail (`344dp` — Dual-Mode Inspector & OpenUI Agent Rail):** `numeric_scrubber` drag inputs (`X/Y/Z/Pitch/Yaw`), Bezier/Spring editor, 32+ Background picker, Sound mixer, and streaming OpenUI `<Renderer>` Storyboard/Chat rail.

#### B. Mobile View (`< 768px`, e.g. `390px`) — *"The Pocket AI Director & Thumb-First Sheet Studio"*
On a phone, the screen **is already `9:16` vertical**—so Mobile ditches desktop sidebars and 4-lane tracks for a tactile, one-handed iOS Pro creative flow (`44–48dp` touch targets, `1` active WebGL context max for battery & iOS Safari stability):
* **Mobile Landing (`/`):** Vertical full-screen hero showcasing a native `9:16` live reel, crisp stacked `60`-word sections, and a thumb-zone sticky bottom action bar.
* **Mobile Projects Hub (`/projects`):** 2-column vertical Reel-poster grid + floating bottom **`+ Create`** M2 capsule opening a smooth creation Bottom Sheet.
* **Mobile Studio (`/studio/:id`):**
  1. **Slim Floating Glass Header (`44dp`):** Back to `/projects`, Undo/Redo, Aspect badge, and 1-tap **`Export MP4`**.
  2. **Upper `62%` Immersive Theater Stage:** Large edge-to-edge OLED preview supporting **pinch-to-zoom**, **1-finger 3D camera orbit**, and **direct tap-on-stage** to edit headlines inline!
  3. **Thumb-Swipeable Beat Filmstrip Ribbon:** Horizontal snapping carousel of Beat pills (`1 · Hook 3.0s` -> `2 · Premise 3.5s`) with centered playhead—scrub the whole film effortlessly with one thumb!
  4. **5-Tab Snap Bottom Sheet (`AI Director` · `Beats` · `Copy & Type` · `Cam & Ground` · `Sound`):** Expands smoothly to half-height (`45svh`—keeping the live video visible above!) or full-height (`85svh`), complete with voice-mic prompting for the OpenUI AI Director and 1-tap preset swatches!

---

## 14. 2026 Frontier Motion Capabilities (World-Canvas, Retention Telemetry, Audio-Reactive, Campaign Packs)

Here are the modern, state-of-the-art motion-engineering capabilities baked into this architecture that put it years ahead of basic template/screen-recorder tools:

1. **Infinite Spatial "World-Canvas" Mode (`worldCameraContinuous`):**
   * Instead of cutting between isolated slides, all 6 beats can be arranged on **one continuous 2D/3D Infinite Canvas** (`WorldStation(x, y, z, angle)`). The entire video becomes a single uninterrupted virtual camera flight—panning, Banking, zooming through a portal, and settling from station to station (the signature look of viral 2026 tech explainers and Apple/Linear films).
2. **Screen-Studio-Style Auto-Cursor Zoom + Velocity Banking:**
   * Whenever a beat includes a cursor action or code typing (`CodeDiffWindow`, `DeviceFrameCard`, `StaggerBars`), the camera can automatically track the cursor with damped spring lag, zoom `1.65x` into the interaction zone with shallow Depth-of-Field edge blur, and ease back out after the click ripple!
3. **Camera-Driven Animated Bento Reveals (`BentoRevealGrid`):**
   * Combines Museware’s Bento layout mastery with 3D cinematography: the camera starts macro-zoomed (`2.2x`) on Bento Tile 1, whip-pans across to Tile 2, tilts over Tile 3, and dollies out at the climax to reveal the cohesive multi-card Bento board.
4. **Live "Visual Energy & Retention Telemetry" Graph in the Timeline:**
   * Short-form viewers scroll away when a frame stays visually frozen for `>1.6s`, yet lose comprehension if `>3` elements move violently at once. Our timeline plots a deterministic **Motion Energy Curve** across `0.0s -> 19.5s`, flagging both *"Dead Air Zones"* and *"Visual Overload Spikes"* before you export!
5. **Seamless Loop Mode (`seamlessLoop: true` for Shorts/Reels/TikTok Algorithm Boost):**
   * Social algorithms heavily reward >100% watch-through loops. Enabling **Seamless Loop** cross-morphs the final `0.45s` of the CTA beat directly back into Frame `0` of Beat 1 (matching background blob phase, camera position, and audio beat loop) so the replay seam is invisible!
6. **Audio-Reactive Visual Modulation:**
   * Subtle, tasteful WebAudio RMS/transient envelope followers allow voiceover cadence or BPM kick pulses to gently modulate background blob scale (`±3%`), audio-pill visualizers, or active word emphasis—without ever crossing into cheesy visualizer slop.
7. **Hook A/B/C Variant Engine + Multi-Aspect "Campaign Pack" One-Click ZIP:**
   * Author 3 competing Hooks (`Hook A`, `Hook B`, `Hook C`) on Beat 1, or click **Export Campaign Pack** to batch-encode the vertical `9:16` Reel, `16:9` Website/YouTube Widescreen (auto-reflowed to split layout!), `1:1` LinkedIn Square, `1080×1920` Cover `.png`, `.srt` subtitles, and `.json` source file in one shot.
8. **Pre-Loaded M2 Brand Kit + Automatic Client-Side Logo Matte Cutout:**
   * Converts solid-background JPEGs (including your `logo-gradient.jpg`, `logo-black.jpg`, and `logo-white.jpg`) into crisp, anti-aliased transparent cutouts automatically and derives WCAG-verified light & dark stage tokens.
9. **Client-Side Reference Video Cinematography Cloner:**
   * Drop any reference `.mp4` -> browser `<video>` + `<canvas>` extracts a `5×3` contact sheet + frame-difference cut timestamps -> Vision AI (Gemini 2.5, Claude 4.5, GPT-4o, NVIDIA VLM) reconstructs its **beat timings, transition style, AND camera movement arc** into OpenUI Lang!
10. **Post-MVP Power Extension (Phase 8 Architecture Hook) — Vision-Guided `.glb` 3D Product Commercial Rig ("The AirPods Engine"):**
    * When a user drops a custom `.glb` / `.gltf` 3D product file (e.g., `airpods_pro.glb`), an offscreen client-side **3D Asset Introspector (`inspectGlbAsset.ts`)** runs in `<250ms`:
      1. **Auto-Normalizes Pivot & Scale:** Centers bounding box `(0,0,0)` and normalizes scale so models never spawn microscopic or sideways.
      2. **Captures a Featherweight `2×2` Turnaround Snapshot (`~25 KB` WebP):** Renders `FRONT (+Z)`, `RIGHT (+X)`, `BACK (-Z)`, and `ISO 3/4` views onto one `640×640` contact sheet with XYZ axis badges so any Vision-capable BYOK model literally *sees* which side is the front LED, lid seam, or screen!
      3. **Extracts a Compact Scene-Graph Rig Manifest (~400 tokens):** Lists sub-mesh names (`Case_Body`, `Case_Lid`, `Bud_Left`, `Bud_Right`), bounding boxes, material slots, hinge-edge candidates, and embedded Blender `AnimationClip` names (`"Lid_Open"`).
      4. **Unlocks Apple-Keynote Product Moves in OpenUI Lang:** Deterministic `PlayClip("Lid_Open")` scrubbing (`mixer.setTime(t)`), `PartHinge("Case_Lid", edge="backBottom", angle=-78deg)` to flip open static lids, `PartTranslate("Bud_Left", dy=+0.45)` (enforcing `pitfalls.md`’s **hide-until-open & fly-straight-out-before-rotating** clearance rule so stems never clip the case!), and **1-Line `ExplodeParts(factor=1.3)`** to push every sub-mesh radially outward from the centroid with floating 2D HUD leader callouts—plus optional `15 KB` mid-pose vision self-check!
11. **"Into Real Footage" Seamless Match-Cut & Melt Mode (`into-footage.md` & `compose_into_clip.py`):**
    * Drop a real-world video clip (`clip.mp4`—a hand holding a device, a desk shot, a founder clip) as an **Outro Target**:
      * Extracts `Frame 0` of `clip.mp4` as an onion-skin alignment target `[x, y, scale, rot]` and designs the final animation pose **backwards** to land dead-on the real object!
      * Supports both **"Black Falls Away + 0.5s Smoothstep Alpha Melt"** (`compose_into_clip.py` math, melting the 3D/2D render invisibly onto the held first frame before live footage plays, carrying the SFX reverb tail cleanly across the cut and checking frame-to-frame delta for zero pop!) and **"Pull-Back From Enlarged Silhouette"**, plus **Clean-UI Screenshot Scrubber** (redacts personal avatars/badges) and **1-Click Spec-Ad Disclaimer** (`"Spec ad. Not affiliated with <Brand>."`).

---

## 15. Repository Structure, Quality Gates & Phased Build Roadmap

### 15.1 Target Directory Layout
```text
├── api/ai/[...path].js            # Bundled zero-dep multi-provider SSE proxy (Vercel-ready)
├── server/
│   └── aiProxy.ts                 # Stateless BYOK adapter (Claude, Gemini, OpenAI, NVIDIA, etc.)
├── public/
│   ├── fonts/                     # Bundled WOFF2 weights for 6 curated Type Archetypes (offline MP4 safe!)
│   └── brands/m2/                 # Clean transparent M2 logo cutouts (gradient, white, black)
├── scripts/
│   ├── check-tokens.mjs           # Zero hardcoded hex in Website Shell + WCAG contrast audit
│   ├── check-motion-qa.mjs        # Validates templates against anti-slop, camera bounds & read-time laws
│   └── build-api.mjs              # Bundles server/aiProxy.ts -> api/ai/[...path].js
└── src/
    ├── types/                     # MotionDoc Zod schemas, CameraRig, MorphLink, Beat/Card/Audio/Font types
    ├── openui/                    # OpenUI Lang libraries (motionStageLibrary + chatRailLibrary), parser, serializer
    ├── ops/                       # Transactional batch applier, diff engine, 50-step shared Undo/Redo
    ├── design/                    # Website Shell CSS tokens + Stage Mood & BrandKit contrast engine
    ├── fonts/                     # Archetype registry, custom font uploader, FontFace binary preloader
    ├── icons/                     # Tier-1 120-icon Duotone Vault + Tier-3 Geometric Composer + Logo Matte Cutout
    ├── stage/
    │   ├── physics.ts             # Closed-form analytical springs, Catmull-Rom camera splines, bezier math
    │   ├── camera.ts              # 6-DoF frustum solver, auto-cursor zoom, World-Canvas station rig
    │   ├── transitions.ts         # All 12 spatial/optical transitions + MagicMove shared-element morpher
    │   ├── compositor.ts          # Hybrid 2D supersampled layer rasterizer + WebGL2 3D/DoF/shutter-blur pass
    │   └── widgets/               # All 24 choreographed UI Metaphor Cards, Bento Reveal, Code/Device rigs
    ├── audio/                     # 4-track WebAudio synthesizer (Foley packs, BPM beds, Voiceover/TTS, RMS envelope)
    ├── timeline/                  # Multi-lane scrubber (Energy curve, Beats, Camera shots, Waveform) + Safe-Zones
    ├── inspector/                 # Direct controls for copy, 3D camera dial, springs, cards, fonts, sound, Brand Kit
    ├── rail/                      # OpenUI <Renderer> chat rail, Storyboard approval, Stop pill, Receipts
    ├── providers/                 # Multi-provider BYOK store, key tester, Vision ref-video analyzer, Offline Engine
    ├── export/                    # WebCodecs H.264 + AAC .mp4 muxer, Campaign ZIP, .json, .html, .png, .srt
    ├── persist/                   # IndexedDB auto-save per op, Brand Kit vault, project recovery
    └── shell/                     # Landing, Projects Gallery, 4-zone Studio Editor, Settings & Export Modals
```

### 15.2 Stop-and-Test Engineering Milestones (`M1` -> `M7` + Optional `M8`)

> **Execution Protocol:** At the end of **every single Milestone**, we (1) pass `typecheck` + `check:tokens` + `vitest`, (2) launch the **Live Interactive Preview**, (3) verify **`Export project.json`** Flight-Recorder telemetry, (4) commit & push cleanly to `https://github.com/miracles2motion/M2M-Studios` (`main`), and **HARD STOP** so you can test, export `project.json` if anything feels off, and approve before the next Milestone starts!

* **Milestone 1 — Core Shell, `m2m-ui-tokens`, M2 Brand Cutouts, `MotionDoc` Store & `project.json` Flight Recorder:**
  * **Build:** Vite + React + TypeScript + Vitest scaffold; compile `m2m-ui-tokens.json` into `src/design/shell.css` + `scripts/check-tokens.mjs` (zero raw shell hex); generate clean transparent cutouts for all 3 **M2** ribbon marks (`gradient`, `white`, `black`) + bundle `.woff2` fonts; implement `MotionDoc` Zod schema, 50-step shared Undo/Redo, IndexedDB auto-save/recovery, the **`project.json` Flight-Recorder Exporter/Importer** (`opLog`, `uiInteractionLog`, `aiFlightLog`, `redactSecrets`), **Projects Hub (`/projects`)**, and responsive **Desktop 4-Zone / Mobile Sheet Studio Shell (`/studio/:id`)**.
  * **Stop & Test:** Click through `/projects` -> `/studio/:id` on Desktop & Mobile viewports, toggle Day/Night mode, edit/undo project state, export & re-import **`project.json`**, and inspect `uiInteractionLog` + `opLog`!

* **Milestone 2 — Deterministic 2D / 2.5D Cinema Stage, Direct On-Canvas Editor, Component Palette, 32+ Grounds & 12 Transitions:**
  * **Build (Core Motion Engine):** `computeSceneState(doc, t)`, Fritsch–Carlson monotone camera splines (`tracks.ts`), analytical springs, `1mu` minor-axis math + 6-aspect auto-reflow (`9:16`, `4:5`, `1:1`, `5:4`, `4:3`, `16:9`), `gl3d` razor-sharp `2×` supersampled WebGL2 panels (Mip-Bias DoF, depth `bias`, glossy floor reflection, specular sheen), all **5 Background Families** (Grids, Cardboard/Rag/Washi Stocks, Shaders, Photo Scrims, Morphing Illustrations), all **12 Transitions** (Flood-First Shape-Morph, `MagicMove`, Edge-On Orbit Swap), 6 Typography Archetypes + Custom Font upload, 24 UI Metaphor Cards, 2D Puppet-Pin warper (`puppet2d.ts`), and 6 playable Starter Showcase Projects.
  * **Build (M1 On-Device UX Feedback Upgrades):**
    1. **True Blank `+ New Motion Film` + Freeform Scene-Graph Layers (`StageLayer[]`) + Visual Component Palette (`+ Add`):** `New Motion Film` opens a genuinely clean, empty canvas paired with an interactive **Components & Layers Drawer**. Replace the rigid single-headline flexbox with a **freeform `layers: StageLayer[]` coordinate system (`x: 0..100%`, `y: 0..100%`, `z`, `anchor`, `maxWidthPct`, `rotationDeg`, `scale`, per-layer `from -> to` motion keyframes)** so **both the User (via direct drag) and the AI Agent have 100% autonomy to place multiple text blocks, numbers, callouts, shapes, and widgets anywhere on screen** (corners, diagonals, staggered cascades, object callouts, dead-center slams), guarded only by automatic edge-clipping & overlap checks.
    2. **Direct On-Canvas Selection, Freeform Dragging, Smart Guides & Inline Text Editing:** Click/tap any text, card, or graphic directly on the Stage Canvas to select it with bounding handles + floating quick-bar; drag freely anywhere on stage with center/rule-of-thirds snap guides; double-tap/click text to edit inline right on the stage.
    3. **100% Real Bundled Fonts & Live Responsive Backgrounds (Zero Dead Dropdowns):** Import and wire every bundled `@fontsource` family (`Bricolage Grotesque`, `Space Grotesk`, `Plus Jakarta Sans`, `Instrument Serif`, `IBM Plex Sans`, `JetBrains Mono` + custom `.woff2/.ttf/.otf` upload) with fluid `1mu` stage scaling, AND wire every single Background preset in the picker to a real, visually distinct procedural/material/GLSL renderer (never leaving unimplemented placeholder options in any menu).
    3. **User Brand Kit vs. Free `M2` Watermark (`tier: 'free' | 'pro'`):** Never hardcode `M2` / `M2M Studio` as the user's film brand or CTA. Users upload/configure their own Brand Logo & Palette (blank by default), while our `M2` mark sits strictly as an unobstructed free-tier corner watermark (`watermark.tier: 'free' | 'pro'`, ready for future Premium watermark removal) with the Play/Pause HUD positioned cleanly outside the stage frame.
    4. **Zero AI-Slop Eyebrow Chips:** Remove repetitive `01 · RHYTHM LAW` eyebrow pills above headlines from defaults, templates, and AI prompts; rely on genuine editorial typography hierarchy, negative space, and visual motion props.
    5. **Live Visual Stage Previews on `/projects` + No Duplicate Template Spam:** Render real visual Stage Thumbnails (with hover/tap motion preview) on all Template & Project cards; once a user adds a Starter Template into `Your Projects`, remove it from the Starter shelf (or jump to the existing project) instead of cloning duplicates on every click.
    6. **Auto-Scrolling Timeline Playhead + `900px` Desktop Breakpoint:** Smoothly auto-scroll the bottom Beat Filmstrip (`scrollIntoView` centered) as playback moves across beats, fix truncated transition labels on beat cards, and support `>=900px` viewports so mobile "Desktop site" mode (`980px`) renders the full 4-Zone Desktop Studio.
    7. **WCAG AA Contrast Guard on Video Stage Themes:** Automatically clamp/shift foreground ink and accent lightness across all Stage Moods (`obsidianInk`, `warmPaper`, `mineralSlate`, `brandWash`, etc.) so video text & accents always hit `>=4.5:1` WCAG AA contrast.
  * **Stop & Test:** Test blank `+ New Motion Film`, add/drag/inline-edit components directly on canvas, verify live `/projects` previews & auto-scrolling timeline playback, test aspect-ratio reflow (`9:16` <-> `16:9`), and check `project.json`!

* **Milestone 3 — Volumetric 3D Pixar-Clay, Procedural SDF Hardware, Extruded `Text3D` & Silhouette Flash:**
  * **Build:** Unified Three.js volumetric stage (`3dTactileClay` & `hybridCinema`), procedural Softbox HDRI + Single-Key-Light Studio Macro mode, in-browser **SDF Surface-Nets 3D Hardware Modeler (`sdfMesh.ts`)**, **`opentype.js` Extruded Beveled `Text3D`** with per-character spring physics, 16 parametric 3D Diorama assemblies (`ClayDominoChain`, `ExpressiveClayOrb`, etc.), Featherweight Instanced 3D Background Worlds (`dotTerrainWave`, `dottedGlobe3D`, `architecturalSunlitBlinds`), and iPod `flatSilhouette` + 1-Frame Negative Flash.
  * **Stop & Test:** Orbit & scrub 3D Pixar-Clay, SDF hardware, and beveled `Text3D` scenes live on Desktop & Mobile, verify `<1.5ms` GPU smoothness, and check `project.json`!

* **Milestone 4 — OpenUI Lang Compiler, Multi-Provider BYOK AI Director & Live `aiFlightLog` Telemetry:**
  * **Build:** `motionStageLibrary` & `chatRailLibrary` (`@openuidev/lang-core` & `@openuidev/react-lang`), bidirectional `MotionDoc <-> OpenUI Lang` serializer + `mergeStatements` incremental patcher, mandatory **Numbered `StoryboardBlueprint` Approval Gate**, deterministic Anti-Slop / Read-Time / Camera / Harmony Linters, stateless `server/aiProxy.ts` (`api/ai/[...path].js`) supporting **Claude, Gemini, OpenAI, NVIDIA NIM, OpenRouter, Groq, Mistral, xAI, Custom/Ollama** with live Key Tester, Reference Video Cloner, BYOK AI Background generator, and **full `aiFlightLog` recording inside `project.json`**.
  * **Stop & Test:** Connect real BYOK API keys, run Storyboard -> Approve -> Build & incremental edit turns, export **`project.json`**, and inspect `diagnostics.aiFlightLog` together to verify exact model output, TTFT, OpenUI parse accuracy, and linter auto-heals!

* **Milestone 5 — `EVENTS`-Synced 4-Track Sound, Peak-Aligned Foley, Voiceover, BPM Music Engine & Auto-Incrementing `M2 ENGINE vX.XX.XX` Build Tag:**
  * **Build:** Deterministic `window.EVENTS` bus, `10ms`-envelope **`align: 'peak' | 'start' | 'end'`** Foley synthesizer & mixer (`warmTactile`, `cleanGlass`, `editorialAnalog`, pitch ratcheting, `<1 frame` sync verifier), BPM ambient stems + Suno prompt generator, custom audio waveform lane, in-browser Mic + BYOK TTS voiceover (`~2.2 words/sec` auto-sync), `OfflineAudioContext` / PCM `-1.0 dBFS` master limiter, and **auto-incrementing `M2 ENGINE vX.XX.XX` version badge** (`package.json` + `.githooks/pre-commit` + Vite compile-time SHA/timestamp injection on Projects Hub, Studio Topbar & `project.json` exports so every push/upgrade visibly increments on the live site).
  * **Stop & Test:** Verify `M2 ENGINE v0.05.XX` chip next to `M2M Studio`, play films with live 4-track audio, drag/reorder beats on the timeline to verify `0.0 ms` automatic sound re-sync, and inspect `renderDiagnostics` sync offsets in `project.json`!

* **Milestone 6 — Real `1080p/4K .mp4` WebCodecs Video + AAC Exporter, `12`-Subframe Blur, Campaign ZIP & "Into Footage":**
  * **Build:** Hardware WebCodecs `VideoEncoder` (H.264 `bt709`) + `AudioEncoder` (AAC 48kHz) + `mp4-muxer` (plus WASM fallback), `12`-subframe `180°` temporal shutter blur, Automated Multi-Point Transition Contact Sheet Audit, Dynamic-Island render progress pill, **1-Click Multi-Aspect Campaign Pack `.zip`**, universal standalone `.html` (`window.renderAt(t)`), Transparent Alpha export, and **"Into Real Footage" Smoothstep Melt**.
  * **Stop & Test:** Export real `1080p` & `4K` `.mp4` videos and Campaign `.zip` packs, play them in native players, and inspect `renderDiagnostics` in `project.json`!

* **Milestone 7 — `taste-skill` Live-Powered Landing Page (`/`), Mobile Pocket-Director Polish & `v1.0` Release Gate:**
  * **Build:** Award-grade **`taste-skill` Landing Page (`/`)** embedding the **real running `M2M Studio` stage engine** inside the hero `app-frame` + `3s` hover micro-loop Bento cards (`<= 4` WebGL contexts desktop / `1` on mobile), final Mobile (`390px`) Thumb-First Sheet Studio & Desktop (`1440px`) Command Bar polish, and full production release gate (`typecheck`, `check:tokens`, `check:motion-qa`, `vitest`, `build:all`).
  * **Stop & Test:** Full Desktop (`1440px`) + Mobile (`390px`) tour from `/` -> `/projects` -> `/studio/:id` -> `.mp4` & `project.json` export, then tag **`v1.0`** on `miracles2motion/M2M-Studios`!

* **Milestone 8 (Optional Post-MVP Expansion) — Vision-Guided `.glb` 3D Product Studio ("The AirPods Engine"):**
  * **Build:** `inspectGlbAsset.ts` (`25 KB` 4-angle WebP turnaround + sub-mesh/clip JSON manifest), `PartHinge`, `ExplodeParts`, and deterministic `AnimationMixer.setTime(t)` scrubbing.
