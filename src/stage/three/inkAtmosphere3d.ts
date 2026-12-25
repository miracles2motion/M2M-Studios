/**
 * Ink atmosphere for ink-short profiles (Layer 2, v0.14.20) — seeded rain,
 * drifting motes, light shafts, a shard-swirl portal disc and ripple
 * puddles. Pure builders shared verbatim by the live Stage, the offscreen
 * export pass and the headless CLI: hosts instantiate via
 * `createInkAtmosphere3d(profile, palette)` once per beat profile and call
 * `handle.update(t)` per frame (clearly a closed-form function of `t`).
 *
 * Every random value comes from `mulberry32(seed)` (never Math.random) and
 * every parametric block is evaluated against the PROFILE seed with an
 * authored `seed` override — so the identical (profile, t) yields identical
 * geometry/rotation in all three hosts (deterministic frame hashes). All
 * geometry is disposed through the handle (hosts never hand-dispose the
 * group's geometry via `disposeObject3dResources`, which only frees
 * materials — see the cut-out rig for the same contract).
 */
import * as THREE from 'three';
import type { InkAtmosphereFx, InkShortProfile } from '../../types/motionDoc';
import { mulberry32 } from './seededRng';
import { resolveInkLookPalette, type InkLookPalette } from './inkLookPresets';

export interface InkAtmosphere3dHandle {
  group: THREE.Group;
  update: (timeSec: number) => void;
  dispose: () => void;
  /** Seconds until the rain ripple loop repeats (`0.72 ± seed wiggle`) — shown in the export report. */
  loopPeriodSec: number;
}

/** True when the profile opts any atmosphere block in (hosts gate group creation on this). */
export function hasInkAtmosphere(profile: InkShortProfile | null | undefined): boolean {
  if (!profile?.atmosphere) return false;
  const a = profile.atmosphere;
  const anyOn = (b: { enabled?: boolean; count?: number } | undefined, defCount: number): boolean => {
    if (!b) return false;
    if (b.enabled === true) return true;
    if (b.enabled === false) return false;
    return (b.count ?? defCount) > 0;
  };
  return (
    anyOn(a.rain, 420) ||
    anyOn(a.motes, 140) ||
    anyOn(a.lightShafts, 5) ||
    anyOn(a.portalDisc, 1) ||
    anyOn(a.puddles, 10)
  );
}

const MAX_RAIN = 800;
const MAX_MOTES = 280;
const MAX_SHAFTS = 8;
const MAX_PUDDLE_RIPPLES = 6;

const blockSeed = (fx: InkAtmosphereFx | undefined, profileSeed: number, key: keyof InkAtmosphereFx, defSeed: number): number => {
  const block = fx?.[key] as { seed?: number } | undefined;
  const s = block?.seed ?? defSeed;
  return (Number.isFinite(s) ? s : defSeed) + profileSeed;
};

const blockEnabled = (fx: InkAtmosphereFx | undefined, key: keyof InkAtmosphereFx, defCount: number): boolean => {
  const block = fx?.[key] as { enabled?: boolean; count?: number } | undefined;
  if (!block) return false;
  if (block.enabled === false) return false;
  if (block.enabled === true) return true;
  return (block.count ?? defCount) > 0;
};

const blockCount = (fx: InkAtmosphereFx | undefined, key: keyof InkAtmosphereFx, defCount: number, max: number): number => {
  const block = fx?.[key] as { count?: number } | undefined;
  const n = block?.count ?? defCount;
  const v = Number.isFinite(n) ? Math.round(n) : defCount;
  return Math.min(max, Math.max(0, v));
};

export function createInkAtmosphere3d(
  profile: InkShortProfile,
  paletteInput?: InkLookPalette,
  opts?: { stageWidth?: number; stageHeight?: number },
): InkAtmosphere3dHandle {
  const fx = profile.atmosphere;
  const palette = paletteInput ?? resolveInkLookPalette(profile);
  // The profile itself carries no seed; each atmosphere block seeds its own
  // stream (authored `seed` or the schema default) — `profileSeed` stays 0
  // and is kept as the seam if a profile-level seed is ever added.
  const profileSeed = 0;
  const stageW = opts?.stageWidth && opts.stageWidth > 0 ? opts.stageWidth : 12;
  const stageH = opts?.stageHeight && opts.stageHeight > 0 ? opts.stageHeight : 7;

  const group = new THREE.Group();
  group.name = 'ink-atmosphere';
  group.userData.inkAtmosphere = true;

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const updatables: Array<(t: number) => void> = [];
  let loopPeriodSec = 0.72;

  /* ---------------- rain ---------------- */
  if (blockEnabled(fx, 'rain', 420)) {
    const count = blockCount(fx, 'rain', 420, MAX_RAIN);
    if (count > 0) {
      const rainSeed = blockSeed(fx, profileSeed, 'rain', 101);
      const rng = mulberry32(rainSeed);
      const span = stageH + 2;
      loopPeriodSec = 0.72 + (rainSeed % 7) * 0.012;
      const drops = new Float32Array(count * 6);
      const meta: Array<{ x: number; z: number; speed: number; len: number; phase: number }> = [];
      for (let i = 0; i < count; i++) {
        const x = (rng() - 0.5) * stageW;
        const z = (rng() - 0.5) * stageW * 0.6;
        const speed = 0.8 + rng() * 0.5;
        const len = 0.5 + rng() * 0.5;
        const phase = rng();
        meta.push({ x, z, speed, len, phase });
        drops[i * 6 + 0] = x;
        drops[i * 6 + 1] = 0;
        drops[i * 6 + 2] = z;
        drops[i * 6 + 3] = x - 0.05;
        drops[i * 6 + 4] = -len;
        drops[i * 6 + 5] = z;
      }
      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(drops, 3));
      const mat = track(new THREE.LineBasicMaterial({ color: new THREE.Color(palette.skyHexes[1]), transparent: true, opacity: 0.55, depthWrite: false }));
      const lines = new THREE.LineSegments(geo, mat);
      lines.name = 'ink-atmosphere-rain';
      lines.frustumCulled = false;
      lines.userData.skipOutline = true;
      group.add(lines);
      updatables.push((t) => {
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        for (let i = 0; i < count; i++) {
          const m = meta[i];
          const yT = ((m.phase + (t * m.speed) / loopPeriodSec) % 1 + 1) % 1;
          const top = stageH + 1 - yT * span;
          const base = i * 6;
          arr[base + 1] = top;
          arr[base + 4] = top - m.len;
        }
        pos.needsUpdate = true;
      });
    }
  }

  /* ---------------- motes ---------------- */
  if (blockEnabled(fx, 'motes', 140)) {
    const count = blockCount(fx, 'motes', 140, MAX_MOTES);
    if (count > 0) {
      const rng = mulberry32(blockSeed(fx, profileSeed, 'motes', 202));
      const positions = new Float32Array(count * 3);
      const meta: Array<{ x: number; y: number; z: number; phase: number; drift: number }> = [];
      for (let i = 0; i < count; i++) {
        const m = {
          x: (rng() - 0.5) * stageW,
          y: rng() * stageH,
          z: (rng() - 0.5) * stageW * 0.5,
          phase: rng() * Math.PI * 2,
          drift: 0.15 + rng() * 0.4,
        };
        meta.push(m);
        positions[i * 3 + 0] = m.x;
        positions[i * 3 + 1] = m.y;
        positions[i * 3 + 2] = m.z;
      }
      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = track(new THREE.PointsMaterial({
        color: new THREE.Color(palette.accentHex),
        size: 0.045,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        sizeAttenuation: true,
      }));
      const points = new THREE.Points(geo, mat);
      points.name = 'ink-atmosphere-motes';
      points.frustumCulled = false;
      points.userData.skipOutline = true;
      group.add(points);
      updatables.push((t) => {
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        for (let i = 0; i < count; i++) {
          const m = meta[i];
          arr[i * 3 + 0] = m.x + Math.sin(t * m.drift + m.phase) * 0.35;
          arr[i * 3 + 1] = m.y + Math.sin(t * m.drift * 0.7 + m.phase * 1.3) * 0.22;
        }
        pos.needsUpdate = true;
      });
    }
  }

  /* ---------------- light shafts ---------------- */
  if (blockEnabled(fx, 'lightShafts', 5)) {
    const count = blockCount(fx, 'lightShafts', 5, MAX_SHAFTS);
    if (count > 0) {
      const rng = mulberry32(blockSeed(fx, profileSeed, 'lightShafts', 303));
      const shaftMat = track(new THREE.MeshBasicMaterial({
        color: new THREE.Color(palette.skyHexes[0]),
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
        side: THREE.DoubleSide,
      }));
      const shafts: THREE.Mesh[] = [];
      for (let i = 0; i < count; i++) {
        const w = 0.8 + rng() * 1.6;
        const geo = track(new THREE.PlaneGeometry(w, stageH * 1.4));
        const mesh = new THREE.Mesh(geo, shaftMat);
        mesh.name = 'ink-atmosphere-shaft';
        mesh.position.set((rng() - 0.5) * stageW, stageH * 0.42, -1.5 - rng() * 2);
        mesh.rotation.z = -0.42;
        mesh.userData.skipOutline = true;
        mesh.userData.baseOpacity = 0.08 + rng() * 0.06;
        group.add(mesh);
        shafts.push(mesh);
      }
      updatables.push((t) => {
        for (let i = 0; i < shafts.length; i++) {
          const m = shafts[i];
          const base = (m.userData.baseOpacity as number) ?? 0.1;
          (m.material as THREE.MeshBasicMaterial).opacity = base * (0.85 + 0.15 * Math.sin(t * 0.5 + i * 1.7));
        }
      });
    }
  }

  /* ---------------- portal disc + shards ---------------- */
  if (blockEnabled(fx, 'portalDisc', 1)) {
    const p = fx?.portalDisc;
    const center = (p?.pos as [number, number, number] | undefined) ?? [-24, 5.5, 0];
    const radius = p?.radius && p.radius > 0 ? p.radius : 6.2;
    const shardCount = Math.min(48, Math.max(0, Math.round(p?.shards ?? 12)));
    const rng = mulberry32(blockSeed(fx, profileSeed, 'portalDisc', 404));

    const discMat = track(new THREE.MeshBasicMaterial({
      color: new THREE.Color(palette.accentHex),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide,
    }));
    const discGeo = track(new THREE.CircleGeometry(radius, 40));
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.name = 'ink-atmosphere-portal';
    disc.position.set(center[0], center[1], center[2]);
    disc.userData.skipOutline = true;
    group.add(disc);

    const ringMat = track(new THREE.MeshBasicMaterial({
      color: new THREE.Color(palette.skyHexes[0]),
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      side: THREE.DoubleSide,
    }));
    const ringGeo = track(new THREE.RingGeometry(radius * 0.92, radius, 48));
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.name = 'ink-atmosphere-portal-ring';
    ring.position.copy(disc.position);
    ring.userData.skipOutline = true;
    group.add(ring);

    const shardGroup = new THREE.Group();
    shardGroup.name = 'ink-atmosphere-shards';
    shardGroup.position.copy(disc.position);
    shardGroup.userData.skipOutline = true;
    const shardMat = track(new THREE.MeshBasicMaterial({
      color: new THREE.Color(palette.accentHex),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }));
    const shardMeta: Array<{ angle: number; dist: number; speed: number; size: number; spin: number }> = [];
    for (let i = 0; i < shardCount; i++) {
      const size = radius * (0.06 + rng() * 0.12);
      const geo = track(new THREE.TetrahedronGeometry(size));
      const shard = new THREE.Mesh(geo, shardMat);
      shard.userData.skipOutline = true;
      const meta = {
        angle: rng() * Math.PI * 2,
        dist: radius * (0.4 + rng() * 0.9),
        speed: 0.3 + rng() * 0.7,
        size,
        spin: rng() * Math.PI * 2,
      };
      shardMeta.push(meta);
      shardGroup.add(shard);
    }
    group.add(shardGroup);
    updatables.push((t) => {
      const rot = t * 0.45;
      disc.rotation.z = rot;
      ring.rotation.z = -rot * 0.6;
      for (let i = 0; i < shardGroup.children.length; i++) {
        const shard = shardGroup.children[i] as THREE.Mesh;
        const m = shardMeta[i];
        const a = m.angle + rot * m.speed;
        shard.position.set(Math.cos(a) * m.dist, Math.sin(a) * m.dist, (rngCache(i) - 0.5) * 0.6);
        shard.rotation.set(t * (0.4 + m.spin * 0.05), t * 0.3 + m.spin, a);
      }
    });
    // deterministic pseudo-variation without an RNG call per frame
    const rngCache = (i: number): number => {
      const x = Math.sin((i + 1) * 127.1 + blockSeed(fx, profileSeed, 'portalDisc', 404)) * 43758.5453;
      return x - Math.floor(x);
    };
  }

  /* ---------------- puddles ---------------- */
  if (blockEnabled(fx, 'puddles', 10)) {
    const count = blockCount(fx, 'puddles', 10, 32);
    if (count > 0) {
      const rng = mulberry32(blockSeed(fx, profileSeed, 'puddles', 505));
      const puddleMat = track(new THREE.MeshBasicMaterial({
        color: new THREE.Color(palette.skyHexes[1]),
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }));
      const rippleMat = track(new THREE.MeshBasicMaterial({
        color: new THREE.Color(palette.accentHex),
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        side: THREE.DoubleSide,
      }));
      const ripples: Array<{ mesh: THREE.Mesh; x: number; z: number; phase: number; maxR: number }> = [];
      for (let i = 0; i < count; i++) {
        const x = (rng() - 0.5) * stageW;
        const z = (rng() - 0.5) * stageW * 0.5;
        const r = 0.4 + rng() * 1.1;
        const geo = track(new THREE.CircleGeometry(r, 22));
        const m = new THREE.Mesh(geo, puddleMat);
        m.name = 'ink-atmosphere-puddle';
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, 0.012, z);
        m.userData.skipOutline = true;
        group.add(m);
        const ripCount = Math.min(MAX_PUDDLE_RIPPLES, 2 + Math.floor(rng() * 3));
        for (let k = 0; k < ripCount; k++) {
          const rGeo = track(new THREE.RingGeometry(0.8, 1.0, 24));
          const rm = new THREE.Mesh(rGeo, rippleMat);
          rm.name = 'ink-atmosphere-puddle-ripple';
          rm.rotation.x = -Math.PI / 2;
          rm.position.set(x, 0.02, z);
          rm.userData.skipOutline = true;
          group.add(rm);
          ripples.push({ mesh: rm, x, z, phase: rng(), maxR: r * 0.9 });
        }
      }
      updatables.push((t) => {
        for (const rp of ripples) {
          const p = ((rp.phase + t / loopPeriodSec) % 1 + 1) % 1;
          const s = Math.max(0.001, p * rp.maxR);
          rp.mesh.scale.set(s, s, 1);
        }
      });
    }
  }

  let disposed = false;
  const update = (timeSec: number): void => {
    if (disposed) return;
    const t = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
    for (const u of updatables) u(t);
  };
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const d of disposables) {
      try { d.dispose(); } catch { /* already released */ }
    }
    disposables.length = 0;
    group.clear();
  };

  return { group, update, dispose, loopPeriodSec };
}
