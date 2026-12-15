import type { MotionDoc } from '../types/motionDoc';
import { resolveModelVision, type VisionPreference } from '../ai/modelCapabilityCatalog';

export { markEndpointTextOnly, clearEndpointTextOnly, type VisionPreference } from '../ai/modelCapabilityCatalog';

export function isVisionCapableModel(providerId: string, modelId: string, preference: VisionPreference = 'auto', discoveredCapability?: boolean, baseUrl?: string): boolean {
  return resolveModelVision(providerId, modelId, preference, discoveredCapability, baseUrl).allowed;
}

export async function captureBeatStageVisionSnapshot(doc: MotionDoc, beatId?: string | null, frameProgress = 0.55): Promise<string | null> {
  if (typeof document === 'undefined' || /jsdom/i.test(typeof navigator === 'undefined' ? '' : navigator.userAgent)) return null;
  try {
    const { renderCanonicalBeatSnapshot } = await import('../export/videoExportEngine');
    return (await renderCanonicalBeatSnapshot(doc, beatId ?? doc.beats[0].id, frameProgress)).dataUrl;
  } catch { return null; }
}
