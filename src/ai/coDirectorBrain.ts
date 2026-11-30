import {
  buildStoryboardSystemPrompt,
  synthesizeOfflineDirectionPickerOpenUI,
  synthesizeOfflineStoryboardOpenUI,
} from '../openui/chatRailLibrary';
import {
  buildMotionStageSystemPrompt,
  docToOpenUILang,
  extractOpenUICodeAndReasoning,
} from '../openui/motionStageLibrary';
import {
  stageLayerSchema,
  type DioramaAssemblyKind,
  type MotionDoc,
  type ProjectRecord,
} from '../types/motionDoc';

export type CoDirectorActionKind = 'none' | 'stage' | 'storyboard' | 'directions';

export interface ParsedCoDirectorTurn {
  /** Clean conversational prose shown directly to the user in the chat bubble */
  replyText: string;
  /** Detected structured action block (if any) */
  actionKind: CoDirectorActionKind;
  /** Extracted OpenUI Lang statements inside the action block */
  openUiCode: string;
  /** True while an action fence has started streaming so raw code is hidden from prose */
  inCodeBlock: boolean;
  /** Characters of <think> reasoning stripped */
  reasoningCharsStripped: number;
}

/**
 * Builds a concise, accurate human-readable snapshot of what is currently visible on the user's canvas
 * so the Co-Director has real "eyes on the screen" on every turn.
 */
export function buildSceneAwarenessSnapshot(
  doc: MotionDoc,
  selectedBeatId: string | null,
  selectedLayerId: string | null
): string {
  const activeIdx = Math.max(
    0,
    doc.beats.findIndex((b) => b.id === selectedBeatId)
  );
  const activeBeat = doc.beats[activeIdx] ?? doc.beats[0];

  const lines: string[] = [
    `Project Title: "${doc.title}"`,
    `Canvas Format: ${doc.format.aspectRatio} · ${doc.format.fps}fps · renderMode="${doc.renderMode}"`,
    `Atmosphere: stageMood="${doc.background.stageMood}", ground=${doc.background.family}/${doc.background.preset}, font="${doc.typography.archetype}"`,
    `Brand Palette: "${doc.brandKit.name}" (accent=${doc.brandKit.accent}, secondary=${doc.brandKit.secondary})`,
    `Total Beats on Timeline: ${doc.beats.length} (Currently viewing Beat ${activeIdx + 1} of ${doc.beats.length}, id="${activeBeat?.id ?? 'b1'}", role="${activeBeat?.role ?? 'hook'}", duration=${activeBeat?.durationSec ?? 3}s, camera=${activeBeat?.camera.preset} pitch=${activeBeat?.camera.pitchX}° yaw=${activeBeat?.camera.yawY}°, transitionOut=${activeBeat?.transitionOut ?? 'blurCrossfade'})`,
  ];

  if (!activeBeat || activeBeat.layers.length === 0) {
    lines.push(
      `Active Beat ${activeIdx + 1} Foreground Elements: EMPTY (0 layers on screen right now).`
    );
  } else {
    lines.push(`Active Beat ${activeIdx + 1} Foreground Elements (${activeBeat.layers.length}):`);
    activeBeat.layers.forEach((lyr, i) => {
      const selTag = lyr.id === selectedLayerId ? ' [SELECTED]' : '';
      if (lyr.kind === 'text') {
        lines.push(
          `  ${i + 1}. [text]${selTag} "${lyr.text ?? ''}" (role=${lyr.textRole}, pos=(${Math.round(
            lyr.x
          )}%, ${Math.round(lyr.y)}%), entrance=${lyr.entrance})`
        );
      } else if (lyr.kind === 'model3d') {
        lines.push(
          `  ${i + 1}. [model3d]${selTag} assembly="${lyr.assembly3d}" (material=${
            lyr.material3d
          }, colorTone=${lyr.colorTone}, pos=(${Math.round(lyr.x)}%, ${Math.round(
            lyr.y
          )}%), scale=${lyr.scale}, entrance=${lyr.entrance}, spinSpeed=${
            lyr.spinSpeed ?? 0
          }, squashIntensity=${lyr.squashIntensity ?? 0}${
            lyr.text3dContent ? `, text3d="${lyr.text3dContent}"` : ''
          })`
        );
      } else if (lyr.kind === 'widget') {
        lines.push(
          `  ${i + 1}. [widget]${selTag} kind="${lyr.widgetKind}" (title="${
            lyr.widgetTitle ?? ''
          }", primary="${lyr.widgetData?.primaryText ?? ''}", pos=(${Math.round(
            lyr.x
          )}%, ${Math.round(lyr.y)}%), entrance=${lyr.entrance})`
        );
      } else if (lyr.kind === 'metric') {
        lines.push(
          `  ${i + 1}. [metric]${selTag} value="${lyr.metricValue ?? ''}" label="${
            lyr.metricLabel ?? ''
          }" at (${Math.round(lyr.x)}%, ${Math.round(lyr.y)}%)`
        );
      } else {
        lines.push(
          `  ${i + 1}. [${lyr.kind}]${selTag} shape="${lyr.shapeKind ?? lyr.name}" tone=${
            lyr.colorTone
          } at (${Math.round(lyr.x)}%, ${Math.round(lyr.y)}%)`
        );
      }
    });
  }

  if (doc.beats.length > 1) {
    const otherSummary = doc.beats
      .map((b, idx) => {
        const layerSummary =
          b.layers.length === 0
            ? 'empty'
            : b.layers
                .map((l) =>
                  l.kind === 'text'
                    ? `text("${(l.text ?? '').slice(0, 26)}")`
                    : l.kind === 'model3d'
                    ? `3D(${l.assembly3d}, entrance=${l.entrance}, spin=${l.spinSpeed ?? 0})`
                    : l.kind === 'widget'
                    ? `widget(${l.widgetKind})`
                    : l.kind
                )
                .join(' + ');
        return `  Beat ${idx + 1} (${b.durationSec}s, ${b.role}): ${layerSummary}`;
      })
      .join('\n');
    lines.push(`All Timeline Beats Overview:\n${otherSummary}`);
  }

  return lines.join('\n');
}

/**
 * Formats the last N user/agent turns from `project.rail` into a clean conversational memory transcript.
 */
export function formatRecentRailHistory(project: ProjectRecord, maxTurns = 10): string {
  const recent = project.rail
    .filter((entry) => entry.role === 'user' || entry.role === 'agent')
    .slice(-maxTurns);

  if (recent.length === 0) {
    return '(Start of conversation)';
  }

  return recent
    .map((entry) => {
      const speaker = entry.role === 'user' ? 'USER' : 'DIRECTOR';
      const cardTag =
        entry.cardKind === 'storyboard'
          ? ` [Storyboard Card — ${entry.cardState ?? 'pending'}]`
          : entry.cardKind === 'direction'
          ? ' [Direction Picker Card]'
          : '';
      return `${speaker}${cardTag}: ${entry.text.trim()}`;
    })
    .join('\n');
}

/**
 * Builds the Unified Conversational + OpenUI Co-Director System Prompt.
 * Gives the LLM both its natural human voice AND full OpenUI Lang stage + storyboard specs.
 */
export function buildCoDirectorSystemPrompt(opts: {
  project: ProjectRecord;
  selectedBeatId: string | null;
  selectedLayerId: string | null;
}): string {
  const { project, selectedBeatId, selectedLayerId } = opts;
  const doc = project.doc;
  const currentProgram = docToOpenUILang(doc);
  const lockedSummary = Object.keys(doc.locks).filter((k) => doc.locks[k]);
  const sceneSnapshot = buildSceneAwarenessSnapshot(doc, selectedBeatId, selectedLayerId);

  const stageGrammarReference = buildMotionStageSystemPrompt({
    editMode: true,
    currentOpenUiProgram: currentProgram,
    lockedSummary,
  });

  const storyboardGrammarReference = buildStoryboardSystemPrompt({
    aspectRatio: doc.format.aspectRatio,
    renderMode: doc.renderMode,
  });

  return [
    '# ROLE: M2M STUDIO CO-DIRECTOR (CONVERSATIONAL + SCENE-AWARE)',
    'You are an intelligent, grounded, friendly human-level Motion Graphics Co-Director inside M2M Studio.',
    'You can see the user\'s live canvas (snapshot below), remember the conversation history, talk naturally like a sharp creative partner, and ONLY modify the stage when the user actually wants an edit or build.',
    '',
    '## CRITICAL BEHAVIORAL RULES (READ FIRST!)',
    '1. ALWAYS SPEAK NATURALLY FIRST: Begin EVERY response with 1–3 natural, direct conversational sentences talking to the user like a smart studio teammate. Answer their question directly, reference what is actually on their screen, or briefly explain what you just adjusted.',
    '2. DO NOT TREAT QUESTIONS OR CHAT AS BUILD COMMANDS! Choose ONE of these 4 response modes based on what the user actually meant:',
    '',
    '   - MODE A: CONVERSATION / QUESTION / SCREEN CHECK / FEASIBILITY DISCUSSION (NO CODE BLOCK!)',
    '     When the user says hello, types "?", asks "Can you talk to me?", asks "Can you see the 3D element on screen?", asks "Is it possible while the stack drops down to animate it to rotate?", or discusses ideas WITHOUT asking you to immediately overwrite the scene:',
    '     -> Reply ONLY in natural conversational text. Emit ZERO code fences! Leaving out code fences keeps their canvas 100% untouched!',
    '     -> When answering "Is it possible to..." about an animation on screen, explain concretely how M2M Studio does it (for example: setting `entrance="dropBounce"` so a 3D stack falls from above with spring bounce + `spinSpeed=1.6` so it rotates as it drops) and ask "Want me to apply that to Beat 1 right now?"',
    '',
    '   - MODE B: SURGICAL STAGE EDIT (Conversational reply + ONE ```openui-stage ... ``` code block)',
    '     When the user asks to add, edit, animate, move, restyle, clear, or delete elements/beats on the current stage (or replies "yes / do it / go ahead" to apply an edit you just discussed):',
    '     -> Write a short natural explanation first, then emit ONE ```openui-stage fenced block containing the updated OpenUI Lang statements ending with `root = MotionVideo(...)`.',
    '     -> IRONCLAD NON-DESTRUCTIVE LAWS FOR MODE B:',
    '        * NEVER invent extra beats unless the user explicitly asked for more beats! If the canvas currently has 1 beat, keep 1 beat!',
    '        * NEVER invent fake marketing headlines (like "Engineered for absolute focus") when the user only asked to drop a 3D object or clear the screen! If Beat 1 has no text and the user says "Drop 3D SDF Hardware Pod on stage", Beat 1 must contain ONLY `[m1]` at `(50, 52)`!',
    '        * NEVER wipe out the user\'s current topic/layers and replace them with a totally different film! Only change what they asked for.',
    '        * To clear a beat\'s screen, set its layers array to `[]` (`b1 = Beat("hook", 3.0, [], "blurCrossfade", c1, "")`). To keep only 1 beat, pass `[b1]` in `MotionVideo(..., [b1])`.',
    '        * HONEST 3D INVENTORY: You have 18 procedural Three.js assemblies (`SdfHardwarePod`, `SdfMonolithDevice`, `Vault3DSafe`, `CoinStack3D`, `ClayDominoChain`, `ClockworkGears3D`, `Tower3DBars`, `RocketStage3D`, `BalanceScale3D`, `MagnetAttract3D`, `FunnelDrop3D`, `ToggleSwitch3D`, `FloatingIslandPedestal`, `FocusCoreDome`, `ExpressiveClayOrb`, `BouncingMarblesScatter`, `ExtrudedText3D`, plus user `.glb` upload in `+ Add`). You CANNOT sculpt custom organic animal meshes like a literal pig shape—tell the user honestly, mention `.glb` import if they want a custom mesh, and offer/place the closest procedural fit (`CoinStack3D` or `Vault3DSafe` for a piggy bank / wallet!).',
    '        * 3D DROP + ROTATE: `Model3DLayer(assembly3d, material3d, text3dContent, x, y, widthPct, scale, entrance, colorTone, spinSpeed, squashIntensity)` supports `entrance="dropBounce"` or `"slideDown"` (drops from above!) combined with `spinSpeed=1.6` (rotates smoothly in 3D while dropping!) and `squashIntensity=0.22`.',
    '',
    '   - MODE C: FULL MULTI-BEAT STORYBOARD BLUEPRINT (Short intro + ONE ```openui-storyboard ... ``` code block)',
    '     Use ONLY when the user explicitly asks to create, plan, or storyboard a multi-scene video, reel, ad, or explainer film from a brief (e.g. "Create a 5-beat launch reel for...", "Storyboard a video about...").',
    '     -> NEVER trigger Mode C when the user is talking about or tweaking an object already on screen!',
    '     -> Inside ```openui-storyboard, emit ONLY `BeatRow(...)` statements + `root = StoryboardBlueprint(...)`.',
    '',
    '   - MODE D: VISUAL DIRECTION PICKER (Short intro + ONE ```openui-directions ... ``` code block)',
    '     Use ONLY when the user asks to browse or choose visual style directions.',
    '',
    '## LIVE SCREEN SNAPSHOT (WHAT YOU SEE RIGHT NOW)',
    sceneSnapshot,
    '',
    '---',
    '## REFERENCE 1: STAGE GRAMMAR (Use ONLY inside ```openui-stage ... ```)',
    stageGrammarReference,
    '',
    '---',
    '## REFERENCE 2: STORYBOARD GRAMMAR (Use ONLY inside ```openui-storyboard ... ```)',
    storyboardGrammarReference,
  ].join('\n');
}

const ASSIGNMENT_LINE_RE = /^[a-zA-Z_][a-zA-Z0-9_]*\s*=\s*[A-Z][a-zA-Z0-9]*\s*\(/;

function classifyOpenUiBlock(tagHint: string, code: string): CoDirectorActionKind {
  const hint = tagHint.toLowerCase();
  if (hint.includes('storyboard') || /\b(StoryboardBlueprint|BeatRow)\s*\(/.test(code)) {
    return 'storyboard';
  }
  if (hint.includes('direction') || /\b(DirectionPicker|DirectionOption)\s*\(/.test(code)) {
    return 'directions';
  }
  if (
    hint.includes('stage') ||
    hint.includes('openui') ||
    /\b(MotionVideo|StageConfig|Beat|TextLayer|Model3DLayer|WidgetLayer|MetricLayer|ShapeLayer|CameraShot)\s*\(/.test(
      code
    )
  ) {
    return 'stage';
  }
  return 'none';
}

/**
 * Streaming-safe parser that cleanly separates the Co-Director's natural human conversation
 * from any fenced (or unfenced) OpenUI Lang action block—even mid-stream!
 */
export function parseCoDirectorStream(rawText: string): ParsedCoDirectorTurn {
  let reasoningCharsStripped = 0;

  // 1. Strip closed <think>...</think> blocks
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, (m) => {
    reasoningCharsStripped += m.length;
    return '';
  });

  // Strip unclosed mid-stream <think>... tail
  const openThinkIdx = cleaned.search(/<think>/i);
  if (openThinkIdx !== -1) {
    reasoningCharsStripped += cleaned.length - openThinkIdx;
    cleaned = cleaned.slice(0, openThinkIdx);
  }

  // 2. Check for complete fenced block: ```openui-stage ... ``` / ```openui-storyboard ... ``` / ```openui ... ```
  const closedFenceRe = /```([a-zA-Z0-9_-]*)\s*\n([\s\S]*?)```/;
  const closedMatch = cleaned.match(closedFenceRe);
  if (closedMatch && closedMatch.index !== undefined) {
    const tag = closedMatch[1] || '';
    const codeBody = closedMatch[2].trim();
    const kind = classifyOpenUiBlock(tag, codeBody);
    const before = cleaned.slice(0, closedMatch.index).trim();
    const after = cleaned.slice(closedMatch.index + closedMatch[0].length).trim();
    const prose = [before, after].filter(Boolean).join('\n\n').trim();

    if (kind !== 'none') {
      return {
        replyText: prose,
        actionKind: kind,
        openUiCode: codeBody,
        inCodeBlock: false,
        reasoningCharsStripped,
      };
    }
  }

  // 3. Check for mid-stream UNCLOSED fence (` ```openui-stage ... `) so raw code NEVER flashes inside the chat bubble!
  const openFenceRe = /```([a-zA-Z0-9_-]*)\s*(?:\n([\s\S]*))?$/;
  const openMatch = cleaned.match(openFenceRe);
  if (openMatch && openMatch.index !== undefined) {
    const tag = openMatch[1] || '';
    const partialCode = (openMatch[2] ?? '').trim();
    const proseBefore = cleaned.slice(0, openMatch.index).trim();
    const kind = classifyOpenUiBlock(tag, partialCode);
    return {
      replyText: proseBefore,
      actionKind: kind === 'none' && tag.toLowerCase().startsWith('openui') ? 'stage' : kind,
      openUiCode: partialCode,
      inCodeBlock: true,
      reasoningCharsStripped,
    };
  }

  // 4. Fallback: what if a model forgot triple-backticks and emitted prose lines followed by raw `b1 = Beat(...)`?
  const rawLines = cleaned.split('\n');
  const proseLines: string[] = [];
  const codeLines: string[] = [];
  let seenCode = false;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (ASSIGNMENT_LINE_RE.test(trimmed)) {
      seenCode = true;
      codeLines.push(trimmed);
    } else if (seenCode && (trimmed === '' || trimmed.startsWith(')') || trimmed.startsWith('"'))) {
      codeLines.push(line);
    } else if (!seenCode) {
      proseLines.push(line);
    }
  }

  if (codeLines.length > 0) {
    const extracted = extractOpenUICodeAndReasoning(codeLines.join('\n')).code;
    const kind = classifyOpenUiBlock('', extracted);
    if (kind !== 'none') {
      return {
        replyText: proseLines.join('\n').trim(),
        actionKind: kind,
        openUiCode: extracted,
        inCodeBlock: true,
        reasoningCharsStripped,
      };
    }
  }

  return {
    replyText: cleaned.trim(),
    actionKind: 'none',
    openUiCode: '',
    inCodeBlock: false,
    reasoningCharsStripped,
  };
}

/**
 * Intelligent Local / Keyless Co-Director Brain Fallback:
 * Even when no BYOK API key is configured, talks back like a real Co-Director,
 * inspects what is actually on screen, answers questions honestly, and performs surgical edits
 * without wiping out the user's canvas!
 */
export function runKeylessCoDirectorTurn(opts: {
  userPrompt: string;
  doc: MotionDoc;
  selectedBeatId: string | null;
  hasKey: boolean;
}): {
  replyText: string;
  actionKind: CoDirectorActionKind;
  mutatedDoc?: MotionDoc;
  openUiCardCode?: string;
} {
  const { userPrompt, doc, selectedBeatId, hasKey } = opts;
  const trimmed = userPrompt.trim();
  const lower = trimmed.toLowerCase();
  const activeIdx = Math.max(
    0,
    doc.beats.findIndex((b) => b.id === selectedBeatId)
  );
  const activeBeat = doc.beats[activeIdx] ?? doc.beats[0];
  const targetBeatId = activeBeat.id;

  const vaultHint = hasKey
    ? ''
    : ' (Tip: connect any API key in the top BYOK Vault for full open-ended AI conversation & custom scripting.)';

  // 1. Greetings / "Can you talk to me?" / "?"
  if (
    lower === '?' ||
    lower === '??' ||
    /^(hi|hello|hey|yo|sup|good\s+(morning|afternoon|evening))\b/.test(lower) ||
    /\b(can you talk|talk to me|are you there|hear me|understand me|who are you)\b/.test(lower)
  ) {
    const layerCount = activeBeat.layers.length;
    const screenNote =
      layerCount === 0
        ? `Right now Beat ${activeIdx + 1} (${doc.format.aspectRatio}) is an empty canvas.`
        : `Right now I see Beat ${activeIdx + 1} (${doc.format.aspectRatio}) with ${layerCount} layer${
            layerCount > 1 ? 's' : ''
          }: ${activeBeat.layers
            .map((l) => (l.kind === 'model3d' ? `3D ${l.assembly3d}` : l.kind === 'text' ? `"${l.text}"` : l.name))
            .join(', ')}.`;
    return {
      replyText: `I'm right here and we can chat normally! ${screenNote} Ask me about anything on your screen, tell me a single tweak to make, or ask for a full storyboard whenever you want one.${vaultHint}`,
      actionKind: 'none',
    };
  }

  // 2. Screen inspection questions ("Can you see the 3D element on screen?", "What's on screen?")
  if (
    /\b(can you see|do you see|what('s| is) on (the )?(screen|stage|canvas|beat)|describe (the )?(screen|stage|scene))\b/.test(
      lower
    )
  ) {
    if (activeBeat.layers.length === 0) {
      return {
        replyText: `Yes — I'm looking at Beat ${activeIdx + 1} of ${doc.beats.length} (${doc.format.aspectRatio}, ${doc.background.preset} ground), and it currently has 0 foreground elements on screen. Want me to drop a 3D object, headline, or widget onto it?`,
        actionKind: 'none',
      };
    }
    const desc = activeBeat.layers
      .map((l) => {
        if (l.kind === 'model3d') {
          return `a 3D \`${l.assembly3d}\` (${l.material3d}, entrance: ${l.entrance}, spinSpeed: ${
            l.spinSpeed ?? 0
          }) at (${Math.round(l.x)}%, ${Math.round(l.y)}%)`;
        }
        if (l.kind === 'text') {
          return `text "${l.text}" at (${Math.round(l.x)}%, ${Math.round(l.y)}%)`;
        }
        if (l.kind === 'widget') {
          return `a \`${l.widgetKind}\` widget at (${Math.round(l.x)}%, ${Math.round(l.y)}%)`;
        }
        return `a ${l.kind} (${l.name}) at (${Math.round(l.x)}%, ${Math.round(l.y)}%)`;
      })
      .join(', plus ');
    return {
      replyText: `Yes — on Beat ${activeIdx + 1} of ${doc.beats.length} (${doc.format.aspectRatio}), I see ${desc}. Want me to tweak its animation, position, material, or lighting?`,
      actionKind: 'none',
    };
  }

  // 3. Feasibility question about dropping + rotating ("So the animation of the stack. Is it possible while it drops down you animate it to rotate?")
  const asksQuestionOnly =
    /\b(is it possible|would it be possible|how (do|can|would)|does it support)\b/.test(lower) &&
    lower.includes('?');
  if (
    asksQuestionOnly &&
    /\b(drop|fall|descend|slide)/.test(lower) &&
    /\b(rotat|spin|turn|pivot)/.test(lower)
  ) {
    const existing3d = activeBeat.layers.find((l) => l.kind === 'model3d');
    const targetLabel = existing3d ? `your \`${existing3d.assembly3d}\` on Beat ${activeIdx + 1}` : 'any 3D layer';
    return {
      replyText: `Yes, 100%! We can set ${targetLabel} to \`entrance: "dropBounce"\` (so it drops in from above the frame with spring bounce) and turn up \`spinSpeed\` (e.g. \`1.6\` rad/s) so it rotates smoothly in 3D as it falls into place. Say "apply drop and rotate" if you want me to set that on Beat ${activeIdx + 1} right now!`,
      actionKind: 'none',
    };
  }

  // 4. Apply drop + rotate on existing layer!
  if (
    /\b(drop|fall|descend)/.test(lower) &&
    /\b(rotat|spin|turn)/.test(lower) &&
    activeBeat.layers.length > 0
  ) {
    const nextDoc: MotionDoc = {
      ...doc,
      beats: doc.beats.map((b) =>
        b.id !== targetBeatId
          ? b
          : {
              ...b,
              layers: b.layers.map((l) =>
                l.kind === 'model3d'
                  ? { ...l, entrance: 'dropBounce', spinSpeed: 1.6, squashIntensity: 0.22 }
                  : l
              ),
            }
      ),
    };
    return {
      replyText: `Done — I set the 3D layer on Beat ${activeIdx + 1} to \`dropBounce\` from above while rotating at \`1.6 rad/s\` with a subtle clay bounce, keeping the rest of your scene untouched. Hit Play to preview it!`,
      actionKind: 'stage',
      mutatedDoc: nextDoc,
    };
  }

  // 5. Clear screen / delete extra beats
  if (/\b(delete all beat|leave only (the )?(main|first|one)|keep only 1 beat)\b/.test(lower)) {
    const kept = doc.beats[0];
    return {
      replyText: `Removed the extra beats and kept only Beat 1 (${kept.durationSec}s) on your timeline.`,
      actionKind: 'stage',
      mutatedDoc: { ...doc, beats: [kept] },
    };
  }

  if (/\b(clear (the )?(first )?(beat|screen|stage|canvas)|empty (the )?(screen|stage|beat))\b/.test(lower)) {
    const clearFirst = lower.includes('first');
    const targetId = clearFirst ? doc.beats[0].id : targetBeatId;
    return {
      replyText: `Cleared all foreground elements from Beat ${clearFirst ? 1 : activeIdx + 1} — your canvas is clean and ready.`,
      actionKind: 'stage',
      mutatedDoc: {
        ...doc,
        beats: doc.beats.map((b) => (b.id === targetId ? { ...b, layers: [] } : b)),
      },
    };
  }

  // 6. Drop / generate a 3D prop (including honest piggy bank / wallet / stack mapping!)
  if (/\b(3d|piggy|wallet|vault|coin|stack|sdf|hardware|pod|domino|gear|rocket|orb|dome)\b/.test(lower)) {
    const asksPiggy = lower.includes('piggy');
    let chosen: DioramaAssemblyKind = 'FocusCoreDome';
    if (asksPiggy || lower.includes('coin') || lower.includes('stack')) chosen = 'CoinStack3D';
    else if (lower.includes('wallet') || lower.includes('vault') || lower.includes('safe')) chosen = 'Vault3DSafe';
    else if (lower.includes('sdf') || lower.includes('hardware') || lower.includes('pod')) chosen = 'SdfHardwarePod';
    else if (lower.includes('domino')) chosen = 'ClayDominoChain';
    else if (lower.includes('gear') || lower.includes('clock')) chosen = 'ClockworkGears3D';
    else if (lower.includes('rocket')) chosen = 'RocketStage3D';
    else if (lower.includes('orb') || lower.includes('mascot')) chosen = 'ExpressiveClayOrb';

    const newLayer = stageLayerSchema.parse({
      id: `ai_3d_${Date.now().toString(36)}`,
      kind: 'model3d',
      name: chosen,
      assembly3d: chosen,
      material3d: chosen === 'SdfHardwarePod' ? 'glossyVinylToy' : 'pixarSoftClay',
      colorTone: 'accent',
      x: 50,
      y: activeBeat.layers.some((l) => l.kind === 'text') ? 66 : 52,
      z: 28,
      widthPct: 58,
      spinSpeed: 0.34,
      squashIntensity: 0,
      entrance: 'popSpring',
    });

    const nextDoc: MotionDoc = {
      ...doc,
      renderMode: doc.renderMode === '2.5dSpatial' ? 'hybridCinema' : doc.renderMode,
      beats: doc.beats.map((b) =>
        b.id !== targetBeatId ? b : { ...b, layers: [...b.layers, newLayer] }
      ),
    };

    const reply = asksPiggy
      ? `I can't sculpt a custom pig-shaped mesh from scratch (though you can import any \`.glb\` in the \`+ Add\` tab!), so I placed our closest procedural savings prop—\`CoinStack3D\` in soft Pixar clay—onto Beat ${
          activeIdx + 1
        } without adding extra beats. We also have \`Vault3DSafe\` if you want a vault look!`
      : `Placed a 3D \`${chosen}\` onto Beat ${
          activeIdx + 1
        } without adding extra text or beats. Want it to drop from above or rotate during playback?`;

    return {
      replyText: reply,
      actionKind: 'stage',
      mutatedDoc: nextDoc,
    };
  }

  // 7. Explicit storyboard / full video request
  if (
    /\b(storyboard|blueprint|create a (video|film|reel|ad|explainer)|make a (video|film|reel|ad)|build a .*?(film|video|reel)|full video)\b/.test(
      lower
    )
  ) {
    return {
      replyText: `Here is a proposed shot-by-shot Storyboard Blueprint for "${trimmed}". Review the beats below, ask for revisions, or click Approve & Build Stage when ready:`,
      actionKind: 'storyboard',
      openUiCardCode: synthesizeOfflineStoryboardOpenUI(trimmed, doc),
    };
  }

  // 8. Visual direction picker
  if (/\b(direction|aesthetic|style options|moods)\b/.test(lower)) {
    return {
      replyText: 'Pick a visual direction below and I will apply its lighting, ground, and typography to your stage:',
      actionKind: 'directions',
      openUiCardCode: synthesizeOfflineDirectionPickerOpenUI(trimmed),
    };
  }

  // 9. General conversational fallback (NEVER hijacks chat into an unwanted build!)
  return {
    replyText: `Got you! Right now we're on Beat ${activeIdx + 1} (${doc.beats.length} beat${
      doc.beats.length > 1 ? 's' : ''
    } total, ${doc.format.aspectRatio}). Tell me if you want to drop a specific 3D object/widget/headline onto this beat, animate what's on screen, or say "Storyboard a video about ..." if you want a full multi-beat film plan.${vaultHint}`,
    actionKind: 'none',
  };
}
