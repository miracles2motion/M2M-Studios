import * as THREE from 'three';
import type { StageLayer } from '../types/motionDoc';

/**
 * v0.17 PR3 (Pillar 3): `pinTo3d` — attach a 2D layer badge to a live 3D
 * part. One shared resolver serves the Stage DOM layer, the Storyboard PNG
 * and the MP4 export: the target point is taken from the object's CURRENT
 * world matrix (Pivot3D chains, explodeProgress, motionKeyframes and spin
 * all compose into `matrixWorld` before the frame renders), projected
 * through the active foreground camera with `Vector3.project`, and hidden
 * when it lands behind the camera (`view.z > 0` / `ndc.z > 1`) or — only
 * when `hideWhenOccluded` is set — raycast-occluded by nearer geometry.
 *
 * Poses are expressed in frame percentages, never pixels, so the Stage
 * (CSS pixels) and Export (render pixels) agree bit-for-bit at any size.
 */
export interface PinLeaderPose {
  x1Pct: number;
  y1Pct: number;
  x2Pct: number;
  y2Pct: number;
  colorHex: string;
  widthPx: number;
  dotRadiusPx: number;
  animatedTrim: boolean;
  dashOffsetPx: number;
}

export interface PinFramePose {
  layerId: string;
  visible: boolean;
  /** Projected anchor point, % of frame (the dot / line start). */
  anchorXPct: number;
  anchorYPct: number;
  /** Final layer position, % of frame (anchor + screenOffsetPct, clamped). */
  xPct: number;
  yPct: number;
  leader: PinLeaderPose | null;
}

export interface ComputePinFramePosesArgs {
  /** Resolved beat layers (post stageEntities / hydration). */
  layers: readonly StageLayer[];
  camera: THREE.PerspectiveCamera;
  /** Resolve the pin target object: beat layer root, or a part inside it. */
  resolveObject: (targetId: string, partId?: string) => THREE.Object3D | null;
  /** Roots raycast for occlusion (host supplies e.g. layersGroup children). */
  occluders?: readonly THREE.Object3D[] | null;
  /** Film time (seconds) — drives the animated leader trim deterministically. */
  timeSec: number;
}

function clamp01(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Find a Group3D part object by its build-time `m2mPartId` stamp, the `group3d-part-<id>` name convention, or a bare object name (GLB nodes). */
export function findPartObject(root: THREE.Object3D, partId: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (!found && o.userData?.m2mPartId === partId) found = o;
  });
  return found ?? root.getObjectByName(`group3d-part-${partId}`) ?? root.getObjectByName(partId) ?? null;
}

function isWorldVisible(obj: THREE.Object3D): boolean {
  let o: THREE.Object3D | null = obj;
  while (o) {
    if (!o.visible) return false;
    o = o.parent;
  }
  return true;
}

export function computePinFramePoses(args: ComputePinFramePosesArgs): PinFramePose[] {
  const { layers, camera, resolveObject, occluders, timeSec } = args;
  const pinned = layers.filter((l) => l.pinTo3d);
  if (pinned.length === 0) return [];
  camera.updateMatrixWorld();
  const world = new THREE.Vector3();
  const view = new THREE.Vector3();
  let raycaster: THREE.Raycaster | null = null;
  const poses: PinFramePose[] = [];

  for (const layer of pinned) {
    const pin = layer.pinTo3d!;
    const hidden = (xPct = 0, yPct = 0): PinFramePose => ({
      layerId: layer.id,
      visible: false,
      anchorXPct: xPct,
      anchorYPct: yPct,
      xPct,
      yPct,
      leader: null,
    });

    const target = resolveObject(pin.targetId, pin.partId);
    if (!target) {
      poses.push(hidden());
      continue;
    }
    // Refresh from the live animated hierarchy (parents included) so pins
    // track pivots/explode/keyframes on the very frame they move.
    target.updateWorldMatrix(true, false);
    const off = pin.localOffsetM ?? [0, 0, 0];
    world.set(off[0] ?? 0, off[1] ?? 0, off[2] ?? 0).applyMatrix4(target.matrixWorld);

    // Behind-camera test in view space (camera looks down -Z): project()
    // alone mirrors points behind the lens, so decide BEFORE projecting.
    view.copy(world).applyMatrix4(camera.matrixWorldInverse);
    if (view.z > 0) {
      poses.push(hidden());
      continue;
    }
    const ndc = world.clone().project(camera);
    if (!Number.isFinite(ndc.x) || !Number.isFinite(ndc.y) || ndc.z > 1) {
      poses.push(hidden());
      continue;
    }
    const anchorXPct = (ndc.x * 0.5 + 0.5) * 100;
    const anchorYPct = (0.5 - ndc.y * 0.5) * 100;

    if (pin.hideWhenOccluded && occluders && occluders.length > 0) {
      raycaster ??= new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
      const dist = camera.position.distanceTo(world);
      const eps = Math.max(0.02, dist * 0.03);
      const hits = raycaster.intersectObjects([...occluders], true);
      let occluded = false;
      for (const hit of hits) {
        if (hit.distance >= dist - eps) break;
        // Points/Lines (ink atmosphere, helpers) are not occluders.
        if (hit.object.type === 'Points' || hit.object.type === 'Line') continue;
        if (isWorldVisible(hit.object)) {
          occluded = true;
          break;
        }
      }
      if (occluded) {
        poses.push(hidden(anchorXPct, anchorYPct));
        continue;
      }
    }

    const so = pin.screenOffsetPct ?? [0, 0];
    let xPct = anchorXPct + (so[0] ?? 0);
    let yPct = anchorYPct + (so[1] ?? 0);
    const clampOn = pin.clampToViewport !== false;
    if (clampOn) {
      xPct = clamp01(xPct, 0, 100);
      yPct = clamp01(yPct, 0, 100);
    }

    let leader: PinLeaderPose | null = null;
    const ll = pin.leaderLine;
    if (ll?.enabled) {
      leader = {
        x1Pct: clampOn ? clamp01(anchorXPct, 0, 100) : anchorXPct,
        y1Pct: clampOn ? clamp01(anchorYPct, 0, 100) : anchorYPct,
        x2Pct: xPct,
        y2Pct: yPct,
        colorHex: ll.colorHex ?? '#111318',
        widthPx: ll.widthPx ?? 2,
        dotRadiusPx: ll.dotRadiusPx ?? 4,
        animatedTrim: ll.animatedTrim ?? false,
        dashOffsetPx: ll.animatedTrim ? -((Math.max(0, timeSec) * 48) % 24) : 0,
      };
    }
    poses.push({ layerId: layer.id, visible: true, anchorXPct, anchorYPct, xPct, yPct, leader });
  }
  return poses;
}

/**
 * Canvas leader line (Export / Storyboard). The Stage draws the identical
 * endpoints as SVG — one pose, two surfaces, same geometry.
 */
export function drawPinLeaderToCtx(ctx: CanvasRenderingContext2D, pose: PinFramePose, width: number, height: number): void {
  const l = pose.leader;
  if (!pose.visible || !l) return;
  const x1 = (l.x1Pct / 100) * width;
  const y1 = (l.y1Pct / 100) * height;
  const x2 = (l.x2Pct / 100) * width;
  const y2 = (l.y2Pct / 100) * height;
  ctx.save();
  ctx.strokeStyle = l.colorHex;
  ctx.lineWidth = l.widthPx;
  ctx.lineCap = 'round';
  if (l.animatedTrim) {
    ctx.setLineDash([6, 4]);
    ctx.lineDashOffset = l.dashOffsetPx;
  }
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  if (l.dotRadiusPx > 0) {
    ctx.fillStyle = l.colorHex;
    ctx.beginPath();
    ctx.arc(x1, y1, l.dotRadiusPx, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
