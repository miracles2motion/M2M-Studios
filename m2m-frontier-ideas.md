# M2M Studio — 100 Frontier Ideas

**Priority user (locked):** professional motion designers and agencies first, then AI-first creators, then casual users.

**Fidelity contract (used by every recreation idea).** A film "matches a reference" only when, on the exported 1080p render compared frame-by-frame at identical timestamps: per-frame SSIM ≥ 0.90 AND CLIP-similarity ≥ 0.85, held for ≥ 90% of frames; LPIPS breaks ties. Any idea that cannot be scored this way is marked RESEARCH and may not claim fidelity.

**Scoring.** Priority = (Impact × 2) + Feasibility + Leverage, +1 when Effort is S, −1 when Effort is L. Ties break toward the idea that unlocks more other ideas.

**Status.** ENGINE-READY = the shipped evaluator/export pipeline can carry it. NEEDS ENGINE WORK = new runtime surface required. RESEARCH = unproven approach.

**Audit note.** This list was checked against `public/llms-full.txt`, `public/docs/m2m-capability-map.md`, `REMAINING-WORK.md` and `src/ai/*`. Where an idea already exists in substance it is labelled UPGRADE and names the module it extends. Four items were reframed after audit (nested components, splat backdrops, Rapier physics bake, brand extraction) and three were replaced for determinism or runtime risk.

---

### #1 · Variable Font Axis Animator
**Type:** NEW · **Area:** Typography and vector illustration · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 19
- **Problem:** Kinetic type animates position, opacity and scale, while the font's own design axes sit unused.
- **Idea:** Registered axes (wght, wdth, slnt, GRAD) become numeric channels on any text layer, keyframeable and beat-mappable so weight can punch on a stressed syllable. Fonts without axes fall back to a static bold/italic instance through the same channel, so authored films keep decoding.
- **Frontier:** AE needs per-axis expression scripting, Figma cannot animate axes at all, Rive needs hand-built state machines.
- **Scores:** Impact 5 / Feasibility 4 / Leverage 4
- **Risk:** Font licence must permit embedding; fallback instance must not shift layout.
- **Verify:** Export 5s at three axis values; rendered stem weight within 0.5% pixel delta of the spec render.
- **Rank why:** Cheapest visible jump in typographic quality, and every kinetic-type and brand-DNA idea inherits it.

### #2 · Reference Fidelity Scoreboard
**Type:** TOOLING · **Area:** Reference-to-film · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 19
- **Problem:** "It looks like the reference" is a vibe, so recreation work cannot be sold or accepted.
- **Idea:** Score every exported frame against the reference at the same timestamp on SSIM, CLIP and LPIPS, roll up to per-scene and whole-film cards with a worst-10-frames drilldown. The card stores the reference hash so a score cannot drift between sessions.
- **Frontier:** Runway and CapCut publish no objective recreation metric; AE has no reference baseline at all.
- **Scores:** Impact 5 / Feasibility 4 / Leverage 5
- **Risk:** Reference licensing must be confirmed before a reference is stored with the project.
- **Verify:** Score a known-good export and a deliberately broken one; the broken one must fail and name the injected frames.
- **Rank why:** It is the measurement contract every other recreation idea depends on — without it, "pixel for pixel" is marketing.

### #3 · Builder-Critic Agent Pair
**Type:** NEW · **Area:** In-app AI agents · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 19
- **Problem:** In-app agents plan once and then defend the plan, so mediocre shots ship.
- **Idea:** A builder and a critic run on the same beat: the builder proposes, the critic scores against the brief, taste memory and fidelity card, and must name one concrete fault before the shot is presented. Divergence is capped at one retry per beat so spend stays bounded.
- **Frontier:** Competitors ship single-pass generation; none has an adversarial pair that can veto a shot.
- **Scores:** Impact 5 / Feasibility 4 / Leverage 5
- **Risk:** Loop must be capped or token cost grows per beat.
- **Verify:** 20 seeded briefs; measure how often the critic changes a shot and assert median revisions ≤ 1 per beat.
- **Rank why:** Attacks the "competent but not creative" gap directly and is the mechanism the taste and dial ideas plug into.

### #4 · MCP Film Tool Server
**Type:** NEW · **Area:** External-LLM workflow · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 18
- **Problem:** External LLMs write JSON blind, cannot query state, and return films nobody can edit.
- **Idea:** Expose the scene graph as typed MCP tools: list scenes, read layer geometry, patch a keyframe, validate, render a proxy frame. Every write passes the same schema validation and change-receipt path the in-app agent uses.
- **Frontier:** Remotion offers code rather than typed tools; no motion tool exposes an editable graph to an external model.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 5
- **Risk:** Tool surface must not expose filesystem or credentials.
- **Verify:** An external client completes read → patch → validate → render → read-back with zero schema rejections.
- **Rank why:** It converts external models from blind writers into co-directors, the cheapest fix for the external-authoring gap.

### #5 · Motion Brand DNA Kit
**Type:** NEW · **Area:** Brand kits, design systems, taste skills · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 18
- **Problem:** Brand kits carry colours and fonts but never how the brand moves, which is where agency work lives.
- **Idea:** Extend the brand kit with motion tokens: easing family, overshoot ceiling, cut rhythm, camera language and a tested forbidden list. Tokens are enforced at authoring time with fix suggestions, not only warned at export.
- **Frontier:** Canva and Figma brand kits stop at static assets; none encode easing or pacing as enforceable rules.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 5
- **Risk:** Enforcement must stay advisory for legacy projects to preserve decoding.
- **Verify:** With a kit that forbids bounce, the agent cannot commit a bounce and the receipt names the token.
- **Rank why:** Brand motion is what agencies cannot copy from a template, and both guardrails and the creativity dial consume it.

### #6 · Batch Scene Variants Generator
**Type:** NEW · **Area:** Desktop editor UX · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 18
- **Problem:** Agencies hand-build dozens of near-identical films for locales, SKUs and regions.
- **Idea:** Lock a master timeline, then fan out variants from a data table: swap copy, assets and durations while preserving keyframes, then render the batch as one queue. Variants remain children of the master, so a fix propagates.
- **Frontier:** Remotion does this only in code; Canva forces manual duplicate designs.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 5
- **Risk:** Bound fields must be explicit or variants silently diverge.
- **Verify:** 20-row table yields 20 films; shared beats frame-identical, only bound fields differ.
- **Rank why:** Highest-leverage agency workflow win available on the shipped engine with no new runtime surface.

### #7 · Whole-Film Story Architect
**Type:** NEW · **Area:** In-app AI agents · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 18
- **Problem:** In-app agents plan beat by beat, so films have shots but no story.
- **Idea:** A planning pass above the beat sheet: acts, turns and payoffs with an explicit runtime budget, written before any scene is built. The plan is editable, and the build stage refuses scenes with no mapped beat.
- **Frontier:** Descript and InShot edit existing footage; no generative motion tool plans narrative with an enforced beat map.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 5
- **Risk:** Over-planning can stall builds; needs an escape hatch for short-form work.
- **Verify:** Three briefs produce plans with acts, turns and payoffs; every built scene maps to exactly one beat.
- **Rank why:** Fixes "shots but no story" above the beat level, where every downstream agent inherits it.

### #8 · Eval Harness for LLM Films
**Type:** TOOLING · **Area:** External-LLM workflow · **Engine:** RESEARCH · **Effort:** M · **Priority:** 18
- **Problem:** Nobody can tell whether model A or B authors better films, so quality work is guesswork.
- **Idea:** Blind-score films on novelty, coherence, brand fit and pacing with rubric-anchored judges, plus the fidelity card for recreation tasks. Runs are versioned, so a prompt or model change produces a score delta instead of an opinion.
- **Frontier:** Runway and CapCut ship no public authoring benchmark; Remotion tests code, not creativity.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 5
- **Risk:** Judge bias; mitigate with blind ordering and inter-run variance checks.
- **Verify:** Score 30 seeded films; inter-run variance under 5% and a deliberately bland baseline ranks last.
- **Rank why:** Without a score, no other creativity idea can be proven; it is the measuring stick for the authoring gap.

### #9 · CLI Render/Author Pipeline
**Type:** TOOLING · **Area:** Platform: API, CLI, plugins, integrations · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 18
- **Problem:** Studios cannot put films into CI or batch jobs.
- **Idea:** A headless CLI that lints, validates, renders and diffs projects using the same evaluator as the browser, with exit codes and JSON reports. Same engine build, so a CI pass predicts an export pass.
- **Frontier:** Remotion needs React code; AE needs a licensed render box and aerender scripting.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 5
- **Risk:** Headless renderer must stay version-locked to the browser evaluator.
- **Verify:** CI job on 10 fixtures; byte-stable manifest hashes and non-zero exit on an invalid project.
- **Rank why:** Turns the studio into infrastructure for agencies and CI, and unlocks the eval harness and render verification.

### #10 · Taste-Memory Director
**Type:** NEW · **Area:** In-app AI agents · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 18
- **Problem:** Every session restarts from zero taste, so output drifts toward the model's generic average.
- **Idea:** Store approved and rejected films as structured preference records — pacing, easing, copy tone, palette discipline — and condition planning and the critic on them. Preferences are inspectable and deletable so a bad lesson can be removed.
- **Frontier:** Runway has no persistent per-user taste model; external LLMs cannot see a studio's body of work.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 5
- **Risk:** Stored preferences may encode a client's confidentiality; needs scoping per project.
- **Verify:** After 10 approvals, new plans cite at least three stored preferences; deleting one changes the plan.
- **Rank why:** Persistent taste is the only moat external LLMs cannot copy instantly, and the critic and dial both read it.

### #11 · Interactive HTML Film Export
**Type:** NEW · **Area:** Export and delivery · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 18
- **Problem:** A finished film is a dead MP4, so chapters, captions and click-through are lost.
- **Idea:** Export a self-contained page where the film plays with a scrubber, chapter markers, captions and optional branch points, all generated from the same timeline data. Analytics hooks are optional and off by default.
- **Frontier:** Rive exports interactive runtimes but not film-timeline structure; Framer exports sites, not films.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 5
- **Risk:** Payload size and font licensing inside a self-contained page.
- **Verify:** Exported page plays offline with zero network calls; chapter jumps land within one frame.
- **Rank why:** Escapes the MP4 dead-end and unlocks remix chains and branded review rooms.

### #12 · Creative Brief Packet Compiler
**Type:** TOOLING · **Area:** External-LLM workflow · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 18
- **Problem:** External LLMs guess the studio's constraints and return films that fail validation.
- **Idea:** One command emits a packet: scene schema, brand tokens, available components, forbidden clichés, reference assets and a worked example, sized to the model's context window.
- **Frontier:** Remotion documentation is generic; no tool ships a per-project constraint packet.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 4
- **Risk:** Packet must be regenerated when the schema version changes.
- **Verify:** Three LLMs author from the packet; at least 90% of outputs pass schema validation first try.
- **Rank why:** Cheapest measurable gain in external-LLM output quality, because every packet can be tested.

### #13 · Divergence-Forcing Prompt Harness
**Type:** NEW · **Area:** External-LLM workflow · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 18
- **Problem:** Models converge on the same safe idea, which is exactly why external output feels generic.
- **Idea:** Force five unlike concepts before a build is allowed, reject near-duplicates with a similarity check, and pick blind so authorship is hidden from the chooser. The chosen rationale is stored with the film.
- **Frontier:** No shipped prompt tool measures inter-concept similarity.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 4
- **Risk:** Similarity threshold must be tuned or good ideas get rejected.
- **Verify:** Ten runs; mean pairwise concept similarity under 0.45 with at least four candidates surviving.
- **Rank why:** Attacks sameness at the prompt boundary for almost no engine cost.

### #14 · Motion-Curve Style Transfer
**Type:** NEW · **Area:** Motion engine and effects · **Engine:** RESEARCH · **Effort:** M · **Priority:** 18 · **MOONSHOT**
- **Problem:** Reference videos carry a movement signature that palette extraction ignores.
- **Idea:** Track object trajectories in the reference, fit easing families and stagger patterns, then emit them as editable curves on the user's own objects — rhythm, not assets. Output is keyframes, so the evaluator is untouched.
- **Frontier:** Runway regenerates pixels; AE cannot extract curves from footage.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 5
- **Risk:** Occlusion and cuts break track fitting; needs a confidence score per curve.
- **Verify:** Apply to a synthetic reference with known curves; recovered control points within 8% error.
- **Rank why:** Rhythm is the part of a reference nobody can copy today, and it ports straight onto the user's own objects.

### #15 · Anti-Generic Creativity Dial
**Type:** NEW · **Area:** In-app AI agents · **Engine:** RESEARCH · **Effort:** M · **Priority:** 18
- **Problem:** Agents optimise for safe, and safe is the definition of slop.
- **Idea:** Four dials — surprise, restraint, humour, density — that shift planning priors rather than sampling temperature, changing beat structure, prop choice and copy register. Each setting shows an expected-effect note so users know what they are buying.
- **Frontier:** No competitor exposes creativity as a structured prior, only temperature.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 5
- **Risk:** Risk of novelty for its own sake; needs the critic and brand tokens as guardrails.
- **Verify:** Sweep the surprise dial and assert measurable beat-structure divergence at equal quality scores.
- **Rank why:** Turns "be creative" into an inspectable prior, the clearest structural answer to the in-app creativity gap.

### #16 · Instant Preview Proxy Degrade
**Type:** UPGRADE (motion evaluator) · **Area:** Performance, accessibility, trust · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 18
- **Problem:** Complex scenes stutter while scrubbing, so direct manipulation feels broken.
- **Idea:** During scrub, drop shadow samples, effect iterations and particle counts against a measured frame-time budget and restore full fidelity on pause. The degraded frame can never be exported.
- **Frontier:** AE drops resolution manually; Rive cannot degrade per effect; nothing restores losslessly.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 4
- **Risk:** Degradation must never leak into export or thumbnails.
- **Verify:** Scrub a heavy scene at a 60fps target; p95 frame time under 16ms and pause renders full quality.
- **Rank why:** Scrub quality is felt every session, and the fix is small, local and reversible.

### #17 · Open Motion Preset Commons
**Type:** TOOLING · **Area:** Growth, community, marketplace · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 18
- **Problem:** Every studio rebuilds the same 40 easing and transition presets in private.
- **Idea:** Publish presets as versioned, credited, licence-tagged files that install into the existing preset system with preview and provenance. Forks keep attribution and can be pinned.
- **Frontier:** AE preset packs are unversioned binaries; Jitter has no preset economy.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 4
- **Risk:** Moderation and licence accuracy for community submissions.
- **Verify:** Install a preset from the commons; provenance appears in asset lineage and export is unchanged.
- **Rank why:** Cheap to ship and it compounds, because every studio that publishes improves everyone's starting point.

### #18 · Live Remixable Hero
**Type:** NEW · **Area:** Landing page · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 17
- **Problem:** A hero video proves playback, not that the visitor can edit.
- **Idea:** The hero is a real project: three sliders (pace, density, palette) re-time and re-colour the same film live, and one click carries that exact state into a new project.
- **Frontier:** Jitter and Framer show loops; none hand over the editable file behind the demo.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 3
- **Risk:** Must stay under a strict first-paint budget on mobile.
- **Verify:** Slider changes render in under 100ms; the handoff project opens with identical state.
- **Rank why:** Highest-impact marketing surface needing no new engine work, and it proves editability before signup.

### #19 · Semantic Object Dragging
**Type:** NEW · **Area:** Stage and direct manipulation · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 17
- **Problem:** Dragging a character moves one layer while its shadow, label and followers stay behind.
- **Idea:** Stored dependency semantics: dragging an object moves its declared dependents with a visible tether, and each dependent can be unlinked individually. Dependencies live in the project rather than being inferred per drag.
- **Frontier:** Figma has component instances but no dependent-object graph on stage; AE needs manual parenting.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 4
- **Risk:** Cycles in the dependency graph must be rejected at authoring time.
- **Verify:** Drag a configured object; dependents translate by the same delta, unlink stops them.
- **Rank why:** Makes the stage feel authored rather than layered, and the dependency graph feeds rigs and parallax.

### #20 · Import AE/Figma Project Harvest
**Type:** NEW · **Area:** Onboarding and first-film success · **Engine:** RESEARCH · **Effort:** M · **Priority:** 17
- **Problem:** Agencies will not migrate if it means rebuilding forty existing films.
- **Idea:** Parse AE and Figma files into editable scenes — layers, text styles, masks, keyframes, easing — mapping unsupported features to explicit placeholders instead of silently baking. Each import reports a coverage score.
- **Frontier:** No browser motion tool imports AE keyframes with easing fidelity.
- **Scores:** Impact 5 / Feasibility 2 / Leverage 5
- **Risk:** AE file formats change; extractor needs a versioned adapter.
- **Verify:** Five real files; text, geometry and easing within tolerance, with every loss listed.
- **Rank why:** Removes the migration excuse that blocks agencies, and the coverage report keeps the loss honest.

### #21 · Interactive Reference-Remix Demo
**Type:** NEW · **Area:** Landing page · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 17
- **Problem:** The core promise — reference in, editable film out — is invisible before signup.
- **Idea:** Drop a reference clip on the landing page and get a low-resolution editable approximation with the fidelity card attached and a plain "reconstruction, not a copy" statement. Server queue with a hard time budget caps cost.
- **Frontier:** Runway transforms pixels; none returns an editable graph you can open.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 4
- **Risk:** Abuse and compute cost; needs upload limits and queue caps.
- **Verify:** 20 public references; a project opens with at least three editable layers and a scored card.

### #22 · Versioned Template Contracts
**Type:** NEW · **Area:** Projects hub, templates, library · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 17
- **Problem:** Templates are frozen screenshots; agencies need parameters and protected brand zones.
- **Idea:** Templates declare exposed parameters (copy, colours, counts) and locked zones (logo, legal) plus a version. Updates notify forks and show a diff before applying.
- **Frontier:** Canva templates have no contract; Figma library updates have no motion awareness.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 4
- **Risk:** Parameter names are a public API once published.
- **Verify:** Update a template; forks see a diff, locked zones remain, unlocked values migrate.

### #23 · Skill-Calibrated First Project
**Type:** NEW · **Area:** Onboarding and first-film success · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 17
- **Problem:** A pro and a first-timer get the same tour, so one is bored and the other is lost.
- **Idea:** A three-minute real task scores speed, precision and vocabulary, then sets panel density, shortcut profile, agent autonomy and template depth. The route can be changed later without losing work.
- **Frontier:** Figma and Canva ship one linear onboarding for everyone.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 3
- **Risk:** Misclassification must be visible and reversible.
- **Verify:** Two personas finish the task and get different panel sets; both complete a film.

### #24 · Branchable AI Command Bar
**Type:** NEW · **Area:** Desktop editor UX · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 17
- **Problem:** Agent edits are all-or-nothing, so users accept or undo instead of comparing.
- **Idea:** A command bar that returns two or three candidate edits as branches with thumbnails, diffable scene trees and cost estimates; keeping one merges it into the main timeline and keeps the rest as history. One expansion per command.
- **Frontier:** Runway returns one result per prompt; no editor compares agent branches structurally.
- **Scores:** Impact 5 / Feasibility 2 / Leverage 5
- **Risk:** Branch storage grows; needs pruning and a hard cap.
- **Verify:** One command yields at least two branches; keeping one leaves no orphan layers and undo restores the prior tree.

### #25 · Script-to-Timeline Alignment
**Type:** NEW · **Area:** Timeline, beats, choreography · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 17
- **Problem:** Rewriting the voiceover means re-timing every visual by hand.
- **Idea:** The transcript becomes the timing source: edit words and dependent visuals re-anchor to word timings with holds and trims instead of drifting out of sync. Built on existing word-timing output; changed beats are highlighted for review.
- **Frontier:** Descript re-times speech to video; nothing re-times motion graphics to edited speech.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 4
- **Risk:** Aggressive re-timing can break designed holds; needs a review pass.
- **Verify:** Delete eight words; captions and beats re-anchor within one frame of the new word timings.

### #26 · 2.5D Parallax Camera Rig
**Type:** NEW · **Area:** 3D, camera, shaders, rigs · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 17
- **Problem:** Flat vector scenes cannot take a cinematic camera move without being rebuilt in 3D.
- **Idea:** Assign depth bands to existing 2D layers and drive a virtual camera with parallax, fog and focal length, previewed on stage. The camera is authored in 2D units so the same scene still exports through the flat evaluator when the move is disabled.
- **Frontier:** Spline needs real geometry; AE needs manual 3D layer separation and camera setup per shot.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 4
- **Risk:** Depth assignment is manual per layer; needs a suggested default from layer order.
- **Verify:** A three-band scene with a 20° orbit shows measurable separation, and disabling the move returns a frame-identical flat render.

### #27 · Video-to-Scene Decomposition
**Type:** NEW · **Area:** Reference-to-film · **Engine:** RESEARCH · **Effort:** M · **Priority:** 17 · **MOONSHOT**
- **Problem:** Reference recreation currently starts from a blank stage, so users rebuild what already exists.
- **Idea:** Parse a reference into cut boundaries, tracked objects, on-screen text and camera motion, emit a layered scene skeleton with a confidence score per element, and leave every layer editable. Unreadable regions stay as traced placeholders rather than generated pixels.
- **Frontier:** Runway converts to pixels; nothing emits an editable graph from footage.
- **Scores:** Impact 5 / Feasibility 2 / Leverage 5
- **Risk:** Licensing and likeness; block protected marks from being reconstructed.
- **Verify:** Ten references; at least three editable layers each, and the fidelity card records the skeleton score.

### #28 · Motion Curve Reverse-Engineering
**Type:** NEW · **Area:** Reference-to-film · **Engine:** RESEARCH · **Effort:** M · **Priority:** 17
- **Problem:** Even a good layout rebuild misses the timing that made the reference feel right.
- **Idea:** Track elements across a shot, fit position and scale over time, and output editable keyframes with the closest easing family plus a residual error. Where tracking fails, the shot is flagged instead of guessed.
- **Frontier:** AE cannot derive curves from footage; Runway replaces the footage entirely.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 4
- **Risk:** Depends on tracking quality; needs explicit confidence per curve.
- **Verify:** Synthetic reference with known easing; recovered curves within 8% error and the residual is reported.

### #29 · Editable Phoneme Lip-Sync
**Type:** NEW · **Area:** Audio, music, voiceover · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 17
- **Problem:** Lip-sync is either baked video or a dozen hand-drawn mouth states.
- **Idea:** Derive visemes from the voice track and drive a swappable mouth rig as editable shapes with per-phoneme timing the user can nudge. Re-recording the line re-syncs automatically because the rig is keyed to phonemes, not frames.
- **Frontier:** Descript bakes video; Rive has no audio-driven rigs.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 4
- **Risk:** Rig must expose a fixed viseme set or every character needs custom work.
- **Verify:** Swap the audio for a longer take; mouth shapes re-time without manual keys and stay within two frames.

### #30 · Counterfactual Shot Generator
**Type:** NEW · **Area:** In-app AI agents · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 17
- **Problem:** One generated take anchors the whole film, so users never see what they gave up.
- **Idea:** Produce three structurally different takes per shot — different framing logic, different reveal order, different energy — and rank them by novelty under brand tokens. The unchosen takes remain as branches for later.
- **Frontier:** Runway varies a prompt; it does not vary composition strategy.
- **Scores:** Impact 5 / Feasibility 3 / Leverage 4
- **Risk:** Three takes triple generation cost; needs a per-project budget.
- **Verify:** Shot batches return three takes that differ in layer structure, not only colour or timing.

### #31 · Inspectable Agent Reasoning
**Type:** NEW · **Area:** In-app AI agents · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 17
- **Problem:** Agent edits arrive with no visible plan, so users cannot correct the reasoning, only the output.
- **Idea:** Show the plan, the alternatives considered and why each was rejected, attached to the change receipt and the timeline. Any plan step can be vetoed before it executes, and the veto is remembered for that project.
- **Frontier:** Descript shows transcripts, not decisions; no agent surface exposes rejected options.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 4
- **Risk:** Rationale can be post-hoc; label it as a summary, not a guarantee.
- **Verify:** A vetoed step does not execute, and its receipt records the veto reason.

### #32 · Client-Safe Brand Guardrails
**Type:** UPGRADE (brand kit + copy lint) · **Area:** Brand kits, design systems, taste skills · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 17
- **Problem:** Off-palette colours and off-voice copy reach the client because checks happen after export.
- **Idea:** Evaluate brand rules continuously against the live scene and block committing a layer that violates a hard rule, while offering a one-click compliant substitute. Soft rules warn and are logged in the receipt.
- **Frontier:** Canva warns at export; Figma has no motion or copy-aware brand enforcement.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 4
- **Risk:** Over-blocking stalls work; hard rules must be explicitly opted into per project.
- **Verify:** A hard-rule violation cannot be committed; the substitute passes the same check.

### #33 · Smart Multiformat Export
**Type:** UPGRADE (Flight export) · **Area:** Export and delivery · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 17
- **Problem:** One master ratio forces hand-reframing for vertical, square and captioned cuts.
- **Idea:** Reframe rules per layer — anchored, mirrored, reflowed, rescaled — compile into additional export profiles, each with its own safe-zone check and caption layout. One render queue, several masters.
- **Frontier:** CapCut reframes video; nothing reframes layered motion graphics with element-level rules.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 4
- **Risk:** Reflow can break designed compositions; needs per-profile review frames.
- **Verify:** One project exports 16:9, 1:1, 9:16 with zero clipped text and matching beat timings.

### #34 · Frame-Level Approval Receipts
**Type:** NEW · **Area:** Collaboration, review, versioning · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 17
- **Problem:** "Approved" arrives by email with no record of which cut was seen.
- **Idea:** Extend read-only watch links so a reviewer signs off a specific frame range with a timestamped receipt containing the render hash and version. Sign-off is per scene, so a later change invalidates only the affected receipts.
- **Frontier:** Frame.io tracks comments; it does not bind approval to a render hash.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 4
- **Risk:** Owner-gated: comments and branching are an owner decision in `REMAINING-WORK.md` R7.2.
- **Verify:** Approve a range, change one scene, and assert only that scene's receipt is invalidated.

### #35 · Public REST/GraphQL API
**Type:** NEW · **Area:** Platform: API, CLI, plugins, integrations · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 17
- **Problem:** Studios cannot wire M2M into their own tools without screen-scraping.
- **Idea:** A typed API over projects, assets, scenes and renders with the same schema validation the editor uses, plus signed webhooks on job completion. Read-heavy by default; writes require an explicit scope.
- **Frontier:** Remotion is a library, not a service; AE has no headless API.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 5
- **Risk:** Auth model and rate limits must land before any public launch.
- **Verify:** A client reads a project, patches one bound value, renders, and receives a matching webhook.

### #36 · Spreadsheet-to-Variants API
**Type:** NEW · **Area:** Platform: API, CLI, plugins, integrations · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 17
- **Problem:** Personalised film campaigns are built by hand, one row at a time.
- **Idea:** Accept a table of rows and a locked master, then build and render one static film per row with per-row validation and a failure report. Unlike a live data binding, output is a fixed project, so rendering stays deterministic.
- **Frontier:** Remotion requires code; Canva has no variant pipeline.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 5
- **Risk:** Cost scales linearly; needs quota and preview-frame mode.
- **Verify:** 500 rows produce 500 projects with a report naming every rejected row and reason.

### #37 · Brand Kit Wizard from Any Source
**Type:** UPGRADE (taste extractor + brand kit) · **Area:** Onboarding and first-film success · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 16
- **Problem:** Setting up a brand kit is manual even though the studio already extracts taste from media.
- **Idea:** Point at a site, PDF or existing film and get a proposed kit — palette, type pairing, motion temperament — shown as a reviewable diff before it is committed. Nothing is applied silently, which keeps existing projects decodable.
- **Frontier:** Framer reads a site's colours; none proposes motion temperament with a review step.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 4
- **Risk:** Extracted fonts may be unlicensed; the wizard must substitute or flag.
- **Verify:** Run on five real brands; every proposed token is accepted or edited, none applied unconfirmed.

### #38 · Nested Scene Deep-Edit
**Type:** UPGRADE (nested components) · **Area:** Desktop editor UX · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 16
- **Problem:** Nested scenes exist, but changing a shared scene means leaving context.
- **Idea:** Edit inside a nested scene in place, with a breadcrumb stack, isolated selection and inherited timing shown in the parent's frames. Changes ripple to instances, and any instance can opt out with an override.
- **Frontier:** AE opens precomps in a separate tab; Rive nests without in-place editing and inheritance display.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 4
- **Risk:** Overrides must not fracture the saved-project schema.
- **Verify:** Edit a nested scene; all instances update, and one override stays local after reload.

### #39 · Shoot-to-Scene Capture
**Type:** NEW · **Area:** Mobile and tablet editor · **Engine:** RESEARCH · **Effort:** M · **Priority:** 16 · **MOONSHOT**
- **Problem:** A physical setup cannot become a motion scene without a designer rebuilding it.
- **Idea:** Film a scene on a phone, recover planes and perspective, and generate an editable layered stage with correct camera angle and lighting direction. Photos become textures and shapes, not generated screens.
- **Frontier:** Runway generates new video; Spline needs manual modelling.
- **Scores:** Impact 5 / Feasibility 2 / Leverage 4
- **Risk:** Heavy on-device compute; likely server-assisted, which needs an upload policy.
- **Verify:** Ten captures; stage geometry within 5% of measured dimensions, layers editable.

### #40 · Energy Curve Lane
**Type:** NEW · **Area:** Timeline, beats, choreography · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 16
- **Problem:** Flat stretches are invisible until playback, so pacing problems ship.
- **Idea:** Draw the intended energy curve above the timeline, overlay measured motion and cut density, and flag where the two diverge beyond a threshold. Pacing edits can be made by dragging the curve, with beats re-suggested.
- **Frontier:** CapCut shows a waveform; no editor compares intended pacing with delivered pacing.
- **Scores:** Impact 4 / Feasibility 5 / Leverage 3
- **Risk:** The measure of energy must be stable across styles or it nags.
- **Verify:** A deliberately flat section is flagged, and dragging the curve raises measured energy accordingly.

### #41 · Narrative Beat-Sheet Lane
**Type:** NEW · **Area:** Timeline, beats, choreography · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 16
- **Problem:** Acts, turns and payoffs live in a separate document, so the edit drifts from the story.
- **Idea:** A lane above the timeline holds story beats independent of scene boundaries; each scene declares which beat it serves, and the lane warns when a beat has no time budget or two scenes claim it.
- **Frontier:** Remotion has no narrative layer; Descript works on transcripts, not structure.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 4
- **Risk:** Duplicates the agent's plan unless both read the same beat model.
- **Verify:** Re-plan the lane and assert every scene still maps to exactly one beat after reload.

### #42 · Expression-Driven Rig Library
**Type:** UPGRADE (rig library) · **Area:** Motion engine and effects · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 16
- **Problem:** Rigs are stamped geometry, so characters cannot follow a target or inherit follow-through.
- **Idea:** Add behaviour presets on top of shipped rigs: look-at, follow-through, weight shift, breathing, each parameterised and overridable. Behaviours compile to keyframes at bake time so export stays deterministic.
- **Frontier:** Rive needs state machines per rig; AE needs expression authoring.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 4
- **Risk:** Baked keyframes must remain editable or the upgrade becomes a black box.
- **Verify:** A look-at rig tracks a moving target across 5s and bakes to editable keys on every frame.

### #43 · Visual Shader Graph
**Type:** NEW · **Area:** 3D, camera, shaders, rigs · **Engine:** NEEDS ENGINE WORK · **Effort:** L · **Priority:** 16 · **MOONSHOT**
- **Problem:** ShaderStage presets cover common looks, but anything custom means code.
- **Idea:** A node graph for shader authoring with live stage preview, compiled to the same GPU material path the presets use, and serialised as a typed graph rather than free text. Graphs are versioned and shareable as presets.
- **Frontier:** Spline offers material presets; AE needs plugins; nobody exposes a node graph in a browser motion tool.
- **Scores:** Impact 5 / Feasibility 2 / Leverage 5
- **Risk:** Compilation and mobile GPU limits; needs a validated subset.
- **Verify:** Build a two-node graph, preview it live, and reproduce identical output after reload.

### #44 · Audio-Visual Beat Reconstruction
**Type:** NEW · **Area:** Reference-to-film · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 16
- **Problem:** Rebuilt scenes land on the wrong frames because the reference's rhythm is never measured.
- **Idea:** Detect musical hits, speech pauses and visual cuts, then map them onto the timeline as beats so a reconstruction inherits the reference's rhythm before any visual work begins.
- **Frontier:** Descript aligns speech; it does not align motion graphics to a reference's audio-visual rhythm.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 4
- **Risk:** Music licensing for extracted audio; store analysis, not samples.
- **Verify:** Compare detected beats with a hand-annotated reference; at least 85% within two frames.

### #45 · Iterative Fidelity Repair Loop
**Type:** TOOLING · **Area:** Reference-to-film · **Engine:** RESEARCH · **Effort:** L · **Priority:** 16 · **MOONSHOT**
- **Problem:** Fidelity scores tell you where you failed but not how to fix it.
- **Idea:** Use the scoreboard's worst frames to propose targeted repairs — nudge position, retime a cut, change a size — and present them as a batch diff the user approves. Only deterministic scene edits are proposed; nothing is regenerated as pixels.
- **Frontier:** Runway regenerates; it cannot propose an editable correction.
- **Scores:** Impact 5 / Feasibility 2 / Leverage 5
- **Risk:** Optimising SSIM can produce ugly but high-scoring frames; pair with a perceptual judge.
- **Verify:** Repair a reference mismatch and assert the card improves without any layer count change.

### #46 · Continuity Checker
**Type:** NEW · **Area:** In-app AI agents · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 16
- **Problem:** Off-brand colours, tiny type and mistimed reveals are caught after the client sees them.
- **Idea:** A pre-export pass that checks every beat against continuity rules: palette drift, type scale, character state, caption timing and safe zones, and reports a fixable list rather than a score.
- **Frontier:** Figma lints design tokens, not motion continuity across scenes.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 4
- **Risk:** Rule sets must be per-project or agencies will disable it.
- **Verify:** Inject five known continuity faults; all five are reported with a locatable frame.

### #47 · Diffable Film Spec
**Type:** NEW · **Area:** External-LLM workflow · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 16
- **Problem:** A film cannot be reviewed like code, so external changes are opaque.
- **Idea:** Store the project as a stable, human-readable spec with deterministic ordering so diffs are meaningful, and let an external model propose a patch that renders as a reviewable diff before it is applied.
- **Frontier:** Remotion projects diff as source code with no scene-level semantics.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 4
- **Risk:** Stable ordering must not churn on every save or diffs become noise.
- **Verify:** Two saves with one change produce a one-hunk diff naming the changed layer and property.

### #48 · Automatic Cutdown Editor
**Type:** NEW · **Area:** Export and delivery · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 16
- **Problem:** Every campaign needs 60, 30, 15 and 6 second cuts, built by hand.
- **Idea:** Derive cutdowns that keep the hook, the turn and the end card, compress the middle, and re-time beats proportionally with an option to preserve chosen shots at full length. Each cut is reviewed as a diff against the master.
- **Frontier:** Descript trims transcripts; nothing derives beat-preserving motion cutdowns.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 4
- **Risk:** Compression can destroy a designed reveal; needs explicit pinning.
- **Verify:** Produce four cuts; all retain the hook and end card, with beat timings within 5%.

### #49 · White-Label Screening Rooms
**Type:** NEW · **Area:** Growth, community, marketplace · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 16
- **Problem:** Agencies send clients to a generic link that carries none of their brand.
- **Idea:** Branded review portals with agency logo, palette, scoped assets and an approval trail, hosted from the existing share worker. Client-facing pages carry no M2M chrome.
- **Frontier:** Framer makes sites, not film review rooms; Frame.io has no authoring side.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 4
- **Risk:** Depends on the approval receipt contract (#34) and owner sign-off on review features.
- **Verify:** A portal renders with agency branding only, and approvals appear in the receipt log.

### #50 · Remake-One-Video Onboarding
**Type:** NEW · **Area:** Onboarding and first-film success · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Tutorials teach panels; they do not produce a film the user actually wants.
- **Idea:** The first project is a guided remake of a video the user chooses: the agent decomposes it, the user rebuilds three beats with hints, and the fidelity card shows improvement as a score. Success is a finished film, not a completed tour.
- **Frontier:** CapCut teaches by template cloning with no fidelity feedback; Figma has no equivalent.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Depends on decomposition (#27) and the scoreboard (#2); ship after both.
- **Verify:** A new user finishes three beats and sees a rising fidelity score without asking for help.

### #51 · Semantic Shot Library
**Type:** UPGRADE (shot recipes + layout macros) · **Area:** Projects hub, templates, library · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Shot recipes are indexed by name, so finding "the nervous one" means remembering a label.
- **Idea:** Index every shot by tags the engine can verify — energy, pacing, subject action, camera behaviour — and let users search in plain language. Results show a live mini-render instead of a thumbnail.
- **Frontier:** Jitter has no searchable shot vocabulary; AE has no library semantics at all.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Tags must be derived from scene data, not author mood, or search rots.
- **Verify:** Ten queries return relevant shots in the top three, judged by two designers blind.

### #52 · Forkable Client Project Rooms
**Type:** NEW · **Area:** Projects hub, templates, library · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Client libraries, approvals and asset rights live in email threads and shared drives.
- **Idea:** A room per client: isolated asset library, rights metadata, approval state and a project list, all inheriting from the studio workspace. Assets cannot leak between rooms unless explicitly promoted.
- **Frontier:** Canva has brand kits but no per-client isolation or rights tracking.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Owner-gated: cloud sync and accounts are decisions in `REMAINING-WORK.md` R7.3.
- **Verify:** Promote an asset between rooms and assert an audit entry plus visible rights metadata.

### #53 · Remix Provenance Chain
**Type:** NEW · **Area:** Projects hub, templates, library · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 15
- **Problem:** Reused work loses credit and licence information after two hops.
- **Idea:** Every reuse records parent project, licence, author and transforms, stored alongside the project so it survives export and import. A licence conflict is surfaced before the film is shared.
- **Frontier:** Canva licenses assets but not derivative chains; Figma has no licence model.
- **Scores:** Impact 3 / Feasibility 4 / Leverage 4
- **Risk:** Chain size grows; needs compaction without losing legal record.
- **Verify:** Three-hop reuse reports all ancestors and flags a non-transferable licence.

### #54 · Motion Adjustment Layers
**Type:** NEW · **Area:** Desktop editor UX · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Applying one look to a group means baking or duplicating it per layer.
- **Idea:** A layer that modifies everything beneath it: effects, timing nudges, colour, stagger — all non-destructive and re-orderable. Groups can opt out per property.
- **Frontier:** AE has adjustment layers but no timing or stagger modifiers.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Timing modifiers can break designed keyframes; needs a preview diff.
- **Verify:** A stagger modifier shifts six children and toggling it off restores exact original keys.

### #55 · Storyboard Rail Sync
**Type:** UPGRADE (implementation plan) · **Area:** Desktop editor UX · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 15
- **Problem:** Plans and timelines live in separate views, so reordering shots means two edits.
- **Idea:** A storyboard rail that mirrors the timeline one-to-one; dragging a card reorders scenes, timing and beat mapping together, with a confirmation diff for anything destructive.
- **Frontier:** Canva storyboards are static; AE has no plan view at all.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 3
- **Risk:** Reordering must not silently reflow nested scenes.
- **Verify:** Drag card 4 to position 2; scene order, timings and beat mapping all match the rail.

### #56 · Thumb Timeline with Haptics
**Type:** NEW · **Area:** Mobile and tablet editor · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Timeline editing on a phone needs two hands and a steady grip.
- **Idea:** A one-thumb scrub strip where beats register as haptic ticks, velocity controls zoom, and lifting the thumb previews the frame under it. Precision work expands to a second-hand mode automatically.
- **Frontier:** CapCut mobile needs two hands for precise trims; nobody haptics beats.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 3
- **Risk:** Haptics unavailable on many devices; needs a visual fallback.
- **Verify:** Land 5 cuts within one beat on a phone using only one thumb.

### #57 · Pencil-Native Stage Input
**Type:** NEW · **Area:** Mobile and tablet editor · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Tablet users draw with a pen and then fight sliders to shape the motion.
- **Idea:** Pressure and tilt drive stroke width and taper, while a pen drag on an object's motion path sculpts its easing curve directly, with the numeric curve updating live.
- **Frontier:** Rive has curve editing but not on-stage pen sculpting; Procreate has no motion graphs.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Pen input quality varies; needs smoothing without losing intent.
- **Verify:** A pen-drawn taper reproduces the intended width profile within 3% at three altitudes.

### #58 · Voice-Directed Shot Edits
**Type:** NEW · **Area:** Mobile and tablet editor · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Typing a precise instruction on a phone is slower than saying it.
- **Idea:** Speak an edit ("make the logo land on the beat, slightly bigger"), get a preview card with the interpreted change and accept or correct. Ambiguous commands ask one clarifying question, never a menu.
- **Frontier:** CapCut has voice captions, not voice-controlled editing.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Misinterpretation risk; every command must preview before applying.
- **Verify:** 20 spoken commands produce the intended edit at least 15 times, with previews always shown.

### #59 · Playable Physics Authoring
**Type:** UPGRADE (Rapier pre-bake) · **Area:** Stage and direct manipulation · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Physics ships as a bake, but users cannot play with it on stage to find the take they want.
- **Idea:** A playground mode where objects can be thrown, stacked and collided with in real time; the take that looks right is baked through the existing Rapier path into editable keyframes. Play never touches the evaluator, only the bake.
- **Frontier:** Rive needs hand-authored constraints; AE physics needs third-party plugins.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Playground determinism must be seeded so a bake is reproducible.
- **Verify:** The same seed replays the same bake twice, byte-identical keyframe values.

### #60 · Direct-Manipulation Easing Handles
**Type:** NEW · **Area:** Stage and direct manipulation · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Easing is edited in a graph far from the object it affects.
- **Idea:** On-stage curve handles appear on the selected object's motion path, with snap presets and a live ghost showing the resulting travel. Numeric values stay in the inspector and update both ways.
- **Frontier:** Rive edits curves in a panel; the stage stays read-only.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 3
- **Risk:** Handle hit-targets must not steal drags from object selection.
- **Verify:** Dragging a handle changes the curve value and the ghost path matches the rendered motion.

### #61 · On-Canvas Motion Trails
**Type:** NEW · **Area:** Stage and direct manipulation · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Timing errors are invisible until playback, so animators scrub the same two seconds repeatedly.
- **Idea:** Onion-skin ghosts, velocity ribbons and spacing dots drawn over the stage for the selected object, toggleable and filtered by time window. Purely an overlay; it never alters the scene.
- **Frontier:** AE has onion skinning for footage only; Figma has none.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 3
- **Risk:** Overlay cost on heavy scenes; must degrade with the preview proxy.
- **Verify:** Spacing dots match computed positions at five sampled frames within one pixel.

### #62 · Puppet Handle Rigging
**Type:** NEW · **Area:** Stage and direct manipulation · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Illustrated characters cannot bend because vector limbs have no bones.
- **Idea:** Drop handles on a drawing, drag to pose, and bake the pose into editable keyframes with automatic weight falloff. Rigs are saved per character and reused.
- **Frontier:** AE needs the Puppet tool plus manual pins; Rive needs pre-rigged art.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Bad falloff can tear artwork; needs a distort preview and undo.
- **Verify:** Pose a limb to three angles; the outline stays closed and keys remain editable.

### #63 · Crowd & Particle Directors
**Type:** NEW · **Area:** Motion engine and effects · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Particles exist as swarms, but scenes of reacting people or traffic still need manual placement.
- **Idea:** Director controls for flocking, avoidance, attraction and reaction to on-screen events, with agents drawn from the user's own vector library rather than generated art.
- **Frontier:** AE needs plugins; Spline has no agent behaviour authoring.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Cost grows with agent count; needs a hard cap per scene.
- **Verify:** 200 agents reach a target formation within 3s with no overlap artefacts in export.

### #64 · Transition Grammar Engine
**Type:** NEW · **Area:** Motion engine and effects · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Transitions are chosen by taste per cut, so a film's transitions contradict each other.
- **Idea:** Transitions are described by grammar — energy, direction, occlusion type, subject continuity — and the engine picks the family consistent with the neighbouring cuts, with manual override.
- **Frontier:** Jitter ships preset transitions with no grammar; AE requires per-cut design.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** A grammar can become monotonous; needs deliberate variation rules.
- **Verify:** Ten cuts produce no repeated transition family more than twice in a row.

### #65 · Retime-Safe Motion Blur
**Type:** FIX · **Area:** Motion engine and effects · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Changing timing leaves motion blur aimed at the old path, so fast moves smear wrongly.
- **Idea:** Blur samples are derived from the evaluated path at the current time, so retiming, easing edits and keyframe moves recompute blur instead of baking stale values.
- **Frontier:** AE requires pre-render or manual blur adjustments after retimes.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 3
- **Risk:** Cost per frame rises; needs quality tiers.
- **Verify:** Retime a blurred move 30% faster and assert blur direction matches the new velocity vector.

### #66 · Effect Stack Branching
**Type:** NEW · **Area:** Motion engine and effects · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Comparing two looks means undoing and rebuilding, so the first version is lost.
- **Idea:** Duplicate an effect stack into a named branch with its own thumbnails, compare side by side at the same frame, and promote the winner into the main stack.
- **Frontier:** AE has no effect comparison; Rive cannot branch a stack.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Branch explosion; cap per layer and auto-prune losers.
- **Verify:** Two branches render distinct frames; promotion leaves one stack with no duplicate effects.

### #67 · Reflowing Text on Paths
**Type:** NEW · **Area:** Typography and vector illustration · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Text on a moving curved path stretches, overlaps or becomes unreadable.
- **Idea:** Recompute glyph spacing per frame to keep optical density constant, with rules for which characters may compress, and a legibility guard that reduces size before allowing overlap.
- **Frontier:** AE text-on-path distorts on tight curves; Figma is static.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Per-frame spacing changes can shimmer; needs temporal smoothing.
- **Verify:** Text follows a 90° curve at speed with no glyph overlap in any sampled frame.

### #68 · Multilingual Reflow Director
**Type:** NEW · **Area:** Typography and vector illustration · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** German or Arabic copy breaks layouts sized for English, so every locale is re-authored.
- **Idea:** Detect length and script change, then re-time and re-size kinetic type within brand limits, adjusting line breaks and RTL direction automatically. Both the layout and the timing change are reported.
- **Frontier:** Canva translates copy; no motion tool reflows animated type.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** RTL and complex script shaping need a tested font set.
- **Verify:** The same film in EN/DE/AR shows no clipped or overlapped text at any frame.

### #69 · Illustration Auto-Rigging
**Type:** NEW · **Area:** 3D, camera, shaders, rigs · **Engine:** RESEARCH · **Effort:** M · **Priority:** 15
- **Problem:** Rigging is the tax on every character, and flat illustrations have no bones at all.
- **Idea:** Infer a skeleton from the drawing's silhouette and limb structure, propose joint placement with confidence, and let the user correct before any bone is created. Rigs convert to editable keyframes on bake.
- **Frontier:** AE requires manual pin placement; Rive requires pre-rigged art.
- **Scores:** Impact 4 / Feasibility 2 / Leverage 5
- **Risk:** Wrong joints are worse than none; every proposal needs review.
- **Verify:** Ten illustrations; at least seven need fewer than three joint corrections.

### #70 · Splat-Backed Set Blocks
**Type:** UPGRADE (splat backdrops) · **Area:** 3D, camera, shaders, rigs · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Splat backdrops ship as scenery, but they cannot host vector layers, lighting cues or camera paths.
- **Idea:** Treat a splat as a typed set block: layers can be anchored to recovered planes, lights and camera moves can be authored against it, and export records the splat as a raster backdrop so deterministic evaluation is unaffected.
- **Frontier:** Spline and Luma-style tools show splats; none let you author editable vector scenes inside them.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 3
- **Risk:** Anchoring accuracy depends on plane recovery quality.
- **Verify:** Anchor three labels to a splat plane and assert they stay attached through a 15° orbit.

### #71 · On-Screen Text Reconstruction
**Type:** NEW · **Area:** Reference-to-film · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Rebuilt references get the layout right but retype every word with guessed fonts.
- **Idea:** Extract wording, approximate typeface metrics, weight, tracking and entry timing, then instantiate real text layers the user can restyle. Font matching reports confidence and suggests licensed alternatives.
- **Frontier:** Descript transcribes speech, not on-screen type; Runway regenerates glyphs as pixels.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Font licensing; never embed a proprietary face without a licence flag.
- **Verify:** Rebuild ten lower-thirds; text, size and timing within 2% of the reference measurement.

### #72 · Directed Voice Casting
**Type:** NEW · **Area:** Audio, music, voiceover · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** One synthetic voice reads every line the same way, so narration has no performance.
- **Idea:** Cast a voice per character, then direct each line with cues — pace, emphasis, pause, warmth — stored as editable line metadata. Re-recording one line leaves the rest untouched.
- **Frontier:** Descript offers voice selection; no motion tool directs per-line performance inside the edit.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Voice licensing and consent for cloned or named voices.
- **Verify:** Three lines with different directions produce measurably different pace and emphasis.

### #73 · Semantic Sound Design
**Type:** UPGRADE (sound plan) · **Area:** Audio, music, voiceover · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** The sound plan places cues by scene type, not by what actually happens on screen.
- **Idea:** Match sounds to motion events — a landing, a wipe, a pop — using the evaluator's own event stream, then propose a cue with offset and gain for approval. Every cue remains a normal editable audio layer.
- **Frontier:** CapCut suggests music; it does not sync effects to motion events.
- **Scores:** Impact 4 / Feasibility 4 / Leverage 3
- **Risk:** Over-cueing clutters the mix; needs density control.
- **Verify:** Twenty motion events produce cues within two frames, with no duplicate sound on one event.

### #74 · Self-Watching Render Loop
**Type:** NEW · **Area:** In-app AI agents · **Engine:** RESEARCH · **Effort:** L · **Priority:** 15 · **MOONSHOT**
- **Problem:** Agents never see their own output, so timing and readability faults repeat.
- **Idea:** Render a proxy, watch it back frame-by-frame with vision checks for legibility, overlap and dead time, and queue specific fixes for approval. Bounded to one watch pass and a fixed fix budget.
- **Frontier:** Runway generates without reviewing; no tool closes the render–observe–repair loop.
- **Scores:** Impact 4 / Feasibility 2 / Leverage 5
- **Risk:** Proxy quality can cause false faults; require human approval of each fix.
- **Verify:** Inject three timing faults; at least two are detected with a correct frame reference.

### #75 · Taste Inference from References
**Type:** NEW · **Area:** Brand kits, design systems, taste skills · **Engine:** RESEARCH · **Effort:** M · **Priority:** 15
- **Problem:** Studios have years of approved work that teaches nothing to the tool.
- **Idea:** Analyse approved films to infer implicit rules — pacing, easing palette, colour discipline, type scale — propose them as a taste skill, and require explicit adoption before they affect generation.
- **Frontier:** Jitter learns nothing from your history; Canva brand kits are static lists.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Inference can encode a client's confidential style; needs scoping.
- **Verify:** Infer from ten approved films, then show that adopting the skill shifts new plans in the inferred direction.

### #76 · Key-Visual Poster Compiler
**Type:** TOOLING · **Area:** Export and delivery · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 15
- **Problem:** Every delivery also needs a poster, a thumbnail and four social crops, made by hand.
- **Idea:** Compile chosen frames into composed key visuals with title placement, safe-zone variants and ratio-specific crops, all from the same scene so type and colour stay consistent with the film.
- **Frontier:** Canva has templates; nothing derives posters from the film's own composition data.
- **Scores:** Impact 3 / Feasibility 5 / Leverage 3
- **Risk:** Poster typography must not silently override brand tokens.
- **Verify:** Ten posters export with no clipped text and matching brand colours.

### #77 · Async Review Rooms
**Type:** NEW · **Area:** Collaboration, review, versioning · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Client feedback arrives as prose and screenshots, so it must be re-interpreted into edits.
- **Idea:** A review room where the client scrubs the timeline, pins a note to a frame or object, and approves a version; notes import into the editor as tasks with the exact frame reference.
- **Frontier:** Frame.io holds comments without the editable scene; Descript reviews transcripts, not motion.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Owner-gated: comments and branching are R7.2 decisions in `REMAINING-WORK.md`.
- **Verify:** A pinned note opens the editor at the exact frame with the object selected.

### #78 · Film Event Webhooks
**Type:** NEW · **Area:** Platform: API, CLI, plugins, integrations · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 15
- **Problem:** Studios want a render to trigger Slack, a CDN push or a CMS entry, with no way to hook it.
- **Idea:** Emit signed events for render start, completion, failure and approval, with payloads pinned to the schema version. Consumers retry safely and receive no scene contents.
- **Frontier:** Remotion requires custom CI glue; AE has no event model.
- **Scores:** Impact 3 / Feasibility 4 / Leverage 4
- **Risk:** Deliberately not a runtime plugin loader — no third-party code executes in the app.
- **Verify:** A render fires one event with a valid signature and is retried once on a forced 500.

### #79 · Accessibility Motion Auditor
**Type:** TOOLING · **Area:** Performance, accessibility, trust · **Engine:** NEEDS ENGINE WORK · **Effort:** S · **Priority:** 15
- **Problem:** Flashing, tiny text and sickness-inducing movement are discovered by the client, not the studio.
- **Idea:** Scan every frame for flash rate, contrast against the moving background, minimum type size and vestibular risk from large-area motion, then report a per-beat fix list. Uses the exported frame stream, so what is audited is what ships.
- **Frontier:** Canva checks static contrast; nothing audits motion for vestibular safety.
- **Scores:** Impact 3 / Feasibility 4 / Leverage 4
- **Risk:** Thresholds need sourcing from published guidance, not intuition.
- **Verify:** A flash-rate violation and a sub-minimum caption are both caught, with frame numbers.

### #80 · Public Remix Chains
**Type:** NEW · **Area:** Growth, community, marketplace · **Engine:** RESEARCH · **Effort:** M · **Priority:** 15
- **Problem:** Remixing is a private act, so the best derivative work is invisible.
- **Idea:** Publish films as remixable with attribution lineage, showing a chain of ancestors and what each descendant changed; only films whose licence allows derivation can be forked.
- **Frontier:** Jitter and Figma have no film-level remix lineage with licence enforcement.
- **Scores:** Impact 4 / Feasibility 2 / Leverage 5
- **Risk:** Moderation and licence abuse; requires #53 provenance first.
- **Verify:** A three-generation chain renders the full ancestor list in order.

### #81 · Retention Analytics Loop
**Type:** NEW · **Area:** Growth, community, marketplace · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 15
- **Problem:** Studios learn what failed after the campaign, when the film is already locked.
- **Idea:** Import watch-through data and annotate the timeline with drop-off curves, then link a drop to the beat that caused it so the next film's plan can avoid the same pattern.
- **Frontier:** YouTube shows analytics; no authoring tool feeds them back into a beat map.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 4
- **Risk:** Analytics requires hosting or client consent; keep it opt-in per project.
- **Verify:** Imported CSV annotates drops on the correct beats within one second.

### #82 · Fidelity Finder
**Type:** NEW · **Area:** Landing page · **Engine:** NEEDS ENGINE WORK · **Effort:** S · **Priority:** 14
- **Problem:** Visitors cannot judge recreation quality without signing up.
- **Idea:** Upload a reference and see the scorecard a full project would produce, with a sample reconstruction of the first three seconds. The sample is watermarked and capped in length.
- **Frontier:** Runway shows output, never a measurable comparison.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 3
- **Risk:** Compute abuse; needs auth-free rate limiting.
- **Verify:** A public reference yields a scored three-second sample with the comparison card attached.

### #83 · Template Gallery Beat Previews
**Type:** UPGRADE (template gallery) · **Area:** Landing page · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 14
- **Problem:** Gallery previews play silently, so motion looks arbitrary.
- **Idea:** Hover previews sync to an audible beat grid with a visible playhead on the mini timeline, so visitors see how the motion answers the music.
- **Frontier:** Canva previews are silent loops; Jitter shows motion without a beat context.
- **Scores:** Impact 3 / Feasibility 5 / Leverage 2
- **Risk:** Autoplay audio policies block sound; needs a muted-by-default fallback.
- **Verify:** Hover starts playback in sync within 50ms of the beat.

### #84 · Agency Reel Compiler
**Type:** TOOLING · **Area:** Landing page · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 14
- **Problem:** Agencies rebuild the same showreel every quarter from exported MP4s.
- **Idea:** Select public or owned projects, choose clips by beat or by scene, and compile a reel with consistent transitions and end cards while preserving original credits.
- **Frontier:** Framer and Canva have no compilation from real projects.
- **Scores:** Impact 3 / Feasibility 4 / Leverage 3
- **Risk:** Rights on other people's work; only projects the account owns are selectable.
- **Verify:** A five-project reel compiles with credits and no frame drops at scene joins.

### #85 · Asset Lineage Panel
**Type:** TOOLING · **Area:** Projects hub, templates, library · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 14
- **Problem:** Nobody can tell where an asset came from or whether it is still licensed.
- **Idea:** Every imported asset shows source, licence, import date and every project that uses it, with a warning when a licence is about to lapse.
- **Frontier:** AE has no licence model; Canva tracks licences only inside its own catalogue.
- **Scores:** Impact 3 / Feasibility 4 / Leverage 3
- **Risk:** Storage of licence text must be optional for confidential clients.
- **Verify:** An expiring asset is flagged and its five dependent projects are listed.

### #86 · Tablet Split Stage/Timeline
**Type:** REDESIGN · **Area:** Mobile and tablet editor · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 14
- **Problem:** Tablet layouts copy the desktop, so both the stage and timeline are cramped.
- **Idea:** A split that allocates space by task: stage-dominant while composing, timeline-dominant while retiming, with a one-gesture swap and remembered per project.
- **Frontier:** CapCut mobile keeps a fixed layout; no editor adapts the split to intent.
- **Scores:** Impact 3 / Feasibility 5 / Leverage 2
- **Risk:** Layout memory must not override accessibility zoom.
- **Verify:** The same project reopens in the last-used split on both orientations.

### #87 · Music-and-Speech Beat Grid
**Type:** NEW · **Area:** Timeline, beats, choreography · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 14
- **Problem:** BPM grids ignore speech, so narrated films cut in the wrong places.
- **Idea:** Add prosody peaks to the existing BPM grid so beats can snap to stressed syllables as well as musical hits, with a toggle for which source wins.
- **Frontier:** Descript aligns speech only; CapCut aligns music only.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 3
- **Risk:** Prosody detection varies by voice; show confidence per beat.
- **Verify:** Narration cuts land on stressed syllables in at least 85% of sampled beats.

### #88 · Seamless Loop Foundry
**Type:** TOOLING · **Area:** Motion engine and effects · **Engine:** ENGINE-READY · **Effort:** S · **Priority:** 14
- **Problem:** Making a loop that does not visibly jump takes trial and error.
- **Idea:** Detect the seam, propose keyframe corrections that preserve the designed motion, and preview the tile three times to expose any pop.
- **Frontier:** Rive needs manual loop authoring; AE needs expressions or frame math.
- **Scores:** Impact 3 / Feasibility 4 / Leverage 3
- **Risk:** Corrections must stay editable, never bake.
- **Verify:** A three-tile preview shows no visible discontinuity on a frame-difference check.

### #89 · Vector Morph Topology Solver
**Type:** NEW · **Area:** Typography and vector illustration · **Engine:** RESEARCH · **Effort:** M · **Priority:** 14
- **Problem:** Morphing between two logos usually produces a tangled mess because point counts differ.
- **Idea:** Propose point correspondences, show them as editable pairs the designer can correct, and interpolate only along confirmed pairs. Unmatched regions are flagged rather than guessed.
- **Frontier:** Rive morphs matching paths; AE needs manual matching.
- **Scores:** Impact 4 / Feasibility 2 / Leverage 4
- **Risk:** Auto-correspondence can look clever and wrong; manual edit is mandatory.
- **Verify:** Morph three logo pairs; no self-intersection in any sampled frame.

### #90 · Parallel Cut Branches
**Type:** NEW · **Area:** Collaboration, review, versioning · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 14
- **Problem:** Alternative cuts are exported as separate files and compared from memory.
- **Idea:** Branch the film into named cuts that share the master's assets and beats, then compare any two side by side on the same playhead with a structural diff.
- **Frontier:** Descript supports versions, not structural comparison of motion.
- **Scores:** Impact 4 / Feasibility 2 / Leverage 4
- **Risk:** Owner-gated: versioning and branching are R7.2 decisions.
- **Verify:** Two branches play in sync and the diff names added, removed and retimed scenes.

### #91 · 120fps GPU Motion Preview
**Type:** UPGRADE (preview) · **Area:** Performance, accessibility, trust · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 14
- **Problem:** Professional motion is judged at high refresh, and 60fps preview hides stutter.
- **Idea:** Offer 120fps preview with a frame-budget model that degrades effects rather than dropping frames, and report actual achieved rate instead of a nominal one.
- **Frontier:** Rive and AE preview at display rate but hide the achieved number.
- **Scores:** Impact 4 / Feasibility 2 / Leverage 4
- **Risk:** Depends on display capability; must never claim a rate it did not reach.
- **Verify:** On a 120Hz display the reported rate matches the measured frame interval within 2ms.

### #92 · Music Licensing Beat Library
**Type:** NEW · **Area:** Audio, music, voiceover · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 14
- **Problem:** Music is chosen for feel, then licensing is sorted out late and often breaks the cut.
- **Idea:** Search tracks by BPM, energy curve and rights terms, and show licence constraints inside the timeline before a track is committed.
- **Frontier:** CapCut offers a catalogue with opaque rights; no editor filters by licence terms.
- **Scores:** Impact 4 / Feasibility 3 / Leverage 3
- **Risk:** Catalogue terms change; licences need a refresh timestamp.
- **Verify:** A restricted track is blocked for a commercial project with the clause cited.

### #93 · Pixel-Diff Review Mode
**Type:** NEW · **Area:** Desktop editor UX · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 13
- **Problem:** Reviewing a revision means flipping tabs and trusting memory.
- **Idea:** Overlay any two versions, blink or wipe between them, and highlight changed regions per frame with a jump list of the biggest changes.
- **Frontier:** Figma has pixel diff for static frames; nothing diffs motion renders this way.
- **Scores:** Impact 3 / Feasibility 4 / Leverage 3
- **Risk:** False positives from anti-aliasing; needs a tolerance setting.
- **Verify:** A one-pixel move is highlighted while an identical frame reports zero difference.

### #94 · Live Expression Debugger
**Type:** TOOLING · **Area:** Desktop editor UX · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 13
- **Problem:** Expressions fail silently, and debugging means guessing at intermediate values.
- **Idea:** Step through an expression frame by frame, watch each dependency change, and see which keyframe or layer caused an unexpected value, with a suggested fix.
- **Frontier:** AE shows a value readout but no dependency tracing.
- **Scores:** Impact 3 / Feasibility 4 / Leverage 3
- **Risk:** Only meaningful if expressions remain in the authored format.
- **Verify:** A broken expression reports the failing term and the frame where it diverges.

### #95 · Offline Render Queue
**Type:** NEW · **Area:** Mobile and tablet editor · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 13
- **Problem:** Exporting on a phone dies when the app is backgrounded or the screen locks.
- **Idea:** A device-side queue that persists across backgrounding, resumes the exact frame range, and reports partial progress honestly rather than restarting silently.
- **Frontier:** CapCut and Canva restart or fail on background export.
- **Scores:** Impact 3 / Feasibility 3 / Leverage 4
- **Risk:** Thermal throttling must be reported, not hidden.
- **Verify:** A 30s export survives two background cycles and resumes at the recorded frame.

### #96 · Impact Frame Marker Inspector
**Type:** NEW · **Area:** Timeline, beats, choreography · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 13
- **Problem:** Hits, reveals and whooshes are placed by eye and then forgotten during the mix.
- **Idea:** Markers typed by purpose — hit, reveal, transition — that auto-duck audio beneath them and appear in the export report so sound and picture stay aligned.
- **Frontier:** AE has composition markers without audio behaviour.
- **Scores:** Impact 3 / Feasibility 4 / Leverage 3
- **Risk:** Auto-duck must be adjustable per marker or mixes will fight it.
- **Verify:** Three hit markers produce three measured gain dips within two frames.

### #97 · Hand-Drawn Stroke Cleanup
**Type:** TOOLING · **Area:** Typography and vector illustration · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 13
- **Problem:** Sketches imported from paper become jagged paths that look cheap next to designed art.
- **Idea:** Convert sketch strokes into variable-width curves that preserve pressure intent, with a fidelity slider and an editable centreline rather than a smoothed blob.
- **Frontier:** Rive and Illustrator simplify paths but lose stroke intent.
- **Scores:** Impact 3 / Feasibility 3 / Leverage 4
- **Risk:** Over-smoothing destroys character; the slider must be per stroke.
- **Verify:** Ten sketches convert with closed outlines and an editable centreline.

### #98 · Depth-Aware Focus Pulls
**Type:** NEW · **Area:** 3D, camera, shaders, rigs · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 13
- **Problem:** Focus is animated manually, so racks land on the wrong subject when staging changes.
- **Idea:** Bind focus to a named subject or layer; changing the blocking re-solves the pull, and the aperture preview shows the resulting falloff per frame.
- **Frontier:** AE needs manual focus keyframes per shot.
- **Scores:** Impact 3 / Feasibility 4 / Leverage 3
- **Risk:** Requires depth assignment from #26 to be meaningful.
- **Verify:** Move the subject three times; focus follows within one frame at every cut.

### #99 · Deterministic Render Verification
**Type:** TOOLING · **Area:** Export and delivery · **Engine:** NEEDS ENGINE WORK · **Effort:** M · **Priority:** 12
- **Problem:** Two machines render the same project differently, which breaks client sign-off and CI trust.
- **Idea:** Export a manifest with per-frame hashes and a seed record so any render can be verified or reproduced, and flag the first divergent frame when it cannot.
- **Frontier:** AE renders vary by plugin and machine; Remotion verifies code, not frames.
- **Scores:** Impact 3 / Feasibility 2 / Leverage 4
- **Risk:** GPU variance may make byte-identical frames impossible; fall back to perceptual thresholds.
- **Verify:** The same project renders on two machines and reports either identical hashes or the first differing frame.

### #100 · Role-Based Edit Locks
**Type:** NEW · **Area:** Collaboration, review, versioning · **Engine:** ENGINE-READY · **Effort:** M · **Priority:** 12
- **Problem:** In a shared project, everyone edits everything and scenes get overwritten.
- **Idea:** Directors lock scenes, animators work inside unlocked branches, and a lock shows who holds it and until when, with an explicit handoff.
- **Frontier:** Figma locks frames, not scenes with branching; AE has no locking at all.
- **Scores:** Impact 3 / Feasibility 3 / Leverage 3
- **Risk:** Owner-gated: collaboration is a R7.2 decision; build only after branching ships.
- **Verify:** A locked scene rejects an edit with a named lock holder, and handoff transfers cleanly.

---

## Index by area

- **Landing page:** 18, 21, 82, 83, 84
- **Onboarding and first-film success:** 20, 23, 37, 50
- **Projects hub, templates, library:** 22, 51, 52, 53, 85
- **Desktop editor UX:** 6, 24, 38, 54, 55, 93, 94
- **Mobile and tablet editor:** 39, 56, 57, 58, 86, 95
- **Stage and direct manipulation:** 19, 59, 60, 61, 62
- **Timeline, beats, choreography:** 25, 40, 41, 87, 96
- **Motion engine and effects:** 14, 42, 63, 64, 65, 66, 88
- **Typography and vector illustration:** 1, 67, 68, 89, 97
- **3D, camera, shaders, rigs:** 26, 43, 69, 70, 98
- **Reference-to-film:** 2, 27, 28, 44, 45, 71
- **Audio, music, voiceover:** 29, 72, 73, 92
- **In-app AI agents:** 3, 7, 10, 15, 30, 31, 46, 74
- **External-LLM workflow:** 4, 8, 12, 13, 47
- **Brand kits, design systems, taste skills:** 5, 32, 75
- **Export and delivery:** 11, 33, 48, 76, 99
- **Collaboration, review, versioning:** 34, 77, 90, 100
- **Platform: API, CLI, plugins, integrations:** 9, 35, 36, 78
- **Performance, accessibility, trust:** 16, 79, 91
- **Growth, community, marketplace:** 17, 49, 80, 81

---

## Three-phase roadmap

### Phase 1 — Quick wins (shipped pipeline, S or M effort)
1, 6, 9, 12, 13, 16, 17, 18, 22, 23, 31, 34, 47, 55, 78, 79, 83, 84, 85, 86, 88, 94, 96

The bet: every one of these writes through an existing JSON contract and can be verified without new runtime. #16 and #31 are the cheapest visible wins for daily users; #9 and #12 are the cheapest wins for the external-LLM workflow.

### Phase 2 — Core upgrades (one new subsystem each)
2, 3, 4, 5, 7, 10, 11, 19, 24, 25, 26, 27, 29, 30, 32, 33, 35, 36, 38, 39, 40, 41, 42, 44, 46, 48, 51, 52, 54, 56, 57, 58, 59, 60, 61, 62, 64, 65, 67, 68, 70, 71, 72, 73, 76, 77, 80, 81, 87, 89, 90, 92, 93, 95, 97, 98

Sequencing rule: measurement before generation. #2 lands before #27, #45 and #50; #3 lands before #7 and #15; #5 lands before #32.

### Phase 3 — Moonshots (research, sponsor one at a time)
14, 28, 43, 45, 63, 69, 74, 91, 99

Each is gated on a written acceptance test and a named owner. None should start before Phase 2's measurement layer is in production, because a moonshot without a scorecard cannot be judged.

---

## Ten ideas I would deliberately not build

1. **Pricing calculator on the landing page** — a marketing decision, not a frontier capability; it teaches nothing about the product.
2. **Multi-monitor floating panels** — the browser sandbox fights this, and OS window management already solves it; effort is better spent on the command surface.
3. **Offline project vault with auto-merge** — conflicting merge semantics would undermine the deterministic evaluator; it is also an owner-gated cloud-sync decision (R7.3).
4. **Live-data-bound films** — non-deterministic inputs make renders unreproducible and break client sign-off. Built instead as #36, which produces static variants.
5. **Third-party effects runtime SDK** — arbitrary code inside the evaluator endangers export parity. Revisit only after #35 ships a request/response API.
6. **Fluid and smoke simulation exportable as editable vectors** — the editable output never matches the simulation's appeal; revisit after #43 proves the shader path.
7. **Voice cloning and likeness recreation** — consent and liability infrastructure does not exist here; #72 does directed performance without cloning.
8. **Sponsored remix contests** — moderation cost is real and the product learning is near zero compared with #17 and #81.
9. **Radial tool wheel and gesture vocabulary as headline features** — input novelty, not capability; discoverability is worse than the command bar.
10. **A general 3D modelling suite** — Spline owns that fight. M2M should import, author motion around real objects and beat it on editability, not on modelling depth.

---

## Dependency map

| Idea | Needs first | Why |
| --- | --- | --- |
| #21 Interactive reference demo | #2, #27 | Needs a scored reconstruction and a decomposer |
| #45 Fidelity repair loop | #2, #27 | Repair targets come from the scoreboard's worst frames |
| #50 Remake-one-video onboarding | #2, #27 | Onboarding success is measured with the fidelity card |
| #28 Motion curve reverse-engineering | #27 | Needs the tracked layers from decomposition |
| #14 Motion-curve style transfer | #27 | Same tracking pipeline, different target |
| #7 Whole-film story architect | #3 | The critic scores the plan before scenes are built |
| #15 Anti-generic dial | #3, #10 | Dials shift priors the critic and memory already use |
| #75 Taste inference | #10 | Inferred rules must land in the same preference store |
| #5 Motion brand DNA | #32 | Guardrails need tokens to enforce |
| #32 Brand guardrails | #5 | Enforcement is the token consumer |
| #4 MCP film server | #47 | Tools operate on the stable diffable spec |
| #8 Eval harness | #9, #47 | Needs headless runs and diffable artefacts |
| #36 Spreadsheet variants | #6 | Shares the master/variant model |
| #12 Brief packet compiler | #47 | Packet embeds the current spec version |
| #11 Interactive HTML export | #33 | Export profiles supply the target ratios |
| #80 Remix chains | #11, #53 | Forkable films plus provenance |
| #49 White-label rooms | #34 | Approval receipts are the review contract |
| #77 Async review rooms | #34 | Same receipt and frame-reference model |
| #90 Parallel cut branches | #38, #100 | Branching needs nested-scope and lock semantics |
| #100 Role-based edit locks | #38 | Locks are scoped to nested scenes |
| #42 Expression-driven rigs | #19 | Behaviours need the dependency graph |
| #62 Puppet rigging | #42 | Reuses the behaviour and bake path |
| #26 2.5D parallax rig | #19 | Depth bands follow object dependency order |
| #98 Depth-aware focus | #26 | Focus binding needs depth assignment |
| #70 Splat set blocks | #26 | Plane anchoring reuses the parallax solver |
| #71 On-screen text reconstruction | #27 | Text regions come from decomposition |
| #29 Phoneme lip-sync | #25 | Viseme timing follows word timing |
| #87 Speech beat grid | #25 | Prosody peaks come from the word-timing pass |
| #58 Voice-directed edits | #24 | Interpreted commands land as branches |
| #64 Transition grammar | #41 | Grammar reads neighbouring beats |
| #48 Cutdown editor | #41 | Compress against the beat map |
| #81 Retention loop | #41 | Drop-offs must attach to beats |
| #99 Deterministic verification | #9 | CI is where divergence is caught first |
| #91 120fps preview | #16 | Shares the frame-budget degrader |
| #69 Illustration auto-rigging | #42 | Proposals must land on the behaviour rig format |
| #43 Visual shader graph | #70 | Set blocks are the first consumer of custom materials |
| #74 Self-watching loop | #2, #16 | Needs scored proxies and a fast preview path |
