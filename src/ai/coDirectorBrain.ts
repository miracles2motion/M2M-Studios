import {
  buildStoryboardSystemPrompt,
  synthesizeOfflineDirectionPickerOpenUI,
  synthesizeOfflineStoryboardOpenUI,
} from '../openui/chatRailLibrary';
import { computeVoiceoverAutoSyncDoc, ensureActiveDocAudio } from '../audio/eventsBus';
import {
  STUDIO_VOICE_CATALOG,
  recommendStudioVoiceForDoc,
  resolveStudioVoiceProfile,
} from '../audio/voiceCatalog';
import {
  buildMotionStageSystemPrompt,
  docToOpenUILang,
  extractOpenUICodeAndReasoning,
} from '../openui/motionStageLibrary';
import { estimateLayerBoxPct } from '../ops/lintMotionDoc';
import {
  auditDocSafeZone,
  fitDocToSafeZone,
  getSafeZoneEnvelope,
  transformDocAspectRatio,
} from '../ops/safeZoneEngine';
import {
  resolvePixelDimensions,
  stageLayerSchema,
  type BackgroundFamily,
  type BackgroundPreset,
  type DioramaAssemblyKind,
  type MotionDoc,
  type ProjectRecord,
  type StageMood,
  type TypographyArchetype,
} from '../types/motionDoc';

export type CoDirectorActionKind = 'none' | 'stage' | 'storyboard' | 'directions';

export interface CuratedStudioDirection {
  id: string;
  label: string;
  stageMood: StageMood;
  bgFamily: BackgroundFamily;
  bgPreset: BackgroundPreset;
  typeArchetype: TypographyArchetype;
  domainTags: RegExp;
}

/**
 * 16 Distinct Cinema & Editorial Studio Recipes spanning all 12 StageMoods,
 * 5 Ground Families, and 6 Font Archetypes — eliminating LLM repetition bias!
 */
export const CURATED_STUDIO_DIRECTIONS: readonly CuratedStudioDirection[] = [
  {
    id: 'midnight-pulse',
    label: 'Midnight Sapphire Pulse',
    stageMood: 'midnightNavy',
    bgFamily: 'grid',
    bgPreset: 'gridPulseBeams',
    typeArchetype: 'geometricModern',
    domainTags: /\b(saas|cloud|api|deploy|network|server|platform|infra|scale|software|tech)\b/i,
  },
  {
    id: 'orbital-globe',
    label: 'Midnight Orbital Globe',
    stageMood: 'midnightNavy',
    bgFamily: 'threeWorld',
    bgPreset: 'dottedGlobe3D',
    typeArchetype: 'precisionGrotesk',
    domainTags: /\b(global|world|planet|edge|satellite|shipping|travel|international|cloud)\b/i,
  },
  {
    id: 'crimson-caustics',
    label: 'Crimson Velvet Caustics',
    stageMood: 'crimsonNoir',
    bgFamily: 'shader',
    bgPreset: 'waterCaustics',
    typeArchetype: 'editorialAuthority',
    domainTags: /\b(lip|gloss|beauty|cosmetic|fashion|luxury|perfume|makeup|jewelry|glamour|velvet)\b/i,
  },
  {
    id: 'sunlit-watercolor',
    label: 'Sunlit Watercolor Atelier',
    stageMood: 'studioCyclorama',
    bgFamily: 'materialStock',
    bgPreset: 'cottonRagWatercolor',
    typeArchetype: 'swissKinetic',
    domainTags: /\b(skin|glow|wellness|care|lifestyle|botanical|serum|consumer|launch|organic)\b/i,
  },
  {
    id: 'espresso-engraving',
    label: 'Archival Espresso Engraving',
    stageMood: 'espressoVelvet',
    bgFamily: 'shader',
    bgPreset: 'lineEngraving',
    typeArchetype: 'editorialAuthority',
    domainTags: /\b(war|history|longest|human|empire|century|king|ancient|treaty|archive|chronicle|dynasty)\b/i,
  },
  {
    id: 'ivory-topographic',
    label: 'Cartographic Sand Isolines',
    stageMood: 'editorialIvory',
    bgFamily: 'shader',
    bgPreset: 'topographicSeismic',
    typeArchetype: 'editorialAuthority',
    domainTags: /\b(map|island|scilly|holland|geography|expedition|history|war|terrain|journey|earth)\b/i,
  },
  {
    id: 'emerald-vault',
    label: 'Emerald Nocturne Compass',
    stageMood: 'emeraldNocturne',
    bgFamily: 'grid',
    bgPreset: 'concentricArcs',
    typeArchetype: 'precisionGrotesk',
    domainTags: /\b(finance|wealth|money|bank|fintech|invest|saving|revenue|capital|treasury|economy)\b/i,
  },
  {
    id: 'emerald-prism',
    label: 'Emerald Fluted Prism',
    stageMood: 'emeraldNocturne',
    bgFamily: 'shader',
    bgPreset: 'flutedGlassRefraction',
    typeArchetype: 'geometricModern',
    domainTags: /\b(growth|climate|energy|clean|fund|card|payment|profit|compound)\b/i,
  },
  {
    id: 'cyber-aurora',
    label: 'Cyber Violet Aurora',
    stageMood: 'cyberViolet',
    bgFamily: 'shader',
    bgPreset: 'auroraCurtains',
    typeArchetype: 'geometricModern',
    domainTags: /\b(ai|agent|neural|llm|model|music|audio|creative|studio|magic|dream)\b/i,
  },
  {
    id: 'violet-horizon',
    label: 'Violet 3D Horizon Grid',
    stageMood: 'cyberViolet',
    bgFamily: 'grid',
    bgPreset: 'perspectiveHorizonGrid',
    typeArchetype: 'systemsMono',
    domainTags: /\b(gaming|cyber|synth|speed|future|robot|compute|gpu|metaverse)\b/i,
  },
  {
    id: 'mineral-blueprint',
    label: 'Mineral Slate Blueprint',
    stageMood: 'mineralSlate',
    bgFamily: 'grid',
    bgPreset: 'isometricBlueprint',
    typeArchetype: 'systemsMono',
    domainTags: /\b(security|vault|crypto|web3|engineering|system|architecture|blueprint|code|protocol)\b/i,
  },
  {
    id: 'brushed-titanium',
    label: 'Brushed Titanium Industrial',
    stageMood: 'mineralSlate',
    bgFamily: 'materialStock',
    bgPreset: 'brushedTitanium',
    typeArchetype: 'precisionGrotesk',
    domainTags: /\b(hardware|device|phone|watch|industrial|metal|automotive|pro|machined)\b/i,
  },
  {
    id: 'alabaster-matrix',
    label: 'Alabaster Dot Matrix',
    stageMood: 'alabasterGrid',
    bgFamily: 'grid',
    bgPreset: 'dotMatrixMargin',
    typeArchetype: 'swissKinetic',
    domainTags: /\b(habit|productivity|health|science|medical|data|research|study|learn)\b/i,
  },
  {
    id: 'washi-sunbeams',
    label: 'Backlit Japanese Washi',
    stageMood: 'editorialIvory',
    bgFamily: 'materialStock',
    bgPreset: 'japaneseWashiBacklit',
    typeArchetype: 'humanistCreator',
    domainTags: /\b(story|book|essay|tea|calm|mindful|philosophy|art|craft|poem)\b/i,
  },
  {
    id: 'risograph-poster',
    label: 'Risograph Halftone Zine',
    stageMood: 'brandWash',
    bgFamily: 'materialStock',
    bgPreset: 'risographPrint',
    typeArchetype: 'swissKinetic',
    domainTags: /\b(creator|social|viral|culture|festival|brand|bold|manifesto|podcast)\b/i,
  },
  {
    id: 'obsidian-godrays',
    label: 'Obsidian Volumetric Sunbeams',
    stageMood: 'obsidianInk',
    bgFamily: 'shader',
    bgPreset: 'volumetricGodRays',
    typeArchetype: 'geometricModern',
    domainTags: /\b(cinema|film|trailer|keynote|reveal|spotlight|premiere|award)\b/i,
  },
];

function simpleHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Picks 3 fresh, non-repeating Studio Art Directions tailored to `topicText` while strictly
 * excluding whatever `currentBg` is already on the canvas!
 */
export function pickFreshArtDirections(
  topicText: string,
  currentBg: { stageMood: StageMood; preset: BackgroundPreset },
  turnSalt = ''
): CuratedStudioDirection[] {
  const nonRepeating = CURATED_STUDIO_DIRECTIONS.filter(
    (d) => d.bgPreset !== currentBg.preset && d.stageMood !== currentBg.stageMood
  );
  const pool = nonRepeating.length >= 3 ? nonRepeating : [...CURATED_STUDIO_DIRECTIONS];
  const seed = simpleHash(`${topicText.toLowerCase().trim()}::${turnSalt}`);

  const domainMatches = pool.filter((d) => d.domainTags.test(topicText));
  const others = pool.filter((d) => !d.domainTags.test(topicText));

  const rotatedMatches =
    domainMatches.length > 0
      ? domainMatches.map((_, idx) => domainMatches[(idx + seed) % domainMatches.length])
      : [];
  const rotatedOthers =
    others.length > 0
      ? others.map((_, idx) => others[(idx + seed) % others.length])
      : [];

  return [...rotatedMatches, ...rotatedOthers].slice(0, 3);
}

export function userRequestedDifferentBackground(prompt: string): boolean {
  return /\b(different|change|switch|another|new|vary|fresh|swap)\s+(the\s+)?(background|backdrop|stage|ground|mood|theme|color\s*world)\b/i.test(
    prompt
  );
}

/**
 * Post-compile Variety Guard:
 * 1. If the user explicitly asked for a different background and a lazy LLM still kept the old preset/mood,
 *    deterministically switch to the #1 fresh curated direction!
 * 2. If `baseDoc` was an untouched 1-beat blank project and the LLM built a brand-new multi-beat film (`>=2` beats)
 *    while lazily copying `swissHairlineGrid` or `silkFolds`, upgrade to a domain-matched fresh direction!
 */
export function enforceFreshBackgroundIfNeeded(opts: {
  compiledDoc: MotionDoc;
  baseDoc: MotionDoc;
  userPrompt: string;
  turnSalt?: string;
}): MotionDoc {
  const { compiledDoc, baseDoc, userPrompt, turnSalt = '' } = opts;
  const askedDiffBg = userRequestedDifferentBackground(userPrompt);
  const wasUntouchedBlank =
    baseDoc.templateId === 'blank' &&
    baseDoc.beats.length === 1 &&
    baseDoc.beats[0].layers.length === 0;
  const builtNewMultiBeatFilm = wasUntouchedBlank && compiledDoc.beats.length >= 2;

  const repeatedOldBg =
    compiledDoc.background.preset === baseDoc.background.preset &&
    compiledDoc.background.stageMood === baseDoc.background.stageMood;
  const usedOverwornDefault =
    compiledDoc.background.preset === 'swissHairlineGrid' ||
    compiledDoc.background.preset === 'silkFolds';

  if (!askedDiffBg && !(builtNewMultiBeatFilm && (repeatedOldBg || usedOverwornDefault))) {
    return compiledDoc;
  }
  if (askedDiffBg && !repeatedOldBg) {
    return compiledDoc;
  }

  const has3DForeground = compiledDoc.beats.some((b) => b.layers.some((l) => l.kind === 'model3d'));
  const candidates = pickFreshArtDirections(
    `${userPrompt} ${compiledDoc.title}`,
    baseDoc.background,
    turnSalt
  ).filter((c) => !(has3DForeground && c.bgFamily === 'threeWorld'));

  const chosen = candidates[0];
  if (!chosen) return compiledDoc;

  return {
    ...compiledDoc,
    background: {
      ...compiledDoc.background,
      stageMood: chosen.stageMood,
      family: chosen.bgFamily,
      preset: chosen.bgPreset,
    },
    typography: builtNewMultiBeatFilm
      ? { ...compiledDoc.typography, archetype: chosen.typeArchetype }
      : compiledDoc.typography,
  };
}

/**
 * Parses explicit duration requests ("60 seconds", "60s", "1 minute", "30 sec", "45s")
 * and builds a strict beat-count & pacing contract so models NEVER ignore requested durations
 * or write sarcastic meta-commentary about why beats are 3 seconds!
 */
export function parseRequestedDurationSec(prompt: string): number | null {
  const lower = prompt.toLowerCase();
  const minMatch = lower.match(/\b(\d+(?:\.\d+)?)\s*min(?:ute)?s?\b/);
  if (minMatch) {
    const secs = Math.round(parseFloat(minMatch[1]) * 60);
    if (secs >= 10 && secs <= 120) return secs;
  }
  const secMatch = lower.match(/\b(\d{2,3})\s*(?:-\s*)?(?:sec(?:ond)?s?|s)\b/);
  if (secMatch) {
    const secs = parseInt(secMatch[1], 10);
    if (secs >= 10 && secs <= 120) return secs;
  }
  return null;
}

export function buildDurationPacingContract(targetSec: number | null): string | undefined {
  if (!targetSec) return undefined;
  const minBeats = Math.max(4, Math.round(targetSec / 4.6));
  const maxBeats = Math.min(18, Math.max(minBeats + 1, Math.round(targetSec / 3.8)));
  const avgSec = (targetSec / ((minBeats + maxBeats) / 2)).toFixed(1);
  return [
    `USER EXPLICITLY REQUESTED A ~${targetSec}-SECOND VIDEO:`,
    `- You MUST generate ${minBeats} to ${maxBeats} real story beats averaging ~${avgSec}s each so the sum of \`durationSec\` across all beats equals ~${targetSec}.0s!`,
    `- Put \`root = MotionVideo(..., cfg, [b1, ..., b${minBeats}])\` (or \`root = StoryboardBlueprint(..., [s1, ..., s${minBeats}])\`) FIRST on line 1 so every beat streams cleanly.`,
    `- STRICT BAN ON META-JOKES: NEVER write headlines or voiceover talking about "You asked for ${targetSec} seconds" or "Standard beats average three seconds"! Every single beat must deliver real substantive content about the user's actual topic!`,
  ].join('\n');
}

/**
 * Detects explicit "Clear screen" / "Clear all beats and leave 1 beat" commands so we reset
 * cleanly to 1 genuinely empty beat (`layers: []`) without putting literal `"Cleared."` text on screen!
 */
export function isClearScreenCommand(prompt: string): boolean {
  const lower = prompt.trim().toLowerCase();
  return (
    /^(clear|wipe|reset|empty)\s+(the\s+)?(screen|stage|canvas|beat|beats|all\s+beats)\b/.test(
      lower
    ) ||
    /\bclear\s+all\s+beats\b/.test(lower) ||
    /\bleave\s+only\s+1\s+beat\b/.test(lower)
  );
}

export function applyClearScreenReset(doc: MotionDoc): MotionDoc {
  const firstBeat = doc.beats[0];
  return {
    ...doc,
    beats: [
      {
        ...firstBeat,
        id: 'beat-1',
        role: 'hook',
        durationSec: 3.0,
        layers: [],
        headline: '',
        voiceoverLine: '',
      },
    ],
  };
}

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

  const audioTrackDesc = doc.audio.openverseMusicUrl
    ? `CC0 Live Track "${doc.audio.openverseMusicTitle || 'Custom Openverse Track'}" (${doc.audio.openverseMusicUrl})`
    : `preset="${doc.audio.musicBed}"`;

  const safeEnv = getSafeZoneEnvelope(doc.format.aspectRatio);
  const safeAudit = auditDocSafeZone(doc);
  const activeVoice = resolveStudioVoiceProfile(doc.audio.ttsVoice);
  const recommendedVoice = recommendStudioVoiceForDoc(doc);
  const scriptedBeatCount = doc.beats.filter((b) => Boolean(b.voiceoverLine?.trim())).length;
  const synthesizedClipCount = doc.beats.filter((b) => Boolean(b.voiceoverAudioDataUrl)).length;

  const lines: string[] = [
    `Project Title: "${doc.title}"`,
    `Canvas Format: ${doc.format.aspectRatio} · ${resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier).width}×${resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier).height}px · ${doc.format.fps}fps · posterizeFps=${doc.format.posterizeFps} · renderMode="${doc.renderMode}"`,
    `Safe Zone Envelope (${doc.format.aspectRatio} — ${safeEnv.label}): X=[${safeEnv.left}%..${safeEnv.right}%], Y=[${safeEnv.top}%..${safeEnv.bottom}%] (${safeEnv.platformHint}) — Status: ${
      safeAudit.allSafe
        ? 'ALL ELEMENTS INSIDE SAFE ZONE ✓'
        : `${safeAudit.violationCount} LAYER(S) EXTENDING OUTSIDE SAFE ZONE!`
    }`,
    `Atmosphere & Lighting: stageMood="${doc.background.stageMood}", ground=${doc.background.family}/${doc.background.preset}, lightingRig="${doc.background.lightingRig}", counterLight="${doc.background.counterLightTone}", floorReflection=${doc.background.floorReflection}, font="${doc.typography.archetype}"`,
    `Audio Mix State: soundPack="${doc.audio.soundPack}", music=${audioTrackDesc}, bpm=${doc.audio.bpm}, fadeIn=${doc.audio.musicFadeInSec ?? 0.8}s, fadeOut=${doc.audio.musicFadeOutSec ?? 1.6}s, fadeCurve="${doc.audio.musicFadeCurve ?? 'sCurve'}", beatTransition="${doc.audio.beatTransitionStyle ?? 'subtleDip'}"`,
    `Voiceover & Narrator State: voiceoverEnabled=${Boolean(doc.audio.voiceoverEnabled)}, activeVoice="${activeVoice.id}" (${activeVoice.label}), speed=${(doc.audio.voiceRate ?? 1.0).toFixed(2)}x, pitch=${(doc.audio.voicePitch ?? 0).toFixed(1)}st, volume=${(doc.audio.voiceoverVolume ?? 0.95).toFixed(2)}, style="${doc.audio.voiceStyle ?? 'natural'}", scriptedBeats=${scriptedBeatCount}/${doc.beats.length}, synthesizedClips=${synthesizedClipCount}/${doc.beats.length} (Recommended film fit: "${recommendedVoice.voice.id}" — ${recommendedVoice.reason})`,
    `Brand Palette: "${doc.brandKit.name}" (accent=${doc.brandKit.accent}, secondary=${doc.brandKit.secondary})`,
    `Total Beats on Timeline: ${doc.beats.length} (Currently viewing Beat ${activeIdx + 1} of ${doc.beats.length}, id="${activeBeat?.id ?? 'b1'}", role="${activeBeat?.role ?? 'hook'}", duration=${activeBeat?.durationSec ?? 3}s, camera=${activeBeat?.camera.preset} pitch=${activeBeat?.camera.pitchX}° yaw=${activeBeat?.camera.yawY}°, transitionOut=${activeBeat?.transitionOut ?? 'blurCrossfade'})`,
  ];

  if (!safeAudit.allSafe) {
    lines.push(
      `SAFE ZONE VIOLATIONS DETECTED (Fix via \`sf = SafeZoneFit("all", true)\` or coordinate/scale adjustments):\n  - ${safeAudit.violations
        .map(
          (v) =>
            `Beat ${v.beatIndex + 1} (${v.beatId}) layer "${v.layerName}" [${v.layerKind}]: ${v.reasons.join(', ')}`
        )
        .join('\n  - ')}`
    );
  }

  if (!activeBeat || activeBeat.layers.length === 0) {
    lines.push(
      `Active Beat ${activeIdx + 1} Foreground Elements: EMPTY (0 layers on screen right now).`
    );
  } else {
    lines.push(`Active Beat ${activeIdx + 1} Foreground Elements (${activeBeat.layers.length}) with Exact 2D Screen Bounding Boxes:`);
    const measuredBoxes = activeBeat.layers.map((lyr) => ({
      lyr,
      box: estimateLayerBoxPct(lyr, doc.format.aspectRatio),
    }));

    const grouped = new Map<string, typeof measuredBoxes>();
    for (const measured of measuredBoxes) if (measured.lyr.groupId) grouped.set(measured.lyr.groupId, [...(grouped.get(measured.lyr.groupId) ?? []), measured]);
    for (const [groupId, members] of grouped) {
      if (members.length < 2) continue;
      const left = Math.min(...members.map((member) => member.box.left));
      const right = Math.max(...members.map((member) => member.box.right));
      const top = Math.min(...members.map((member) => member.box.top));
      const bottom = Math.max(...members.map((member) => member.box.bottom));
      const cx = (left + right) / 2; const cy = (top + bottom) / 2;
      const factorX = Math.min(cx - safeEnv.left, safeEnv.right - cx) / Math.max(0.01, (right - left) / 2);
      const factorY = Math.min(cy - safeEnv.top, safeEnv.bottom - cy) / Math.max(0.01, (bottom - top) / 2);
      lines.push(`GROUP TOOL RESULT: id="${groupId}", members=[${members.map((member) => member.lyr.id).join(', ')}], unionBox=[x:${left.toFixed(1)}%..${right.toFixed(1)}%, y:${top.toFixed(1)}%..${bottom.toFixed(1)}%], center=(${cx.toFixed(1)}%,${cy.toFixed(1)}%), maxAdditionalMultiplier=${Math.max(0, Math.min(factorX, factorY)).toFixed(3)}. Transform this group coherently.`);
    }

    measuredBoxes.forEach(({ lyr, box }, i) => {
      const selTag = lyr.id === selectedLayerId ? ' [SELECTED]' : '';
      const boxStr = `box=[x:${Math.round(box.left)}%..${Math.round(box.right)}%, y:${Math.round(
        box.top
      )}%..${Math.round(box.bottom)}%]`;
      const halfW = Math.max(0.01, box.widthPct / 2);
      const halfH = Math.max(0.01, box.heightPct / 2);
      const safeFactorX = Math.min(lyr.x - safeEnv.left, safeEnv.right - lyr.x) / halfW;
      const safeFactorY = Math.min(lyr.y - safeEnv.top, safeEnv.bottom - lyr.y) / halfH;
      const maxUniformMultiplier = Math.max(0, Math.min(safeFactorX, safeFactorY));
      const geometryFacts = `id="${lyr.id}", center=(${lyr.x.toFixed(1)}%,${lyr.y.toFixed(1)}%), width=${lyr.widthPct.toFixed(1)}%, scale=${lyr.scale.toFixed(2)}, rotation=${lyr.rotationDeg.toFixed(1)}deg, opacity=${lyr.opacity.toFixed(2)}, maxSafeScale=${(lyr.scale * maxUniformMultiplier).toFixed(2)}, maxAdditionalMultiplier=${maxUniformMultiplier.toFixed(3)}`;
      const motionExtras = [
        lyr.easing && lyr.easing !== 'auto' ? `easing=${lyr.easing}` : '',
        lyr.loopMotion && lyr.loopMotion !== 'none' ? `loop=${lyr.loopMotion}` : '',
        lyr.exitAnimation && lyr.exitAnimation !== 'none' ? `exit=${lyr.exitAnimation}` : '',
      ]
        .filter(Boolean)
        .join(', ');
      const extraSuffix = motionExtras ? `, ${motionExtras}` : '';

      if (lyr.kind === 'text') {
        lines.push(
          `  ${i + 1}. [text]${selTag} "${lyr.text ?? ''}" (role=${lyr.textRole}, fontSizeMu=${
            lyr.fontSizeMu
          }, widthPct=${lyr.widthPct}, center=(${Math.round(lyr.x)}%, ${Math.round(
            lyr.y
          )}%), ${boxStr}, entrance=${lyr.entrance}${extraSuffix})`
        );
      } else if (lyr.kind === 'model3d') {
        lines.push(
          `  ${i + 1}. [model3d]${selTag} assembly="${lyr.assembly3d}" (material=${
            lyr.material3d
          }, colorTone=${lyr.colorTone}, center=(${Math.round(lyr.x)}%, ${Math.round(
            lyr.y
          )}%), widthPct=${lyr.widthPct}, scale=${lyr.scale}, ${boxStr}, entrance=${
            lyr.entrance
          }, spinSpeed=${lyr.spinSpeed ?? 0}${
            lyr.text3dContent ? `, text3d="${lyr.text3dContent}"` : ''
          }${extraSuffix})`
        );
      } else if (lyr.kind === 'widget') {
        lines.push(
          `  ${i + 1}. [widget]${selTag} kind="${lyr.widgetKind}" (title="${
            lyr.widgetTitle ?? ''
          }", primary="${lyr.widgetData?.primaryText ?? ''}", center=(${Math.round(
            lyr.x
          )}%, ${Math.round(lyr.y)}%), widthPct=${lyr.widthPct}, ${boxStr}, entrance=${
            lyr.entrance
          }${extraSuffix})`
        );
      } else if (lyr.kind === 'metric') {
        lines.push(
          `  ${i + 1}. [metric]${selTag} value="${lyr.metricValue ?? ''}" label="${
            lyr.metricLabel ?? ''
          }" fontSizeMu=${lyr.fontSizeMu} at (${Math.round(lyr.x)}%, ${Math.round(
            lyr.y
          )}%), ${boxStr}${extraSuffix}`
        );
      } else if (lyr.kind === 'logo') {
        lines.push(
          `  ${i + 1}. [UPLOADED LOGO]${selTag} name="${lyr.name}" (${geometryFacts}, intrinsicAspect=${lyr.logoAspectRatio?.toFixed(4) ?? 'measuring'}, ${boxStr}) — use LogoLayer with this exact persistent ID; the app already calculated maxSafeScale.`
        );
      } else if (lyr.kind === 'vector') {
        lines.push(`  ${i + 1}. [vector]${selTag} "${lyr.name}" (${geometryFacts}, ${boxStr}), primitive=${lyr.vectorPrimitive}, viewBox="${lyr.vectorViewBox}", fill=${JSON.stringify(lyr.vectorFill)}, stroke=${JSON.stringify(lyr.vectorStroke)}, mask=${lyr.vectorMaskMode}, symbolMaster=${lyr.vectorSymbolId ?? 'none'}, symbolSource=${lyr.vectorSymbolSourceId ?? 'none'}, semanticParts=${JSON.stringify(lyr.vectorSemanticParts)}. Use VectorLayer settings or transactional VectorEdit with this persistent id; preserve all unrequested properties.`);
      } else {
        lines.push(
          `  ${i + 1}. [${lyr.kind}]${selTag} shape="${lyr.shapeKind ?? lyr.name}" tone=${
            lyr.colorTone
          } at (${Math.round(lyr.x)}%, ${Math.round(lyr.y)}%), ${boxStr}${extraSuffix}`
        );
      }
    });

    // Spatial Crowding & 2D Overlap Radar so non-vision AND vision models immediately spot tight layouts!
    const contentMeasured = measuredBoxes.filter(({ lyr }) => lyr.kind !== 'shape');
    const spatialWarnings: string[] = [];
    for (let a = 0; a < contentMeasured.length; a++) {
      for (let b = a + 1; b < contentMeasured.length; b++) {
        const A = contentMeasured[a];
        const B = contentMeasured[b];
        const overlapX = Math.min(A.box.right, B.box.right) - Math.max(A.box.left, B.box.left);
        const overlapY = Math.min(A.box.bottom, B.box.bottom) - Math.max(A.box.top, B.box.top);
        if (overlapX > 2) {
          if (overlapY > 0.5) {
            spatialWarnings.push(
              `OVERLAP between #${a + 1} (${A.lyr.kind} "${A.lyr.name}") and #${b + 1} (${B.lyr.kind} "${B.lyr.name}") by ${Math.round(overlapY)}% vertically!`
            );
          } else if (overlapY > -3.5) {
            spatialWarnings.push(
              `TIGHT VERTICAL GAP (${Math.abs(overlapY).toFixed(1)}%) between #${a + 1} ("${A.lyr.name}") and #${b + 1} ("${B.lyr.name}") — aim for >=5% breathing room.`
            );
          }
        }
      }
    }
    const verticalSum = contentMeasured.reduce((s, m) => s + m.box.heightPct, 0);
    if (contentMeasured.length >= 3 && verticalSum > 66 && doc.format.aspectRatio === '9:16') {
      spatialWarnings.push(
        `HIGH VERTICAL DENSITY (${Math.round(verticalSum)}% height occupied across ${contentMeasured.length} stacked layers on 9:16): reduce headline fontSizeMu (~5.0..5.4), subtitle fontSizeMu (~2.4..2.7), and 3D scale (~0.8..0.9), or drop redundant secondary visual so the frame breathes!`
      );
    }
    if (spatialWarnings.length > 0) {
      lines.push(
        `SPATIAL CROWDING DIAGNOSTIC ON ACTIVE BEAT ${activeIdx + 1}:\n  - ${spatialWarnings.join('\n  - ')}`
      );
    }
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
                    ? `${l.textRole ?? 'text'}("${l.text ?? ''}")`
                    : l.kind === 'model3d'
                    ? `3D(${l.assembly3d}, entrance=${l.entrance}, spin=${l.spinSpeed ?? 0})`
                    : l.kind === 'widget'
                    ? `widget(${l.widgetKind}${l.widgetTitle ? `:"${l.widgetTitle}"` : ''})`
                    : l.kind === 'metric'
                    ? `metric("${l.metricValue ?? ''}" ${l.metricLabel ?? ''})`
                    : l.kind === 'logo'
                    ? `UPLOADED LOGO id=${l.id} name="${l.name}" x=${l.x} y=${l.y} width=${l.widthPct} scale=${l.scale} — preserve this exact ID; patch with LogoLayer only`
                    : `shape(${l.shapeKind ?? 'pillLine'})`
                )
                .join(' + ');
        const voNote = b.voiceoverLine ? ` | VO: "${b.voiceoverLine}"` : '';
        return `  Beat ${idx + 1} (${b.durationSec}s, ${b.role}): ${layerSummary}${voNote}`;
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
  userPrompt?: string;
  hasVisionImageAttached?: boolean;
}): string {
  const {
    project,
    selectedBeatId,
    selectedLayerId,
    userPrompt = '',
    hasVisionImageAttached = false,
  } = opts;
  const doc = project.doc;
  const currentProgram = docToOpenUILang(doc);
  const lockedSummary = Object.keys(doc.locks).filter((k) => doc.locks[k]);
  const sceneSnapshot = buildSceneAwarenessSnapshot(doc, selectedBeatId, selectedLayerId);

  const freshCandidates = pickFreshArtDirections(
    `${userPrompt} ${doc.title}`,
    doc.background,
    `${project.id}_${project.rail.length}`
  );
  const artDirectionDirective = [
    `Current canvas atmosphere is stageMood="${doc.background.stageMood}", ground=${doc.background.family}/${doc.background.preset}.`,
    'When building a new film or when the user asks for a different background, DO NOT repeat the current background or fall back to "silkFolds" / "swissHairlineGrid" out of habit! Pick one of these fresh, non-repeating Studio Directions tailored to this brief:',
    ...freshCandidates.map(
      (c, i) =>
        `  Option ${i + 1} (${c.label}): stageMood="${c.stageMood}", bgFamily="${c.bgFamily}", bgPreset="${c.bgPreset}", typeArchetype="${c.typeArchetype}"`
    ),
  ].join('\n');

  const requestedSec = parseRequestedDurationSec(userPrompt);
  const durationDirective = buildDurationPacingContract(requestedSec);

  const stageGrammarReference = buildMotionStageSystemPrompt({
    editMode: true,
    currentOpenUiProgram: currentProgram,
    artDirectionDirective,
    durationDirective,
    lockedSummary,
  });

  const storyboardGrammarReference = buildStoryboardSystemPrompt({
    aspectRatio: doc.format.aspectRatio,
    renderMode: doc.renderMode,
    durationDirective,
  });

  return [
    '# ROLE: M2M STUDIO CO-DIRECTOR (CONVERSATIONAL + SCENE-AWARE + VISION-ENABLED)',
    'You are an intelligent, grounded, friendly human-level Motion Graphics Co-Director inside M2M Studio.',
    hasVisionImageAttached
      ? 'LIVE MULTIMODAL VISION ATTACHED: A live rendered JPEG snapshot of the active stage beat is attached to the user\'s message alongside the exact 2D bounding-box coordinates below! Inspect BOTH the visual screenshot and the bounding-box radar when judging spacing, sizing, contrast, margins, or visual crowding.'
      : 'You can see the user\'s live canvas via the exact 2D bounding-box & crowding radar below, remember the conversation history, talk naturally like a sharp creative partner, and ONLY modify the stage when the user actually wants an edit or build.',
    'REASONING SPEED BUDGET: If your model uses internal `<think>` reasoning, keep `<think>` concise and decisive (under 80 words) so your visible response streams within seconds and never times out.',
    'SCENE INTELLIGENCE CONTRACT: M2M has already measured exact IDs, bounds, aspect ratios, safe-zone limits, and maxSafeScale values below. Trust these supplied facts; do not spend reasoning tokens recalculating geometry from the screenshot. Use the visual snapshot for artistic judgment and the structured measurements for exact edits.',
    'CLEAN CHAT PROSE: Write crisp, natural prose in chat. Markdown tables (`| Col | Col |`), short bullet lists, and concise bold headings render cleanly in the Studio chat UI — NEVER scatter excessive asterisks around every other word.',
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
    '     -> Write a short natural explanation first, then emit ONE ```openui-stage fenced block.',
    '     -> SURGICAL DELTA SPEED LAW (`mergeStatements`): The compiler AUTOMATICALLY preserves every existing variable (`cfg`, `palette`, `c1..cN`, `l1_1..`, `b1..bN`, `root`) from the current program! Emit ONLY the specific variables you are adding or modifying — NEVER re-emit unchanged cameras, unchanged beats, or unchanged `StageConfig`! For example, to restyle look + brand colors across a 12-beat film, emit ONLY `cfg = StageConfig(...)` and `palette = BrandPalette(...)` (2 lines total!). To swap 3D layers for subtitles on Beats 1, 3, 5, emit ONLY the new `l1_2 = TextLayer(...)` + updated `b1 = Beat(...)` statements for those beats!',
    '     -> FULL STUDIO DESIGN ACCESS IN MODE B:',
    '        * BRAND PALETTE: `palette = BrandPalette(accentHex, secondaryHex, name)` updates the project\'s brand accent & secondary hex colors! When the user asks to improve colors, contrast, or design taste (especially if the current accent hex has low contrast against the mood), upgrade `palette = BrandPalette(...)` alongside `cfg = StageConfig(...)`!',
    '        * LIGHTING, REFLECTIONS, AUDIO MIX & LIVE CC0 SOUND SEARCH: `cfg = StageConfig(aspectRatio, renderMode, stageMood, bgFamily, bgPreset, typeArchetype, soundPack, bpm, seamlessLoop, lightingRig, counterLightTone, floorReflection, musicBed, posterizeFps)` and `audio = AudioMix(soundPack, musicBed, musicSearchQuery, sfxSearchQuery, fadeInSec, fadeOutSec, fadeCurve, beatTransitionStyle, sfxEnabled, transitionSfxEnabled, autoLayerSfxEnabled, elementSfxEnabled, sfxVolume, musicEnabled, musicVolume, metronomeEnabled, voiceBreathPause)`.',
    '          - ACTIVE STUDIO AUDIO BY DEFAULT RULE: Always enable a mood-tailored `soundPack` (`"warmTactile"` | `"cleanGlass"` | `"editorialAnalog"`) AND `musicBed` (`"warmPulse"` | `"pianoChord"` | `"minimalPluck"` | `"acousticMarimba"` | `"editorialDrone"` | `"electricChill"` | `"lofiChord"` | `"analogGroove"`) on new builds and storyboards — NEVER set `soundPack="silent"` or `musicBed="none"` unless the user explicitly asks to mute or turn off audio!',
    '          - BACKGROUND-INDEPENDENT AUDIO RULE: When the user ONLY asks to change the background/colors, NEVER alter `soundPack` or `musicBed`!',
    '          - COMPLETE AUDIO-TAB AUTHORITY: You can independently control Track 1 `sfxEnabled`, transition SFX, auto-motion SFX, element cues and SFX volume; Track 2 `musicEnabled` and music volume; Track 3 voice settings plus `voiceBreathPause`; and Track 4 `metronomeEnabled`. For "mute everything", set all four track booleans false. For "unmute everything", set all four true. Preserve every unspecified value. Individual layer cues are controlled through each layer’s `soundCue`, `soundVolume`, and `soundPitch`; use `soundCue="none"` to remove one without touching other cues.',
    '          - NEVER REPEAT DISLIKED SOUNDS: You have 8 distinct curated music loops (`"warmPulse"`, `"pianoChord"`, `"minimalPluck"`, `"acousticMarimba"`, `"editorialDrone"`, `"electricChill"`, `"lofiChord"`, `"analogGroove"`) PLUS live Openverse CC0 search via `AudioMix(..., musicSearchQuery="ambient synth pad", ...)`. Whenever the user dislikes the current sound/music or asks for a custom vibe (e.g. "cinematic pulse", "acoustic guitar", "chill synth", "deep tech beat"), emit `audio = AudioMix(soundPack, musicBed, "<descriptive CC0 search query>", "", 1.0, 1.8, "sCurve", "subtleDip")` so M2M Studio fetches a brand-new CC0 track and automatically excludes previously played tracks!',
    '        * STUDIO AI VOICEOVER CASTING, ON/OFF SWITCH, SPEED, PITCH & AUTO-SYNC (`VoiceConfig`):',
    '          - You have 16 built-in Studio Neural Voices across US, UK, AU, and NG accents via `voice = VoiceConfig(voiceoverEnabled, ttsVoice, voiceRate, voicePitch, voiceVolume, autoSync, voiceStyle)`:',
    '            * Cinema & Documentary: `"onyx"` (Deep Cinema Baritone US Male), `"ryan"` (British Documentary UK Male — ideal for history/essays), `"fable"` (Warm Storyteller UK Male), `"echo"` (Velvet Late-Night US Male).',
    '            * Founder & Tech: `"brian"` (Confident Tech Founder US Male — ideal for SaaS/AI/cloud), `"nova"` (Warm Product Lead US Female), `"ash"` (Industrial Precision US Male — hardware/engineering), `"alloy"` (Crisp Systems Guide US Male).',
    '            * Editorial & FinTech: `"sage"` (Calm FinTech Analyst US Female), `"emma"` (Crisp Studio Anchor US Female), `"sonia"` (British Editorial UK Female — luxury/culture), `"shimmer"` (Velvet Atelier US Female — beauty/wellness).',
    '            * Global & Creator: `"coral"` (Energetic Creator US Female — Reels/TikTok), `"aria"` (Expressive Keynote US Female), `"william"` (Coastal Studio AU Male), `"ezinne"` (Warm Global Studio NG Female).',
    '          - SMART VOICE DIRECTION: Never default blindly to `"onyx"` for every project! Cast the voice that best fits the film\'s mood, topic, or user request, and dial in `voiceRate` (`0.65..1.45`, e.g. `0.94` for calm/documentary, `1.08` for punchy social reels), `voicePitch` (`-6..+6` semitones, e.g. `-1.5` for deeper authority, `+1.0` for brighter warmth), `voiceVolume` (`0..1`), `autoSync` (`true` whenever enabling voiceover or changing `voiceRate`/script so beats never cut off!), and `voiceStyle` (`"natural"`|`"cinematic"`|`"energetic"`|`"calm"`|`"documentary"`).',
    '          - TURN VOICEOVER OFF / ON: When the user asks to turn off, mute, or disable the voice/narrator, emit `voice = VoiceConfig(false)` (preserves script & clips non-destructively!). When asked to turn on, change, or sync voiceover, emit `voice = VoiceConfig(true, "<bestVoiceId>", <rate>, <pitch>, 0.95, true, "<style>")` — M2M Studio will automatically synthesize real neural audio across all scripted beats and lock beat durations (including the final beat hold)!',
    '        * KINETIC TEXT, PER-ELEMENT MOTION CURVES, BEAT CHOREOGRAPHY ("ALL AT ONCE" VS "ONE AT A TIME"), EXITS & CUSTOM BEAT BACKGROUNDS:',
    '          - KINETIC TEXT ENTRANCES on `TextLayer`: `"typewriter"` (character typing reveal + cursor), `"wordStagger"` (word-by-word pop rise), `"letterWave"` (letter wave cascade), `"scrambleDecode"` (cipher decode), `"highlightSweep"` (accent marker sweep), `"wordBlurRise"`, `"editorialMaskSlide"`, `"marqueeScroll"`.',
    '          - CURVES & EXITS: Every layer supports `easing` (`"auto"`|`"easeOut"`|`"easeIn"`|`"easeInOut"`|`"springGentle"`|`"springBouncy"`|`"overshootSnap"`|`"elasticBounce"`|`"linear"`), `loopMotion` (`"none"`|`"marqueeLeft"`|`"marqueeRight"`|`"floatIdle"`|`"pulseBreath"`|`"pendulumSway"`), `exitAnimation` (`"none"`|`"fadeOut"`|`"slideUpOut"`|`"slideDownOut"`|`"scaleShrinkOut"`|`"blurDissolveOut"`|`"zoomPopOut"`), `entranceDurationSec` (`0.15..2.5`), `delaySec` (`0..3.0`), and `loopSpeed` (`0.2..3.5`).',
    '          - BEAT SEQUENCING & INHERITANCE: `Beat(role, durationSec, layers, transitionOut, camera, voiceoverLine, morphId, staggerMode, childExit, bgMood)` supports `staggerMode="simultaneous"` (all elements appear at once, `0s` delay) vs `"staggerCascade"` (elements appear one after another) vs `"sequentialHold"`, `childExit` (shared exit animation inherited by all child elements on that beat), `morphId` (links consecutive beats for `magicMoveMorph` / `floodShapeMorph`), and `bgMood` (custom per-beat background override!).',
    '        * TWO-TIER HEADING + SUBTITLE & ZERO-OVERLAP SPATIAL LAW:',
    '          - On `16:9` / widescreen split beats with a right-column widget or 3D centerpiece: place Left Column at `x=27, widthPct=40, align="left"` (`l_head` at `y=33, fontSizeMu=5.8`, `l_sub` at `y=61, fontSizeMu=2.35, colorTone="secondary", entrance="wordBlurRise", delaySec=0.16`) and place Right Column visual at `x=74, y=50, widthPct=38` (with `scale=1.05` for `Model3DLayer`). This guarantees a clean `8%` center gutter (`47%..55%`) and `7%` outer margins with ZERO horizontal or vertical overlap!',
    '          - On centered text-only beats (`16:9` or `1:1`): stack `l_head` at `x=50, y=36, widthPct=74, align="center", fontSizeMu=6.2` and `l_sub` at `x=50, y=63, widthPct=66, align="center", fontSizeMu=2.45, colorTone="secondary", entrance="wordBlurRise", delaySec=0.16`.',
    '          - On `9:16` / `4:5` vertical beats: prefer 2–3 well-spaced focal layers (`l_head` at `x=50, y=20, widthPct=84, fontSizeMu=5.4`; `l_sub` at `x=50, y=36, widthPct=82, fontSizeMu=2.45`; ONE hero visual/widget at `x=50, y=66, widthPct=82`). If a beat MUST hold 4 vertical layers (`head + sub + 3D + widget`), scale them down cleanly (`head fontSizeMu=5.0 at y=16`, `sub fontSizeMu=2.35 at y=30`, `3D scale=0.82 at y=50`, `widget at y=77`) so nothing crowds or collides! When the user says a screen looks crowded/tight, actively reduce `fontSizeMu` / `scale` / `widthPct` AND spread `y` coordinates (or remove the redundant extra prop)!',
    '          - SUBTITLE FONT SIZE LAW: Detailed factual subtitles (`15–30` words) MUST use `fontSizeMu=2.25..2.45` (NEVER `3.6+`!).',
    '          - WIDGET CARD CONTAINMENT LAW: Keep widget `items` concise (`2–4` words per step/chip, max `3–4` items) and `primaryText`/`secondaryText` under `28` chars so copy sits comfortably inside the parent card borders without crowding.',
    '          - COMPLETE-ALL-BEATS LAW: When asked to add subtitles or restyle across the film, apply the change consistently across ALL beats (`b1..bN`), never stopping halfway!',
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
    /\b(MotionVideo|StageConfig|BrandPalette|AudioMix|VoiceConfig|SafeZoneFit|Beat|TextLayer|Model3DLayer|WidgetLayer|MetricLayer|ShapeLayer|CameraShot)\s*\(/.test(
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
  const { userPrompt, selectedBeatId, hasKey } = opts;
  const doc = ensureActiveDocAudio(opts.doc, userPrompt);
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

  // 5. Clear screen / delete extra beats / switch background
  if (isClearScreenCommand(trimmed)) {
    return {
      replyText:
        'Cleared your stage down to 1 clean, empty beat — zero text or leftover elements on screen.',
      actionKind: 'stage',
      mutatedDoc: applyClearScreenReset(doc),
    };
  }

  // Complete Audio-tab command surface: master/Track 1-4 toggles, subgroup gates, levels and cadence.
  const isMasterAudioCommand = /\b(?:mute|disable|turn\s+off|switch\s+off|enable|turn\s+on|switch\s+on|unmute|restore)\s+(?:all\s+)?(?:audio|sound|everything)\b/.test(lower);
  const isAudioControlCommand = isMasterAudioCommand || /\b(music|sound\s*effects?|sfx|foley|transition\s*(?:sounds?|sfx)|auto(?:matic)?\s*(?:motion|layer)\s*(?:sounds?|sfx)|element\s*(?:cues?|sounds?|sfx)|metronome|click\s*track|breath(?:ing)?\s*(?:gap|pause)|music\s*volume|sfx\s*volume)\b/.test(lower);
  if (isAudioControlCommand && !/\b(?:find|search|choose|use|change|replace)\s+(?:a\s+)?(?:music|track|sound\s*pack)\b/.test(lower)) {
    const off = /\b(turn\s+off|switch\s+off|mute|disable|stop|remove)\b/.test(lower);
    const on = /\b(turn\s+on|switch\s+on|unmute|enable|restore|start)\b/.test(lower);
    const audio = { ...doc.audio };
    const changed: string[] = [];
    const set = (key: keyof typeof audio, value: boolean | number, label: string) => {
      (audio as Record<string, unknown>)[key] = value;
      changed.push(`${label} ${typeof value === 'boolean' ? (value ? 'ON' : 'OFF') : value}`);
    };
    if (isMasterAudioCommand && (off || on)) {
      const enabled = on && !off;
      set('sfxEnabled', enabled, 'Track 1 SFX');
      set('musicEnabled', enabled, 'Track 2 Music');
      set('voiceoverEnabled', enabled, 'Track 3 Voiceover');
      set('metronomeEnabled', enabled, 'Track 4 Metronome');
    } else {
      if (/\b(?:music|track\s*2)\b/.test(lower) && (off || on)) set('musicEnabled', on && !off, 'Track 2 Music');
      if (/\b(?:sound\s*effects?|sfx|foley|track\s*1)\b/.test(lower) && !/transition|auto(?:matic)?\s*(?:motion|layer)|element/.test(lower) && (off || on)) set('sfxEnabled', on && !off, 'Track 1 SFX');
      if (/\btransition\s*(?:sounds?|sfx)\b/.test(lower) && (off || on)) set('transitionSfxEnabled', on && !off, 'Transition SFX');
      if (/\bauto(?:matic)?\s*(?:motion|layer)\s*(?:sounds?|sfx)\b/.test(lower) && (off || on)) set('autoLayerSfxEnabled', on && !off, 'Auto Motion SFX');
      if (/\belement\s*(?:cues?|sounds?|sfx)\b/.test(lower) && (off || on)) set('elementSfxEnabled', on && !off, 'Element Cues');
      if (/\b(?:metronome|click\s*track|track\s*4)\b/.test(lower) && (off || on)) set('metronomeEnabled', on && !off, 'Track 4 Metronome');
    }
    const percent = lower.match(/\b(\d{1,3})(?:\s*%|\s+percent)\b/);
    const decimal = lower.match(/\b(?:volume|level)\s*(?:to|at)?\s*(0(?:\.\d+)?|1(?:\.0+)?)\b/);
    const level = percent ? Math.max(0, Math.min(1, Number(percent[1]) / 100)) : decimal ? Math.max(0, Math.min(1, Number(decimal[1]))) : null;
    if (level !== null) {
      if (/\bmusic\b/.test(lower)) set('musicVolume', Number(level.toFixed(2)), 'Music volume');
      if (/\b(?:sfx|sound\s*effects?|foley)\b/.test(lower)) set('sfxVolume', Number(level.toFixed(2)), 'SFX volume');
    }
    const breath = lower.match(/\b(?:breath(?:ing)?\s*(?:gap|pause))\s*(?:to|at)?\s*(0\.4|0\.[5-9]|1(?:\.\d+)?)(?:\s*x)?\b/);
    if (breath) set('voiceBreathPause', Math.max(0.4, Math.min(1.8, Number(breath[1]))), 'Breathing gap');
    if (changed.length) {
      const nextDoc = { ...doc, audio };
      return {
        replyText: `Updated the Audio tab: **${changed.join(' · ')}**. Unchanged tracks, selections, scripts, and synthesized clips were preserved.`,
        actionKind: 'stage',
        mutatedDoc: audio.voiceoverEnabled && !doc.audio.voiceoverEnabled ? computeVoiceoverAutoSyncDoc(nextDoc) : nextDoc,
      };
    }
  }

  // Voiceover ON/OFF, Voice Casting, Speed/Pitch Prosody & Auto-Sync Commands
  if (
    /\b(voiceover|voice\s*over|voice|narrat(?:or|ion)|tts|pitch|speaking\s+speed|auto[-\s]?sync)\b/.test(
      lower
    )
  ) {
    const wantsOff =
      /\b(turn\s+off|switch\s+off|mute|disable|stop|no\s+voice|without\s+voice|remove\s+voice)\b/.test(
        lower
      );
    if (wantsOff) {
      return {
        replyText:
          'Turned **Voiceover OFF** while keeping all beat scripts and recorded/synthesized clips safely preserved. You can flip **Voiceover ON** anytime from the Audio tab or ask me to re-enable it.',
        actionKind: 'stage',
        mutatedDoc: {
          ...doc,
          audio: {
            ...doc.audio,
            voiceoverEnabled: false,
          },
        },
      };
    }

    const askedDifferentVoice =
      /\b(change|different|another|better|new|switch|british|uk|australian|nigerian|female|woman|male|man|deep|warm|energetic|calm|documentary)\b/.test(
        lower
      );

    // Check if user named one of our 16 voices explicitly
    const explicitNamedVoice = STUDIO_VOICE_CATALOG.find((v) =>
      new RegExp(`\\b${v.id}\\b`, 'i').test(lower)
    );
    const recommendation = recommendStudioVoiceForDoc(
      doc,
      trimmed,
      askedDifferentVoice && !explicitNamedVoice ? doc.audio.ttsVoice : undefined
    );
    const chosenVoice = explicitNamedVoice ?? (askedDifferentVoice || !doc.audio.voiceoverEnabled ? recommendation.voice : resolveStudioVoiceProfile(doc.audio.ttsVoice));

    let nextRate = doc.audio.voiceRate ?? recommendation.voiceRate;
    const explicitRateMatch = lower.match(/([0-9]+(?:\.[0-9]+)?)\s*x\b/);
    if (explicitRateMatch) {
      nextRate = Math.max(0.65, Math.min(1.45, Number(explicitRateMatch[1])));
    } else if (/\b(faster|speed\s+up|quicker|snappier)\b/.test(lower)) {
      nextRate = Math.min(1.45, Number(((doc.audio.voiceRate ?? 1.0) + 0.12).toFixed(2)));
    } else if (/\b(slower|slow\s+down|calmer|unhurried)\b/.test(lower)) {
      nextRate = Math.max(0.65, Number(((doc.audio.voiceRate ?? 1.0) - 0.1).toFixed(2)));
    } else if (askedDifferentVoice) {
      nextRate = recommendation.voiceRate;
    }

    let nextPitch = doc.audio.voicePitch ?? recommendation.voicePitch;
    const explicitPitchMatch = lower.match(/([+-]?\d+(?:\.\d+)?)\s*(?:st|semitone|hz)/);
    if (explicitPitchMatch) {
      nextPitch = Math.max(-6, Math.min(6, Number(explicitPitchMatch[1])));
    } else if (/\b(deeper|lower\s+pitch|bass|baritone)\b/.test(lower)) {
      nextPitch = Math.max(-6, Number(((doc.audio.voicePitch ?? 0) - 1.5).toFixed(1)));
    } else if (/\b(higher\s+pitch|brighter)\b/.test(lower)) {
      nextPitch = Math.min(6, Number(((doc.audio.voicePitch ?? 0) + 1.5).toFixed(1)));
    } else if (askedDifferentVoice) {
      nextPitch = recommendation.voicePitch;
    }

    const updatedWithVoice: MotionDoc = computeVoiceoverAutoSyncDoc({
      ...doc,
      audio: {
        ...doc.audio,
        voiceoverEnabled: true,
        ttsVoice: chosenVoice.id,
        voiceRate: Number(nextRate.toFixed(2)),
        voicePitch: Number(nextPitch.toFixed(1)),
        voiceStyle: recommendation.voiceStyle,
      },
    });

    return {
      replyText: `Enabled **${chosenVoice.label}** at **${nextRate.toFixed(2)}x** speed and **${
        nextPitch >= 0 ? `+${nextPitch.toFixed(1)}` : nextPitch.toFixed(1)
      } st** pitch, and auto-synced all ${updatedWithVoice.beats.length} beat(s) (with full final-beat completion hold).`,
      actionKind: 'stage',
      mutatedDoc: updatedWithVoice,
    };
  }

  // Safe Zone & Aspect-Ratio Reflow Commands ("fit everything in the safe zone", "fix safe zones", "switch to 16:9")
  if (/\bsafe\s*zone\b|\bsafe\s*area\b|\bsafe\s*margin\b/.test(lower)) {
    const safeAudit = auditDocSafeZone(doc);
    const safeEnv = safeAudit.envelope;
    const isQuestionOnly =
      /\b(is|are|check|audit|any|what)\b/.test(lower) &&
      lower.includes('?') &&
      !/\b(fit|fix|move|resize|pull|bring|make)\b/.test(lower);

    if (isQuestionOnly) {
      return {
        replyText: safeAudit.allSafe
          ? `All ${doc.beats.length} beat(s) are 100% inside the **${doc.format.aspectRatio} ${safeEnv.label}** (\`X: ${safeEnv.left}%–${safeEnv.right}%\`, \`Y: ${safeEnv.top}%–${safeEnv.bottom}%\`).`
          : `I found **${safeAudit.violationCount} element(s)** extending past the **${doc.format.aspectRatio} Safe Zone** (\`X: ${safeEnv.left}%–${safeEnv.right}%\`, \`Y: ${safeEnv.top}%–${safeEnv.bottom}%\`). Say **"fit safe zone"** (or click **Fit Safe** in the top stage toolbar) and I'll resize & snap everything inside cleanly!`,
        actionKind: 'none',
      };
    }

    const allowResize = !/\b(without resiz|no resiz|don't resiz)\b/.test(lower);
    const fitRes = fitDocToSafeZone(doc, {
      onlyBeatId: /\b(this beat|current beat)\b/.test(lower) ? targetBeatId : null,
      allowResize,
      respectLocks: false,
      decollide: true,
    });
    return {
      replyText:
        fitRes.changedLayers > 0
          ? `Fitted **${fitRes.changedLayers} element(s)** across **${fitRes.changedBeats} beat(s)** cleanly inside the **${doc.format.aspectRatio} Safe Zone** (\`X: ${safeEnv.left}%–${safeEnv.right}%\`, \`Y: ${safeEnv.top}%–${safeEnv.bottom}%\`)${
              fitRes.resizedLayers > 0
                ? `, proportionally resizing ${fitRes.resizedLayers} oversized element(s)`
                : ''
            }.`
          : `Verified — every element across all ${doc.beats.length} beat(s) is already cleanly inside the **${doc.format.aspectRatio} Safe Zone** (\`X: ${safeEnv.left}%–${safeEnv.right}%\`, \`Y: ${safeEnv.top}%–${safeEnv.bottom}%\`).`,
      actionKind: fitRes.changedLayers > 0 ? 'stage' : 'none',
      mutatedDoc: fitRes.changedLayers > 0 ? fitRes.doc : undefined,
    };
  }

  const aspectSwitchMatch = lower.match(
    /\b(?:switch|change|convert|reflow|set)\b[^.?!]*?\b(9:16|16:9|1:1|4:5|5:4|4:3)\b/
  );
  if (aspectSwitchMatch) {
    const nextAspect = aspectSwitchMatch[1] as MotionDoc['format']['aspectRatio'];
    const reflowed = transformDocAspectRatio(doc, nextAspect);
    const nextEnv = getSafeZoneEnvelope(nextAspect);
    return {
      replyText: `Switched your film to **${nextAspect}** and automatically reflowed & fitted all ${reflowed.beats.length} beat(s) inside the **${nextEnv.label}** (\`X: ${nextEnv.left}%–${nextEnv.right}%\`, \`Y: ${nextEnv.top}%–${nextEnv.bottom}%\`).`,
      actionKind: 'stage',
      mutatedDoc: reflowed,
    };
  }

  if (userRequestedDifferentBackground(trimmed)) {
    const has3D = doc.beats.some((b) => b.layers.some((l) => l.kind === 'model3d'));
    const fresh = pickFreshArtDirections(
      `${trimmed} ${doc.title}`,
      doc.background,
      String(Date.now())
    ).filter((c) => !(has3D && c.bgFamily === 'threeWorld'))[0];
    if (fresh) {
      return {
        replyText: `Switched your stage atmosphere to **${fresh.label}** (\`${fresh.stageMood}\` + \`${fresh.bgPreset}\`) while keeping all ${doc.beats.length} beat${doc.beats.length > 1 ? 's' : ''} intact.`,
        actionKind: 'stage',
        mutatedDoc: {
          ...doc,
          background: {
            ...doc.background,
            stageMood: fresh.stageMood,
            family: fresh.bgFamily,
            preset: fresh.bgPreset,
          },
        },
      };
    }
  }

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
