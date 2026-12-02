/**
 * Live agent activity (owner request, v0.08.02): the purple status bar must
 * say what the agent is actually doing right now — inspecting, drawing,
 * writing text, framing the camera, writing narration — in short phrases,
 * derived from the real stream, never a static "working…" sentence.
 *
 * Pure and testable: the label is read off the most recent operation in the
 * accumulated stream tail, so it tracks the stream as ops arrive.
 */

const ACTIVITY_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /StudioEdit\("setMascot"/g, label: 'Casting the character…' },
  { pattern: /StudioEdit\("(?:setRig|defineRig)"/g, label: 'Building the character rig…' },
  { pattern: /StudioEdit\("setRigPose"/g, label: 'Posing the character…' },
  { pattern: /StudioEdit\("setDeviceScene"/g, label: 'Building the product scene…' },
  { pattern: /StudioEdit\("(?:defineComponent|stampComponent|replaceComponent)"/g, label: 'Working with components…' },
  { pattern: /StudioEdit\("(?:setMotionKeyframes|setMotionModifiers)"/g, label: 'Directing the motion…' },
  { pattern: /StudioEdit\("particleBurst"/g, label: 'Adding the celebration…' },
  { pattern: /\\?"voiceoverLine\\?"\s*:/g, label: 'Writing the narration…' },
  { pattern: /CameraShot\(|\\?"camera\\?"\s*:\s*\{/g, label: 'Framing the camera…' },
  { pattern: /TextLayer\(/g, label: 'Writing text…' },
  { pattern: /StudioEdit\("createLayer"/g, label: 'Drawing artwork…' },
  { pattern: /VectorLayer\(/g, label: 'Drawing artwork…' },
  { pattern: /StudioEdit\("createBeat"/g, label: 'Drawing a new scene…' },
  { pattern: /StudioEdit\("createFilm"|root\s*=\s*MotionVideo/g, label: 'Building the film…' },
  { pattern: /\bScene\(/g, label: 'Drawing the scene…' },
  { pattern: /StudioEdit\("patchBeat"/g, label: 'Composing the scene…' },
  { pattern: /StudioEdit\("patchLayer"/g, label: 'Refining the artwork…' },
  { pattern: /StudioEdit\("patchProject"/g, label: 'Setting the look…' },
  { pattern: /```openui-inspect/g, label: 'Looking at the scene…' },
  { pattern: /```openui-storyboard|StoryboardBlueprint/g, label: 'Sketching the plan…' },
];

/** Short live label for what the stream is doing right now, or null. */
export function activityForStreamText(text: string): string | null {
  const tail = text.slice(-8000);
  let best: { index: number; label: string } | null = null;
  for (const { pattern, label } of ACTIVITY_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    let lastIndex = -1;
    while ((match = pattern.exec(tail)) !== null) lastIndex = match.index;
    if (lastIndex >= 0 && (!best || lastIndex > best.index)) best = { index: lastIndex, label };
  }
  return best?.label ?? null;
}
