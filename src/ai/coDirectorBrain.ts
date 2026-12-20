import { buildFailureDigest, formatIntentLedger, summarizeRailHistory } from './continuity';
import { buildCacheBlocks, type PromptCacheBlock } from './cachePolicy';
import { formatCreativeBrief } from './creativeBrief';
import { formatDealtGuidance } from './designDealers';
import { getSkillById, renderSkillMarkdown } from '../marketplace/tasteSkillsRegistry';
import { buildMotionStageSystemPrompt, extractOpenUICodeAndReasoning } from '../openui/motionStageLibrary';
import { buildStoryboardSystemPrompt } from '../openui/chatRailLibrary';
import { estimateLayerBoxPct } from '../ops/lintMotionDoc';
import { getReflowFrame } from '../ops/aspectTransform';
import { compactProperties } from './studioEdits';
import { parseAssetLibrary } from '../assets/projectAssetLibrary';
import { recommendStudioVoiceForDoc } from '../audio/voiceCatalog';
import { ensureIntentLedger, stageLayerSchema, type MotionDoc, type ProjectRecord, type StageLayer } from '../types/motionDoc';
import { validValuesLine } from './valueAliases';
import { maskMarkdownFences, readMarkdownFences } from './markdownFences';

export type CoDirectorActionKind = 'none' | 'stage' | 'storyboard' | 'directions' | 'inspect';
export interface ParsedCoDirectorTurn { replyText: string; actionKind: CoDirectorActionKind; openUiCode: string; inCodeBlock: boolean; reasoningCharsStripped: number; validationError?: string }

export function parseRequestedDurationSec(prompt: string): number | null {
  const text = prompt.toLowerCase().replace(/\bone\s+minute\b/g, '1 minute');
  const minutes = text.match(/\b(\d+(?:\.\d+)?)\s*min(?:ute)?s?\b/);
  const seconds = text.match(/\b(\d+(?:\.\d+)?)\s*(?:-\s*)?(?:seconds?|secs?|s)\b/);
  const value = minutes ? Number(minutes[1]) * 60 : seconds ? Number(seconds[1]) : 0;
  return Number.isFinite(value) && value > 0 && value <= 3600 ? value : null;
}

export function parseRequestedFilmDurationSec(prompt: string): number | null {
  const explicitTotal = /\b(?:total\s+(?:duration|runtime)|(?:film|video|reel|movie)\s+(?:duration|runtime)|(?:entire|whole)\s+(?:film|video|reel))\b/i.test(prompt);
  const newFilm = /\b(?:create|make|build|generate|design|propose)\b/i.test(prompt) && /\b(?:film|video|reel|movie|trailer|explainer)\b/i.test(prompt);
  return explicitTotal || newFilm ? parseRequestedDurationSec(prompt) : null;
}

export function parseRequestedBeatCount(prompt: string, currentCount?: number): number | undefined {
  const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, sixteen: 16, twenty: 20 };
  const normalized = prompt.toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|sixteen|twenty)\b/g, (word) => String(numbers[word]));
  const match = normalized.match(/\b(\d+)\s*[- ]?beats?\b/);
  if (!match) return undefined;
  // "One beat at a time" / "1 beat at a time" describes HOW to build, never
  // how long the film is (owner report, Wisp export): the owner's plea to
  // finish one beat at a time was read as a 1-beat film demand and every
  // reply died on "Expected 1 complete beats; received 8".
  if (/^\s+at\s+a\s+time\b/.test(normalized.slice((match.index ?? 0) + match[0].length))) return undefined;
  const prefix = normalized.slice(Math.max(0, (match.index ?? 0) - 45), match.index);
  if (/\b(?:last|first|next|previous|these|those|selected|remaining|final)\s*$/.test(prefix) || /\b(?:fix|inspect|resize|review|check|edit)\b/.test(prefix) && !/\b(?:create|build|make|generate|total|exactly|keep)\b/.test(prefix)) return undefined;
  const value = Number(match[1]);
  if (value < 1 || value > 128) return undefined;
  return currentCount && /\b(add|append)\b/.test(normalized) ? Math.min(128, currentCount + value) : value;
}

export function buildDurationPacingContract(seconds: number | null): string | undefined {
  if (!seconds) return undefined;
  const minimum = Math.max(1, Math.ceil(seconds / 30));
  const maximum = Math.max(minimum, Math.min(128, Math.floor(seconds)));
  return `Requested duration: ${seconds} seconds. Choose ${minimum} to ${maximum} complete beats, with each duration within 1..30 seconds, to serve the narrative and readable content. The final sum must match the requested duration within 0.5 seconds. If the narration cannot fit, revise the plan or explain the conflict; do not silently stretch the film. An explicit owner beat count takes precedence over a suggested count.`;
}

export function isClearScreenCommand(prompt: string): boolean {
  return /^(?:clear|wipe|reset|empty)\s+(?:the\s+)?(?:screen|stage|canvas|all beats)[.!\s]*$/i.test(prompt.trim());
}

export function isTechnicalExplanationRequest(prompt: string): boolean {
  return /\b(?:exact(?:ly)?|specific|precise)\b[^.?!\n]{0,120}\b(?:props?|properties|errors?|syntax|code|validation)\b/i.test(prompt)
    || /\b(?:what|which)\s+(?:exactly\s+)?(?:props?|properties|errors?|syntax)\b/i.test(prompt)
    || /\b(?:show|print|explain|give)\s+(?:me\s+)?(?:the\s+|an?\s+)?(?:exact\s+)?(?:error|code|syntax|property|properties|example|sample)\b/i.test(prompt)
    || /\b(?:show me|explain|tell me)\s+how\s+(?:to|it)\b/i.test(prompt) && /\b(?:code|syntax|props?|properties|example|sample)\b/i.test(prompt)
    || /\bwhy\s+(?:did|does|is|was)\b[^.?!\n]{0,120}\b(?:fail|failed|error|reject|invalid|not work)\b/i.test(prompt)
    || /\bwhat\s+(?:went wrong|happened|was the error|did the provider say)\b/i.test(prompt)
    || /^(?:an?\s+)?(?:example|sample)\b/i.test(prompt.trim());
}

/**
 * Conversation gate (export 12): the owner said "Hey" and the system treated
 * it as a build order — provider attempts burned, a film was committed, and
 * follow-up chat was written into the film's narration. Greetings, small
 * talk, thanks, and meta-conversation about the assistant itself are
 * reply-only: no provider turn, no canvas change, no voice synthesis.
 * Anything carrying a real make/change/inspect request is NOT conversation.
 */
export function isConversationOnlyPrompt(prompt: string): boolean {
  const normalized = prompt.trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ');
  if (!normalized) return true;
  const bare = normalized.replace(/[!?.,\s]+$/, '');
  const pure = new Set([
    'hey', 'hey there', 'hi', 'hi there', 'hello', 'hello there', 'he', 'yo', 'hiya', 'howdy', 'sup', "what's up",
    'good morning', 'good afternoon', 'good evening',
    'ok', 'okay', 'thanks', 'thank you', 'thanks a lot', 'cool', 'great', 'nice', 'got it', 'alright', 'perfect',
    'who are you', 'what are you', 'what can you do', 'how can you help', 'help',
  ]);
  if (pure.has(bare)) return true;
  if (isTechnicalExplanationRequest(prompt) && !/\b(?:please|then|also|now)\s+(?:apply|change|edit|fix|build|create|make|add|remove|replace)\b/i.test(prompt) && !/^(?:apply|change|edit|fix|build|create|make|add|remove|replace)\s+(?:it|this|that|the|my|our|beat|layer|film|canvas)\b/i.test(prompt.trim())) return true;
  // H11: greeting with a name/filler tail ("hey ember", "hi there bot") and
  // "let's talk/chat" variants are conversation, never build orders.
  if (/^(?:hey|hi|hello|yo|hiya|howdy|sup)\b(?:\s+\w+){0,3}$/.test(bare) && !/\b(?:build|make|create|delete|remove|change|add|fix)\b/.test(bare)) return true;
  if (/^(?:hmm|uh|um|well|so|ok|okay)(?:\s+\w+){0,2}\s+(?:let'?s|lets|wanna|want to)\s+(?:talk|chat)\b/.test(normalized)) return true;
  if (/\blet'?s\s+(?:talk|chat)\b/.test(normalized) && bare.length <= 40 && !/\b(?:build|make|create|delete|remove|change|add|fix|edit)\b/.test(normalized)) return true;
  // "Don't build / just talk" is an explicit stop order, even though it names building.
  if (/\b(?:don'?t|do not|never)\s+(?:build|make|change|edit)\b/.test(normalized) || /\bstop building\b/.test(normalized)) return true;
  const sceneQuestion =
    /\b(?:can you see|what(?:'s| is) (?:on|in)|currently on|on the beat|on the stage|on the canvas|my screen)\b/i.test(normalized);
  if (/\b(?:didn'?t|did not|never)\s+(?:print|show|display|say|reply|respond)\b/.test(normalized) || /\bwhat(?:'s| is) going on\b/.test(normalized)) return true;
  if (/\b(?:tell me|show me|explain)\s+(?:exactly\s+)?(?:what|how)\s+(?:i should|to)\s+(?:do|change|edit|fix)\b/.test(normalized) && !/\b(?:please|can you|could you)\s+(?:change|edit|fix|apply)\b/.test(normalized)) return true;
  if (sceneQuestion && !/\b(?:change|edit|fix|add|remove|delete|move|resize|apply|build|make|create)\b/.test(normalized)) return true;
  const metaConversation =
    /\bi (?:only|just) said\b/.test(normalized) ||
    /\bi didn'?t ask (?:for anything|you to build)\b/.test(normalized) ||
    /\bi did not ask (?:for anything|you to build)\b/.test(normalized) ||
    /\bjust (?:wanted|want) to talk\b/.test(normalized) ||
    /\bhave a conversation\b/.test(normalized) ||
    /\bcan (?:we|you) (?:just )?(?:talk|chat)\b/.test(normalized) ||
    /\byou (?:don'?t|do not) know how to\b/.test(normalized) ||
    /\bnot asking (?:you )?to build\b/.test(normalized);
  if (!metaConversation) return false;
  // A meta complaint that also gives a concrete edit ("…delete beat 2") is an edit.
  const concreteEdit = /\b(?:undo|redo|delete|remove|change|edit|fix|add|move|resize|replace|rebuild)\b[^.?!]*\b(?:beat|layer|film|canvas|title|music|voice|text|it|this|that)\b/.test(normalized);
  return !concreteEdit;
}

export function applyClearScreenReset(doc: MotionDoc): MotionDoc {
  return { ...doc, beats: [{ ...doc.beats[0], id: doc.beats[0].id, role: 'hook', durationSec: 3, layers: [], headline: '', voiceoverLine: '', voiceoverAudioDataUrl: undefined, voiceoverDurationSec: undefined }] };
}

export function getBrandOrigin(doc: MotionDoc): 'applicationDefault' | 'user' | 'template' | 'imported' | 'agent' {
  if (doc.brandKit.origin) return doc.brandKit.origin;
  return 'imported';
}

const WIDGET_DESCRIPTIONS: Record<string, string> = {
  PromptSearchBar: 'Interactive AI prompt/search bar with animated typed query.',
  AudioWaveform: 'Animated multi-bar audio spectrum / voice waveform.',
  BarChartCard: 'Animated vertical bar chart card with labeled data bars.',
  LineChartCard: 'Animated trend line chart card with plotted series.',
  ProgressRing: 'Circular progress ring gauge with percentage readout.',
  CountdownTimer: 'Live countdown timer card (days, hours, minutes, seconds).',
  OdometerStat: 'Rolling numeric odometer / counter stat card.',
  CodeCollabWindow: 'Code editor window with multi-cursor collaboration.',
  BrowserFrame: 'Clean browser window frame showcasing UI or web content.',
  NotificationToast: 'Floating notification / alert toast pill.',
  ChatBubbleThread: 'Animated chat message thread.',
  ChecklistCard: 'Interactive checklist / task progress card.',
  PricingTierCard: 'Product pricing tier comparison card.',
  TimelineStepRail: 'Multi-step horizontal or vertical timeline rail.',
};

export function describeLayerForAI(layer: StageLayer): string {
  const customDesc = layer.description?.trim() ? ` (${layer.description.trim()})` : '';
  if (layer.kind === 'media') {
    const filled = Boolean(layer.mediaUrl && layer.mediaKind !== 'placeholder');
    const srcLabel = !layer.mediaUrl
      ? 'none'
      : layer.mediaUrl.startsWith('data:')
        ? '[uploaded file]'
        : layer.mediaUrl;
    return `Media slot "${layer.placeholderLabel || layer.name}"${customDesc}: ${
      filled ? `FILLED (${layer.mediaKind}, src=${srcLabel})` : 'EMPTY placeholder awaiting image/GIF/video'
    }, shape=${layer.mediaShape ?? 'rounded'}, fit=${layer.mediaFit ?? 'cover'}, aspect=${layer.mediaAspectRatio ?? 'auto'}.`;
  }
  if (layer.kind === 'widget') {
    const wk = layer.widgetKind ?? 'Widget';
    const baseDesc = WIDGET_DESCRIPTIONS[wk] ?? `2D Motion Widget (${wk})`;
    const wd = layer.widgetData;
    const parts = [
      layer.widgetTitle ? `title="${layer.widgetTitle}"` : '',
      wd?.primaryText ? `primaryText="${wd.primaryText}"` : '',
      wd?.secondaryText ? `secondaryText="${wd.secondaryText}"` : '',
      wd?.items?.length ? `items=${JSON.stringify(wd.items.slice(0, 6))}` : '',
      wd?.values?.length ? `values=${JSON.stringify(wd.values.slice(0, 8))}` : '',
    ].filter(Boolean);
    return `${baseDesc}${customDesc}${parts.length ? ` Props: ${parts.join(', ')}` : ''}`;
  }
  if (layer.kind === 'model3d') {
    const mode = layer.glbDataUrl
      ? 'Custom uploaded GLB 3D model'
      : layer.assembly3d
        ? `3D Assembly (${layer.assembly3d})`
        : layer.primitiveShape
          ? `3D Primitive (${layer.primitiveShape})`
          : '3D Object';
    return `${mode} "${layer.name}"${customDesc}.`;
  }
  if (layer.kind === 'vector' || layer.kind === 'shape') {
    const pathLen = layer.vectorPathData ? `${layer.vectorPathData.length} chars SVG path` : 'geometric shape';
    return `${layer.kind === 'vector' ? 'Custom vector artwork' : 'Shape'} "${layer.name}"${customDesc} (${pathLen}, role=${layer.layerRole ?? 'foreground'}).`;
  }
  if (layer.kind === 'text') {
    return `Text "${(layer.text ?? '').slice(0, 80)}"${customDesc} (${layer.fontSizeMu}mu).`;
  }
  if (layer.kind === 'metric') {
    return `Metric stat "${layer.metricValue ?? ''}" (${layer.metricLabel ?? ''})${customDesc}.`;
  }
  return `${layer.kind} layer "${layer.name}"${customDesc}.`;
}

const COMMON_LAYER_KEYS = new Set([
  'id', 'kind', 'name', 'layerRole', 'x', 'y', 'z', 'widthPct', 'heightScale', 'scale', 'rotationDeg', 'opacity',
  'cardChrome', 'entrance', 'easing', 'entranceDurationSec', 'exitAnimation', 'exitDurationSec', 'loopMotion', 'loopSpeed',
  'inSec', 'outSec', 'delaySec', 'delayBeats', 'soundCue', 'soundVolume', 'soundPitch', 'morphId', 'groupId',
  'autoLayout', 'layoutParentId', 'layoutWeight', 'alignSelf', 'margin', 'containerCoordinates', 'autoContrastOnBeatGround', 'audioReactive', 'locked', 'motionTarget', 'motionKeyframes', 'parentLayerId',
  'parentFollow', 'motionConstraints', 'pathMotion', 'motionModifiers', 'pathMorph', 'wordTimingsSec', 'wordTimingSource',
  'particleBurst', 'rig', 'rigJointId', 'rigPartId', 'rigClipTimeSec', 'componentId', 'componentSourceId',
  'shadow', 'blurPx', 'backdropBlurPx', 'glassmorphic', 'blendMode', 'easingBezier', 'states', 'isReplaceableSlot', 'componentRef', 'colorMode', 'componentSlots', 'slotValues', 'slots', 'overrides',
  'frameDecoration', 'revealEffect', 'revealSeed', 'clipContent', 'cornerRadiusPx', 'scrollX', 'scrollY', 'stickyEdge',
  'layoutShrunk', 'generative', 'physics2d', 'motionBlur', 'trackMatte', 'hideMatteSource', 'spring', 'description', 'rot3dZ', 'zDepth', 'perspectivePx',
  'rovingKeyframes', 'timeRemap', 'expressions',
]);

const KIND_LAYER_KEYS: Record<string, Set<string>> = {
  text: new Set(['text', 'textRole', 'align', 'fontSizeMu', 'fontWeight', 'colorTone', 'customColor', 'boxStyle', 'cursorStyle', 'cursorColor', 'textPathData', 'textPathStart', 'textPathTracking', 'textPathAlign', 'textPathFlip', 'kerningMode', 'kerningPairs', 'textMaskMode', 'textMaskPaint', 'fontFamilyOverride', 'lineHeight', 'lineHeightOverride', 'fontStyleOverride', 'textCaseOverride', 'fontAxisWeight', 'fontAxisWidth', 'fontAxisSlant', 'textRangeAnimator', 'letterSpacingEm', 'rollStyle']),
  metric: new Set(['metricValue', 'metricLabel', 'countUp', 'align', 'fontSizeMu', 'fontWeight', 'colorTone', 'customColor', 'boxStyle', 'rollStyle', 'fontFamilyOverride', 'lineHeightOverride', 'fontStyleOverride', 'textCaseOverride', 'fontAxisWeight', 'fontAxisWidth', 'fontAxisSlant', 'letterSpacingEm', 'textRangeAnimator']),
  widget: new Set(['widgetKind', 'widgetTitle', 'widgetData', 'widgetCornerRadius', 'widgetPadding', 'widgetBgColor', 'widgetBorderColor', 'widgetBorderOpacity', 'widgetAreaFill', 'widgetArcSpanDeg', 'colorTone', 'customColor']),
  shape: new Set(['shapeKind', 'fillMode', 'colorTone', 'customColor', 'particleConfig']),
  vector: new Set([
    'vectorPrimitive', 'vectorPathData', 'vectorClipPathData', 'vectorFillRule', 'vectorNodeTypes', 'vectorNodeKeys', 'vectorMaskMode',
    'vectorMaskOpacity', 'vectorMaskPaint', 'vectorSymbolId', 'vectorSymbolSourceId', 'vectorSourceIds', 'vectorViewBox',
    'vectorFill', 'vectorStroke', 'vectorStrokeWidth', 'vectorNonScalingStroke', 'vectorStrokeLinecap', 'vectorStrokeLinejoin', 'vectorMiterLimit',
    'vectorDashOffset', 'vectorDashOffsetTo', 'vectorDashArray', 'vectorMaskReveal', 'vectorMaskRevealStart', 'vectorMaskRevealEnd', 'vectorTrimStart', 'vectorTrimEnd', 'vectorTrimAnimated', 'vectorPoints',
    'vectorInnerRadius', 'vectorCornerRadius', 'vectorOuterRadius', 'vectorArcStart', 'vectorArcEnd', 'vectorTurns',
    'vectorWaves', 'vectorAmplitude', 'vectorMacro', 'vectorMacroParams', 'vectorRepeaterCopies', 'vectorRepeaterRotation', 'vectorRepeaterScale',
    'vectorRepeaterOpacityEnd', 'vectorRoughness', 'vectorSeed', 'vectorSemanticParts', 'vectorModifiers', 'vectorFills', 'vectorStrokes', 'vectorCornerSmoothing', 'vectorOuterGlow', 'vectorInnerShadow', 'colorTone', 'customColor',
  ]),
  logo: new Set(['logoDataUrl', 'logoAspectRatio', 'logoCaption']),
  media: new Set(['mediaKind', 'mediaUrl', 'placeholderLabel', 'description', 'mediaShape', 'mediaCornerRadius', 'mediaFit', 'mediaAspectRatio', 'mediaZoom', 'mediaOffsetX', 'mediaOffsetY', 'mediaLoop', 'mediaMuted', 'mediaTrimStartSec', 'mediaPlaybackRate', 'mediaClipPathData']),
  icon: new Set(['iconSlug', 'colorTone', 'customColor']),
  adjustment: new Set(['adjustment']),
  duplicator: new Set(['duplicatorDistribution', 'duplicatorItems', 'duplicatorColumns', 'duplicatorRadiusPct', 'duplicatorItemSizePct', 'duplicatorOrbitSpeed', 'duplicatorDepthBlur', 'orbitAngularSpeedDegPerSec', 'radiusXPct', 'radiusYPct', 'duplicatorPathLayerId', 'duplicatorPathLoop', 'duplicatorPathOrient']),
  cursor: new Set(['cursorTargetLayerId', 'cursorArriveSec', 'cursorClick', 'cursorChoreography', 'colorTone', 'customColor']),
  connector: new Set(['connectorFromLayerId', 'connectorToLayerId', 'connectorPulse', 'connectorWidthPx', 'colorTone', 'customColor']),
  rig_anchor: new Set(['colorTone', 'customColor']),
  rig_joint: new Set(['colorTone', 'customColor']),
  rig_part: new Set(['vectorPrimitive', 'vectorPathData', 'vectorViewBox', 'vectorFill', 'vectorStroke', 'vectorStrokeWidth', 'vectorNonScalingStroke', 'colorTone', 'customColor']),
  model3d: new Set([
    'assembly3d', 'thingInstance', 'partTemplates3d', 'parts3d', 'shaderPreset', 'customVertexShader', 'customFragmentShader',
    'shaderIntensity', 'shaderSpeed', 'scene', 'asset', 'params', 'material3d', 'rot3dX', 'rot3dY', 'rot3dZ', 'zDepth', 'perspectivePx', 'spinSpeed', 'castShadow3d', 'explode3d', 'exposure3d', 'keyLightIntensity3d', 'shadowSoftness3d',
    'glbDataUrl', 'primitiveShape', 'knotP', 'knotQ', 'primitiveColor', 'bevelRadius', 'emissiveColor', 'emissiveIntensity', 'transmission', 'renderPlane', 'envPreset', 'envIntensity', 'envBounceColor', 'envBounceIntensity',
    'tipFade', 'alphaMaskSvgPath', 'surfaceRelief', 'surfaceGradient', 'surfaceMap', 'pbr', 'deform3d', 'faceDecals',
    'swarmFormation', 'particleCount', 'particleTier', 'particleShape3d', 'particleSize', 'particlePalette', 'swarmSource',
    'pointSamplingMode', 'pointOpacity', 'pointFresnelBoost', 'edgeEmphasis', 'earthSilhouetteDots', 'colorGradient', 'depthFade', 'vectorSeed',
    'backfaceOpacity', 'swarmTargetShape', 'formationProgress', 'materialGraph', 'splinePath3dPoints', 'splinePath3dDurationSec',
    'geometryPathData', 'vectorMacro', 'vectorMacroParams', 'extrudeDepth', 'bevelSize', 'bevelThickness', 'bevelSegments', 'subdivisions', 'latheProfile',
    'tubePoints', 'tubeRadius', 'tubeTaper', 'frameId', 'csgOperation', 'csgBaseShape', 'csgToolShape', 'csgToolOffset',
    'csgToolScale', 'geometrySegments', 'text', 'text3dString', 'text3dFontFamily', 'text3dFontSize', 'fontWeight', 'fontAxisWeight', 'letterSpacingEm', 'fontStyleOverride',
    'explodeProgress', 'glbClipName', 'glbClipIndex', 'glbClipProgress', 'glbClipMode', 'glbClipSpeed', 'glbNodeOverrides',
  ]),
};

const STRICT_3D_KEY_RE = /^(?:mesh3d|primitive3d|deform3d|group3d|parts3d|partTemplates3d|assembly3d|material3d|rot3d|castShadow3d|glbDataUrl|primitiveShape|primitiveColor|faceDecals|swarm|particleCount|particleTier|particleShape3d|splinePath3d|thingInstance|camera3dPath|thingDefinitions|splatBackground)/i;

/**
 * Serializes a MotionDoc for AI context: filters each layer's properties strictly by `layer.kind`
 * and omits all 3D-only properties (`mesh3d*`, `primitive3d*`, `deform3d`, `group3d*`, `camera3dPath`,
 * `thingDefinitions`, `splatBackground`) when `dimensionProfile === '2d'`.
 */
export function serializeDocForAi(
  doc: MotionDoc,
  dimensionProfile?: '2d' | '2d+3d' | '3d'
): Record<string, unknown> {
  const profile = dimensionProfile ?? doc.dimensionProfile ?? (doc.renderMode === '2dMinimal' ? '2d' : '2d+3d');
  const is2dOnly = profile === '2d';

  const filterLayer = (layer: StageLayer): Record<string, unknown> => {
    const allowedKindKeys = KIND_LAYER_KEYS[layer.kind] ?? new Set<string>();
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(layer as Record<string, unknown>)) {
      if (value === undefined) continue;
      if (is2dOnly && STRICT_3D_KEY_RE.test(key)) continue;
      if (!COMMON_LAYER_KEYS.has(key) && !allowedKindKeys.has(key)) continue;
      if (is2dOnly && layer.kind === 'model3d' && allowedKindKeys.has(key)) continue;
      out[key] = value;
    }
    return out;
  };

  const bg: Record<string, unknown> = { ...doc.background };
  if (is2dOnly) {
    delete bg.splatBackground;
    delete bg.floorReflection;
    delete bg.floorMode;
    delete bg.reflectionEnv;
    delete bg.lightingRig;
  }

  const result: Record<string, unknown> = {
    title: doc.title,
    templateId: doc.templateId,
    tasteSkillId: doc.tasteSkillId,
    dimensionProfile: profile,
    motionSignature: doc.motionSignature,
    renderMode: doc.renderMode,
    format: doc.format,
    background: bg,
    typography: doc.typography,
    brandKit: doc.brandKit,
    audio: doc.audio,
    locks: doc.locks,
    globalLayers: (doc.globalLayers ?? []).map((layer) => ({ ...filterLayer(layer), placement: layer.placement, ...(layer.beatRange ? { beatRange: layer.beatRange } : {}) })),
    // v0.12.12 Part 3.3: full document-root read scope — every setting
    // patchDocument can touch is visible to the agent before it patches.
    ...(doc.foregroundSplitZ !== undefined ? { foregroundSplitZ: doc.foregroundSplitZ } : {}),
    ...(doc.motionBlur ? { motionBlur: doc.motionBlur } : {}),
    componentDefinitions: (doc.componentDefinitions ?? []).map((def) => ({ id: def.id, name: def.name })),
    rigDefinitions: (doc.rigDefinitions ?? []).map((def) => ({ id: def.id, name: def.name, kind: def.kind })),
    ...(is2dOnly ? { thingDefinitionIds: (doc.thingDefinitions ?? []).map((def) => def.id) } : {}),
    beats: doc.beats.map((beat) => {
      const camera: Record<string, unknown> = { ...beat.camera };
      if (is2dOnly) {
        delete camera.splinePoints;
        delete camera.lookAt;
      }
      return {
        ...beat,
        camera,
        layers: beat.layers.map(filterLayer),
      };
    }),
  };

  if (!is2dOnly) {
    if (doc.camera3dPath) result.camera3dPath = doc.camera3dPath;
    if (doc.thingDefinitions?.length) result.thingDefinitions = doc.thingDefinitions;
  }

  return result;
}

export function buildSceneAwarenessSnapshot(doc: MotionDoc, beatId: string | null, layerId: string | null, userPrompt = '', assetLibrary?: unknown): string {
  const requested = [...userPrompt.matchAll(/\bbeat\s*(\d+)\b/gi)].map((match) => doc.beats[Number(match[1]) - 1]?.id).filter(Boolean);
  const detailed = new Set([beatId ?? doc.beats[0]?.id, ...requested]);
  const unbrandedBlank = getBrandOrigin(doc) === 'applicationDefault' && doc.beats.every((beat) => !beat.layers.length && !beat.headline);
  const library = assetLibrary ? parseAssetLibrary(assetLibrary) : { assets: [] };
  const sanitize = (value: unknown): unknown => {
    if (typeof value === 'string') return value.startsWith('data:') ? '[uploaded asset; use its persistent reference]' : value.length > 4500 ? `[${value.length} characters; use VectorEdit or request inspection rather than copying this opaque value]` : value;
    if (Array.isArray(value)) return value.map(sanitize);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([key]) => !/dataurl|peaks/i.test(key)).map(([key, item]) => [key, sanitize(item)]));
    return value;
  };
  return JSON.stringify({
    project: { title: doc.title, format: doc.format, renderMode: doc.renderMode, dimensionProfile: doc.dimensionProfile, reflowFrame: getReflowFrame(doc.format.aspectRatio), brandOrigin: getBrandOrigin(doc), brand: unbrandedBlank ? { origin: 'applicationDefault', instruction: 'No owner brand has been supplied. Choose an intentional palette and typography for the brief.' } : sanitize(doc.brandKit), background: doc.background, typography: doc.typography, audio: sanitize(doc.audio), locks: doc.locks },
    selectedBeatId: beatId, selectedLayerId: layerId,
    globalLayers: (doc.globalLayers ?? []).map((layer) => ({ ...sanitize(compactProperties(layer, stageLayerSchema.parse({ id: layer.id, kind: layer.kind }))) as object, id: layer.id, kind: layer.kind, placement: layer.placement, ...(layer.beatRange ? { beatRange: layer.beatRange } : {}), summary: describeLayerForAI(layer), selected: layer.id === layerId })),
    geometryNotice: 'Bounds are measured SVG ink bounds where available and otherwise conservative layout estimates, not proof of visual quality. Intentional intra-object overlap is valid; keep artwork clear of reading areas.',
    uploadedAssets: library.assets.filter((a) => a.status === 'active').map((a) => ({ assetId: a.id, name: a.name, kind: a.kind, status: a.status })),
    assets: [...doc.beats.flatMap((beat) => beat.layers), ...(doc.globalLayers ?? [])].filter((layer) => layer.glbDataUrl || layer.logoDataUrl).map((layer) => ({ assetLayerId: layer.id, name: layer.name, kind: layer.kind, assembly: layer.assembly3d, instruction: 'Reference this uploaded asset; do not invent or copy its binary data.' })),
    beats: doc.beats.map((beat, index) => ({ id: beat.id, number: index + 1, name: beat.displayName, role: beat.role, durationSec: beat.durationSec, locked: beat.locked, ...(detailed.has(beat.id) ? { transitionOut: beat.transitionOut, cameraPreset: beat.camera.preset, cameraMove: beat.camera.move, cameraMoveAmount: beat.camera.moveAmount, focalLengthMm: beat.camera.focalLengthMm, staggerMode: beat.staggerMode, staggerStepSec: beat.staggerStepSec, backgroundOverride: beat.backgroundOverride?.enabled ? beat.backgroundOverride : undefined, layout: beat.layout, voiceoverLine: beat.voiceoverLine } : {}), layers: beat.layers.map((layer) => detailed.has(beat.id) ? { ...sanitize(compactProperties(layer, stageLayerSchema.parse({ id: layer.id, kind: layer.kind }))) as object, id: layer.id, kind: layer.kind, summary: describeLayerForAI(layer), bounds: estimateLayerBoxPct(layer, doc.format.aspectRatio), selected: layer.id === layerId } : { id: layer.id, kind: layer.kind, name: layer.name, summary: describeLayerForAI(layer) }) })),
  });
}

/**
 * Foundation audit §4.4: chunk auto-continue rounds used to re-send up to
 * 7,000 chars of rail history although the only new fact the model needs is
 * what is already committed. This compact summary (one line per beat) replaces
 * history on continuation rounds — same continuity, a fraction of the fare.
 */
export function formatCommittedBeatsSummary(doc: MotionDoc): string {
  const totalSec = doc.beats.reduce((sum, beat) => sum + beat.durationSec, 0);
  const lines = doc.beats.map((beat, index) => {
    const vo = (beat.voiceoverLine ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const name = beat.displayName ? ` "${beat.displayName}"` : '';
    return `- Beat ${index + 1} (${beat.role}, ${beat.durationSec}s, ${beat.layers.length} layers${name})${vo ? `: "${vo}"` : ''}`;
  });
  const text = [`Film so far: ${doc.beats.length} beat(s) committed, ${totalSec.toFixed(1)}s total. Do not repeat or rebuild these beats.`, ...lines].join('\n');
  return text.length > 2600 ? `${text.slice(0, 2600)}…` : text;
}

/** Owner/editor manual edits since the agent last acted — so Plan/Build never
 * overwrites or contradicts hand work. Reads opLog (source 'user'/'system'). */
export function formatRecentManualEdits(project: ProjectRecord, maxEntries = 12): string {
  const ops = (project.opLog ?? []).filter((e) => e.source === 'user' || e.source === 'system').slice(-maxEntries);
  if (!ops.length) return '';
  const lines = ops.map((e) => `- ${e.summary} (${e.action}, QA ${Math.round(e.qaScoreAfter)}/100)`);
  return ['OWNER MANUAL EDITS (made by hand in the Editor — treat as ground truth; do not undo, rebuild or contradict them):', ...lines].join('\n');
}

export function formatRecentRailHistory(project: ProjectRecord, maxTurns = 20): string {
  void maxTurns;
  // Phase 5.5: structured compaction instead of raw truncation. Approvals and
  // explicit decisions are always preserved as digest lines; recent turns stay
  // verbatim within budget. Nothing is silently dropped — see summarizeRailHistory.
  const summary = summarizeRailHistory(project.rail.filter((entry) => entry.role === 'user' || entry.role === 'agent'), 7000);
  return [project.blueprint?.approved ? `Approved design intent: ${project.blueprint.shotsSummary.slice(0, 3000)}` : '', summary.text].filter(Boolean).join('\n\n') || '(No conversation yet.)';
}

export function formatActiveTasteSkillLock(doc: MotionDoc): string {
  if (!doc.tasteSkillId) return '';
  const skill = getSkillById(doc.tasteSkillId);
  if (!skill) return '';
  const componentSheet = skill.components.map((c) => c.id).join(', ');
  const staggerStepSec = skill.beatDefaults?.staggerStepSec ?? skill.motionSignature.staggerSec;
  const ownerBrandLine =
    doc.brandKit.origin === 'user'
      ? `COLOR OVERRIDE: Owner chose their own Brand Colors (accent=${doc.brandKit.accent}, secondary=${doc.brandKit.secondary}) — use the owner's brand accents instead of the Skill's default accent while keeping the Skill's grid, plates, typography, radii & Motion Signature.`
      : '';
  return [
    `## ACTIVE TASTE SKILL LOCK: ${skill.name} (${skill.id})`,
    `Profile: ${skill.dimensionProfile} | BG: ${skill.backgroundPreset} | StageMood: ${skill.stageMood} (LOCKED: follow the Skill polarity rhythm; deliberate Light/Dark/Accent beats, never random ping-pong).`,
    ownerBrandLine,
    'WCAG AA (>= 4.5:1): Never emit low-contrast mid-gray text (#6F6C6A, #7C818B, #818181), dark ink on dark stages, or pale ink on light stages.',
    `Motion Signature: entrance="${skill.motionSignature.entrance}", easing="${skill.motionSignature.easing}", transitionOut="${skill.motionSignature.transitionOut}", staggerStepSec=${staggerStepSec}. Follow this single Motion Signature curve; do NOT mix random bouncy entrances or transition roulette.`,
    componentSheet ? `componentRef IDs: ${componentSheet}. Stamps accept colorMode=auto|light|dark; auto follows the beat/stage.` : '',
    'Do NOT stamp an M2 Logo layer unless the owner asks for it.',
    renderSkillMarkdown(skill, { lean: true, inline: true }),
  ].filter(Boolean).join('\n');
}

export function buildCoDirectorCacheBlocks(opts: { project: ProjectRecord; selectedBeatId: string | null; selectedLayerId: string | null; userPrompt?: string; hasVisionImageAttached?: boolean; snapshotDescription?: string }): PromptCacheBlock[] {
  const { project, selectedBeatId, selectedLayerId, userPrompt = '' } = opts;
  const engineDsl = [
    '# M2M Co-Director',
    'Read subject/audience/intent; choose composition, geometry, type, palette and sound. Original editable artwork; never a fixed catalog.',
    'no mandatory layout/camera/palette/music/pacing/headline/CTA. Repeat only for identity; no filler or invented stats. No M2 Logo unless asked.',
    '3D = procedural Primitive3D/Extrude3D/Sheet3D/Lathe3D/Tube3D/CSG3D/Text3D, VoxelSwarm3D, supported rigs/threeWorld, uploaded CustomGlb. No retired assemblies, arbitrary meshes, generic sphere/orbit duplicators or invented GLB bytes.',
    getBrandOrigin(project.doc) === 'applicationDefault' ? 'The palette is an application default, not an owner-supplied brand. You may create a suitable original palette and type direction for a new design.' : 'Preserve the owner/template/imported brand unless the owner asks for a redesign.',
    'Non-audio edits preserve sound/silence. New films get deliberate sound or silence. Never claim unreported generation/search/synthesis.',
    opts.hasVisionImageAttached ? `A canonical rendered image is attached. ${opts.snapshotDescription ?? 'It depicts the specified beat/frame, not every beat in the film.'} Judge that image and the structured facts, and distinguish observation from inference.` : 'NO VISUAL IMAGE IS ATTACHED: structured scene data only. Do not claim seeing, checking or taking a screenshot; request visual inspection explicitly. Diagrams/bounds are not visual proof.',
    'Questions: no changes. Edits: one openui-stage fence, root=EditBatch(...); new films may use MotionVideo with Scene/Layer. App receipts, not claims, verify application.',
    'CONVERSATION: greetings/thanks/small talk/questions/behavior complaints = reply-only; no EditBatch/MotionVideo or copying chat/apologies into titles, text or voiceoverLine. Build only for explicit make/change/inspect/plan.',
    'CAMERA: nested in patchBeat/createBeat (moveAmount 0.35-0.6; 0.7-1.0 for drama; one move/beat; never repeat 3 unless asked; static type beats OK). Never claim camera access is unavailable.',
    'NARRATION: voiceoverLine = spoken words only; no "music only", "no voiceover", "on-screen text:", directions, captions or notes. Silent: empty, voiceover off, note in soundPlan/reply. Narrated: one speakable line/beat.',
    'NUMERIC MOTION: hero numbers move; MetricLayer/OdometerStat for prizes/totals/%/counts (keep prefix/commas/suffix: "$100,000+", "51M+", "84,210"); CountdownTimer for deadlines (primaryText headline, secondaryText date, [days,hours,minutes,seconds]); Typewriter only for short typed lines.',
    'HIGHLIGHTS/LABELS: prefer native text boxStyle for pills; separate art/text pairs share groupId (centered/padded, art below text). No floating labels.',
    'STACKING (z): background -20..0, art 0..40, text/labels above art (parent z +5..15). Avoid all z:0 except flat posters; equal z paints in array order.',
    'PLAIN LANGUAGE: never mention EditBatch/OpenUI/StudioEdit/IDs/tokens/floors/briefs/scores/providers/models/JSON/validation unless asked for technical detail/examples. Technical examples: normal fences (json/js); only openui-stage is executable. Say what changed in 1–2 plain sentences.',
    'Storyboard: one openui-storyboard fence (proposals until approved). Aesthetics: alternatives or openui-directions, never stage changes. Reference video cloning needs an attached visual image and vision-capable model; otherwise direct to BYOK Vault. Never claim visual observations from text alone.',
    'Inspection: one openui-inspect fence {"beatId":"persistent-id","frameProgress":0.55}; no claims before results.',
    'Composition: no artwork/lines over text; grid x 8-92; labels INSIDE/ABOVE their shape, same groupId; grouped illustration (2-4 layers), no loose primitives/heavy outlines; >=2 text sizes/beat. Script is not audio until synthesized.',
    'Safety & Assets: preserve IDs, unrelated props, media, locks. No JS/fake URLs (owner media URLs OK). `uploadedAssets` (`assetId`, `name`): use exact `assetId` in createLayer/patchLayer. Ops: `deleteAsset ["<assetId>"] "{}"`; `duplicateLayer ["<layerId>"]` options count/patches; `arrangeCircular ["<seedLayerId>"]` options cx/cy/radiusPct/touching/autoFillCount; `groupLayers ["<id1>","<id2>"]` options groupId/parentLayerId. Capability questions: plain text, no EditBatch.',
    'STRICT BATCH: options = strict JSON object, no doubled quotes/trailing commas; expectedBeatCount = EditBatch arg 2. Camera: `camera:{preset,move,focalLengthMm}`. Rig anchor: `<beatId>-rig-<rigId>-root`. Rejection: re-emit COMPLETE batch/current chunk.',
    validValuesLine(),
    'BEAT PROPS (patchBeat/createBeat): durationSec, transitionOut (see validValues), camera {preset, zoom, pitchX, yawY, focalLengthMm 16..200, move, moveAmount 0..1, focusDistance 0..1, aperture 1.2..16, dof 0..1, nearPlane 0.002..1, farPlane 5..500, splineStops 2..16 (atPct/position/lens/aperture/dof/focus/lookAt/easing), lookAtTarget/focusTarget {layerId, partId?}}, childEntrance/childExit, staggerMode/staggerStepSec, backgroundOverride {enabled, stageMood, family, preset, customBgColor}, layout, isHero, calloutPill, metricValue/metricLabel, beatVoice, voiceoverDeliveryNote. COMPONENTS: defineComponent saves a group; stampComponent instances it across beats; replaceComponent updates all instances. LAYOUT MACROS: layoutRing, layoutFan, layoutBentoGrid, measureBeatTelemetry, inspectLayer. RIGS: setRig {rig:{rigId, dimension: 2d|3d, poseId, clipId, jointAngles}}, setRigPose, defineRig (mascot/rig only when asked or character-led). COMPOUNDS: setDeviceScene {device:{scene, title, body, price, labels}}; particleBurst for asked-for confetti/celebration only. BACKGROUNDS: patchProject background from the StageConfig catalog, or a custom ground via solid customBgColor #RRGGBB (color alone selects solid); a full-bleed layer uses layerRole "background", x 50, y 50, widthPct 130 (wide roles/world up to 500).',
    'GLOBAL LAYERS: __global__ is a separate createLayer destination; other layer ops target the persistent global ID.',
    'PHASE 1: inspectSkillCatalog → composeBeatFromSceneTree (SceneTree+HeroCanvas) / composeBeatsFromSceneTrees (batch 3–5 beats) → measureSceneLayout; reflowFilmOrientation; replace via replaceBeatAtomic only (single-Undo). Review: renderStoryboardContactSheet → one runVisionStoryboardCritic (≤3 findings) → replaceBeatAtomic — never a text-Judge retry loop per beat.',
    'Plan-UI strings (APPROVE TO BUILD, END OF PLAN, Reject to revise, Approve this plan) must never appear in film copy — titles, on-screen text, voiceoverLine.',

    'MOTION: hero art gets a real moment — setMotionModifiers for pulse, setMotionKeyframes for spring/pose. Follow single Motion Signature; no random entrances/transition roulette. inSec/outSec = lifetime (delaySec aliases start); exitAnimation + transitionOut for joins.',
  ].filter(Boolean).join('\n\n');

  const tasteSkill = formatActiveTasteSkillLock(project.doc);

  const sessionPrefix = [
    formatIntentLedger(ensureIntentLedger(project.intentLedger), project.doc),
    project.creativeBrief ? formatCreativeBrief(project.creativeBrief) : '',
    project.creativeBrief ? formatDealtGuidance(project.creativeBrief, project.doc) : '',
  ].filter(Boolean).join('\n\n');

  const turnDelta = [
    buildDurationPacingContract(parseRequestedFilmDurationSec(userPrompt)) ?? '',
    parseRequestedBeatCount(userPrompt, project.doc.beats.length) ? `Expected final beat count: ${parseRequestedBeatCount(userPrompt, project.doc.beats.length)}. Complete every referenced beat; do not report partial content as fulfilled.` : '',
    buildFailureDigest(project.aiFlightLog),
    '',
    formatCommittedBeatsSummary(project.doc),
    formatRecentManualEdits(project),
    buildMotionStageSystemPrompt({ editMode: true, currentOpenUiProgram: buildSceneAwarenessSnapshot(project.doc, selectedBeatId, selectedLayerId, userPrompt, project.assetLibrary), lockedSummary: [], withGoldExamples: true }),
    /\b(storyboard|plan|blueprint)\b/i.test(userPrompt) ? buildStoryboardSystemPrompt({ aspectRatio: project.doc.format.aspectRatio, renderMode: project.doc.renderMode }) : '',
    /\b(style|direction|vibe|option|mood|clarify|choose)\b/i.test(userPrompt)
      ? 'INTERACTIVE DIRECTION CARDS: when offering creative choices before building, you may return a ```directions block with DirectionPicker(DirectionOption(...)) or ClarifyChoice(...) so the owner can click an option directly.'
      : '',
  ].filter(Boolean).join('\n\n');

  return buildCacheBlocks({ engineDsl, tasteSkill, sessionPrefix, turnDelta });
}

export function buildCoDirectorSystemPrompt(opts: { project: ProjectRecord; selectedBeatId: string | null; selectedLayerId: string | null; userPrompt?: string; hasVisionImageAttached?: boolean; snapshotDescription?: string }): string {
  return buildCoDirectorCacheBlocks(opts).map((block) => block.text).join('\n\n');
}

function classify(tag: string, code: string): CoDirectorActionKind {
  const language = tag.trim().toLowerCase();
  if (/^(?:openui[-_])?inspect$/.test(language)) return 'inspect';
  if (/^(?:openui[-_])?storyboard$/.test(language)) return 'storyboard';
  if (/^(?:openui[-_])?directions$/.test(language)) return 'directions';
  if (/^(?:openui(?:[-_](?:lang|stage|code))?|stage|edit)$/.test(language)) return 'stage';
  // Explicit Markdown languages (json, js, text, etc.) are examples, not transactions.
  if (language) return 'none';
  const first = code.split(/\r?\n/).map((line) => line.trim()).find((line) => line && !line.startsWith('//')) ?? '';
  if (/^(?:[\w$]+\s*=\s*)?(?:StoryboardBlueprint|BeatRow)\s*\(/.test(first)) return 'storyboard';
  if (/^(?:[\w$]+\s*=\s*)?(?:DirectionPicker|DirectionOption|ClarifyChoice)\s*\(/.test(first)) return 'directions';
  return (/^(?:[\w$]+\s*=\s*)?(?:EditBatch|MotionVideo|Scene|Layer|StageConfig|Beat|VectorLayer|LogoLayer|TextLayer|AudioMix|VoiceConfig|CameraShot)\s*\(/.test(first)
    || (/^[\w$]+\s*=\s*(?:StudioEdit|VectorEdit)\s*\(/.test(first) && /(?:^|\n)\s*root\s*=\s*EditBatch\s*\(/.test(code))) ? 'stage' : 'none';
}

export function parseCoDirectorStream(raw: string): ParsedCoDirectorTurn {
  let reasoningCharsStripped = 0;
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, (match) => { reasoningCharsStripped += match.length; return ''; });
  const unclosed = text.search(/<think>/i);
  if (unclosed >= 0) { reasoningCharsStripped += text.length - unclosed; text = text.slice(0, unclosed); }
  const fences = readMarkdownFences(text);
  const actions = fences.filter((fence) => classify(fence.tag, fence.code) !== 'none');
  const withoutActions = () => {
    let cursor = 0; const parts: string[] = [];
    for (const action of actions) { parts.push(text.slice(cursor, action.start)); cursor = action.end; }
    parts.push(text.slice(cursor));
    return parts.join('\n').trim();
  };
  if (actions.length > 1) return { replyText: withoutActions(), actionKind: 'none', openUiCode: '', inCodeBlock: false, reasoningCharsStripped, validationError: 'Return one complete action block per response. No ambiguous multi-block transaction was applied.' };
  if (actions.length === 1) {
    const action = actions[0];
    return { replyText: withoutActions(), actionKind: classify(action.tag, action.code), openUiCode: action.code.trim(), inCodeBlock: !action.closed, reasoningCharsStripped };
  }
  const outsideFences = maskMarkdownFences(text, fences);
  const first = outsideFences.search(/^[\w$]+\s*=\s*[A-Z][\w$]*\s*\(/m);
  if (first >= 0) {
    const nextFence = fences.find((fence) => fence.start > first)?.start ?? text.length;
    const code = extractOpenUICodeAndReasoning(text.slice(first, nextFence)).code;
    const kind = classify('', code);
    if (kind !== 'none') return { replyText: text.slice(0, first).trim(), actionKind: kind, openUiCode: code, inCodeBlock: false, reasoningCharsStripped };
  }
  return { replyText: text.trim(), actionKind: 'none', openUiCode: '', inCodeBlock: false, reasoningCharsStripped };
}

/** Keep a read-only reply visible, including explicit technical examples, without exposing hidden reasoning. */
export function visibleConversationReply(raw: string, preserveExamples = false): string {
  const parsed = parseCoDirectorStream(raw);
  const outside = maskMarkdownFences(parsed.replyText);
  const bareAction = outside.search(/^[\w$]+\s*=\s*(?:StudioEdit|VectorEdit|EditBatch|MotionVideo|Scene|Layer|StageConfig|Beat|VectorLayer|LogoLayer|TextLayer|AudioMix|VoiceConfig|CameraShot)\s*\(/m);
  if (preserveExamples && (parsed.actionKind !== 'none' || parsed.validationError || bareAction >= 0)) {
    return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/i, '').trim();
  }
  return bareAction >= 0 ? parsed.replyText.slice(0, bareAction).trim() : parsed.replyText;
}

export function runKeylessCoDirectorTurn(opts: { userPrompt: string; doc: MotionDoc; selectedBeatId: string | null; hasKey: boolean }): { replyText: string; actionKind: CoDirectorActionKind; mutatedDoc?: MotionDoc; openUiCardCode?: string } {
  const command = opts.userPrompt.trim().replace(/[.!]+$/, '').toLowerCase().replace(/^(?:okay|ok)[,\s]+/, '').replace(/^please\s+/, '').replace(/(?:\s+(?:please|now))+$/, '');
  let patch: Partial<MotionDoc['audio']> | undefined;
  if (/^(?:mute|silence|turn off) (?:all )?(?:audio|sound)$/.test(command)) patch = { sfxEnabled: false, musicEnabled: false, voiceoverEnabled: false, metronomeEnabled: false };
  else if (/^(?:restore|unmute|turn on) all (?:audio|sound)$/.test(command)) patch = { sfxEnabled: true, musicEnabled: true, voiceoverEnabled: true, metronomeEnabled: true };
  const track = command.match(/^turn (on|off) (?:the )?(element cues|transition sfx|auto motion sfx|music|voiceover|voice|narration|narrator|metronome)$/);
  if (track) {
    const fields = { 'element cues': 'elementSfxEnabled', 'transition sfx': 'transitionSfxEnabled', 'auto motion sfx': 'autoLayerSfxEnabled', music: 'musicEnabled', voiceover: 'voiceoverEnabled', voice: 'voiceoverEnabled', narration: 'voiceoverEnabled', narrator: 'voiceoverEnabled', metronome: 'metronomeEnabled' } as const;
    patch = { [fields[track[2] as keyof typeof fields]]: track[1] === 'on' };
  }
  const volume = command.match(/^set (music|sfx|voiceover) volume to (\d+(?:\.\d+)?)\s*(?:percent|%)$/);
  if (volume && Number(volume[2]) <= 100) patch = { [volume[1] === 'music' ? 'musicVolume' : volume[1] === 'sfx' ? 'sfxVolume' : 'voiceoverVolume']: Number(volume[2]) / 100 };
  if (!patch && /^(?:switch|change|cast|use|set)\b/.test(command) && /\b(?:voice|narrator)\b/.test(command) && /\b(?:female|male|british|american|nigerian|australian)\b/.test(command)) {
    const cast = recommendStudioVoiceForDoc(opts.doc, opts.userPrompt);
    patch = { voiceoverEnabled: true, ttsVoice: cast.voice.id, voiceRate: cast.voiceRate, voicePitch: cast.voicePitch, voiceStyle: cast.voiceStyle };
  }
  if (patch) return { actionKind: 'stage', replyText: 'Prepared the explicitly requested audio control change; no creative content was substituted.', mutatedDoc: { ...opts.doc, audio: { ...opts.doc.audio, ...patch, selectionSource: 'user' } } };
  return { replyText: /\b(see|screen|snapshot)\b/i.test(opts.userPrompt) ? 'I can provide structured scene information, but no live model or visual observation is connected. Configure a provider for original creative direction; the manual vector and upload tools remain available.' : 'Connect a provider and model for original creative work. I will not silently substitute a canned film or built-in object catalog. You can still draw vectors, upload your own GLB, edit the canvas, and use explicit layout controls.', actionKind: 'none' };
}
