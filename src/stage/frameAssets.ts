import type { MediaFit, MediaKind, StageLayer, WidgetData } from '../types/motionDoc';

/**
 * Milestone B (Phase 5 item 4): live-asset resolution for BrowserFrame /
 * DeviceFrameCard. A widget references either a direct user-upload URL
 * (`frameMediaUrl`) or a sibling media/logo layer in the same beat
 * (`frameAssetLayerId`, the Slots-friendly source of truth). Pure data
 * lookup shared by Stage preview and MP4 export, so both surfaces resolve
 * the same asset. Returns undefined for legacy static-mock docs.
 */
export interface FrameAsset {
  url: string;
  kind: MediaKind;
  fit: MediaFit;
}

export function resolveFrameAsset(
  widgetData: WidgetData | undefined,
  siblings: readonly StageLayer[] = []
): FrameAsset | undefined {
  if (!widgetData) return undefined;
  const fit = widgetData.frameMediaFit ?? 'cover';
  const direct = (widgetData.frameMediaUrl ?? '').trim();
  if (direct) {
    return { url: direct, kind: widgetData.frameMediaKind ?? 'image', fit };
  }
  const ref = (widgetData.frameAssetLayerId ?? '').trim();
  if (!ref) return undefined;
  const target = siblings.find((s) => s.id === ref);
  if (!target) return undefined;
  if (target.kind === 'media' && (target.mediaUrl ?? '').trim()) {
    return { url: target.mediaUrl!.trim(), kind: target.mediaKind ?? 'image', fit };
  }
  if (target.kind === 'logo' && (target.logoDataUrl ?? '').trim()) {
    return { url: target.logoDataUrl!.trim(), kind: 'image', fit };
  }
  return undefined;
}
