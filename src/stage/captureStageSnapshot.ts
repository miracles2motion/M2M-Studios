import type { MotionDoc } from '../types/motionDoc';

const rejectedVisionEndpoints = new Set<string>();
export type VisionPreference = 'auto' | 'enabled' | 'disabled';

export function markEndpointTextOnly(providerId: string, modelId: string): void { rejectedVisionEndpoints.add(`${providerId}::${modelId}`.toLowerCase()); }

export function isVisionCapableModel(providerId: string, modelId: string, preference: VisionPreference = 'auto', discoveredCapability?: boolean): boolean {
  if (preference !== 'auto') return preference === 'enabled';
  if (rejectedVisionEndpoints.has(`${providerId}::${modelId}`.toLowerCase())) return false;
  if (discoveredCapability !== undefined) return discoveredCapability;
  // Known names are hints only. Unknown models can opt in through provider settings.
  return /gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|^o[134](?:-|$)|claude-(?:3|sonnet|opus|haiku)|gemini|pixtral|vision|(?:^|[-_/])vl(?:$|[-_/0-9])|llama-4|grok-[234]|kimi-k2\.5/i.test(modelId);
}

export async function captureBeatStageVisionSnapshot(doc: MotionDoc, beatId?: string | null, frameProgress = 0.55): Promise<string | null> {
  if (typeof document === 'undefined' || /jsdom/i.test(typeof navigator === 'undefined' ? '' : navigator.userAgent)) return null;
  try {
    const { renderCanonicalBeatSnapshot } = await import('../export/videoExportEngine');
    return (await renderCanonicalBeatSnapshot(doc, beatId ?? doc.beats[0].id, frameProgress)).dataUrl;
  } catch { return null; }
}
