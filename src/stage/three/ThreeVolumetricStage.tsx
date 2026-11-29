import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { BeatNode, MotionDoc } from '../../types/motionDoc';
import type { AccessibleStagePalette } from '../stageContrast';
import { buildDioramaAssemblyGroup, evaluateDioramaPose } from './dioramaAssemblies';
import { buildAndUpdateInstancedWorld } from './instancedWorlds3d';
import { resolveSilhouetteState } from './materials3d';

interface ThreeVolumetricStageProps {
  doc: MotionDoc;
  beat: BeatNode;
  palette: AccessibleStagePalette;
  timeSec: number;
  localSec: number;
  localProgress: number;
  camPitchDeg: number;
  camYawDeg: number;
  camRollDeg: number;
  camZoom: number;
  width: number;
  height: number;
  onFrameSample?: (frameTimeMs: number, drawCalls: number, triangles: number) => void;
}

/**
 * Single-Context Deterministic Three.js Volumetric Stage (`M3`):
 *  - Renders GPU-instanced 3D background worlds (`family === 'threeWorld'`)
 *  - Renders all `layer.kind === 'model3d'` volumetric clay, SDF hardware, beveled `Text3D` & `.glb` models
 *  - Maps `(layer.x%, layer.y%, layer.scale, layer.heightScale)` directly onto the PerspectiveCamera frustum
 *    so 8-handle selection boxes & pointer dragging align 1:1 with the rendered 3D object!
 */
export const ThreeVolumetricStage: React.FC<ThreeVolumetricStageProps> = ({
  doc,
  beat,
  palette,
  timeSec,
  localSec,
  localProgress,
  camPitchDeg,
  camYawDeg,
  camRollDeg,
  camZoom,
  width,
  height,
  onFrameSample,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    worldBgGroup: THREE.Group;
    layersGroup: THREE.Group;
    shadowFloor: THREE.Mesh;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    fillLight: THREE.HemisphereLight;
    layerCache: Map<string, { sig: string; group: THREE.Group }>;
  } | null>(null);

  const sampleCounterRef = useRef(0);

  // Initialize ONE single reusable WebGL2 context on mount and dispose cleanly on unmount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Guard headless / jsdom test environments where WebGL is absent
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, Math.max(0.2, width / Math.max(1, height)), 0.1, 60);
    camera.position.set(0, 0, 8.5);

    const fillLight = new THREE.HemisphereLight('#FFFFFF', '#1E2235', 0.85);
    scene.add(fillLight);

    const keyLight = new THREE.DirectionalLight('#FFF8EE', 2.2);
    keyLight.position.set(3.8, 5.6, 5.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.bias = -0.0008;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#8FD7EF', 1.25);
    rimLight.position.set(-4.5, 2.5, -3.2);
    scene.add(rimLight);

    // Transparent contact-shadow studio floor plane
    const shadowFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.ShadowMaterial({ opacity: 0.22 })
    );
    shadowFloor.rotation.x = -Math.PI / 2;
    shadowFloor.position.y = -2.25;
    shadowFloor.receiveShadow = true;
    scene.add(shadowFloor);

    const worldBgGroup = new THREE.Group();
    const layersGroup = new THREE.Group();
    scene.add(worldBgGroup);
    scene.add(layersGroup);

    const layerCache = new Map<string, { sig: string; group: THREE.Group }>();
    engineRef.current = {
      renderer,
      scene,
      camera,
      worldBgGroup,
      layersGroup,
      shadowFloor,
      keyLight,
      rimLight,
      fillLight,
      layerCache,
    };

    return () => {
      renderer.dispose();
      engineRef.current = null;
    };
  }, []);

  // Deterministic frame update whenever timestamp, camera, size, or MotionDoc changes
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng || width < 16 || height < 16) return;

    const t0 = performance.now();
    const {
      renderer,
      scene,
      camera,
      worldBgGroup,
      layersGroup,
      shadowFloor,
      keyLight,
      rimLight,
      fillLight,
      layerCache,
    } = eng;

    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = 38 / Math.max(0.65, camZoom);
    camera.updateProjectionMatrix();

    // Lighting rig switch (`softboxCyclorama` vs high-drama `macroKeyLight`)
    if (doc.background.lightingRig === 'macroKeyLight') {
      fillLight.intensity = 0.26;
      keyLight.intensity = 3.1;
      keyLight.position.set(2.6, 6.2, 3.4);
      rimLight.intensity = 1.65;
    } else {
      fillLight.intensity = 0.92;
      keyLight.intensity = 2.05;
      keyLight.position.set(3.8, 5.4, 5.2);
      rimLight.intensity = 1.15;
    }
    rimLight.color.set(palette.fgAccent2);

    // Silhouette / 1-frame negative flash mode (`kit.py` / `blender.md`)
    const silState = resolveSilhouetteState(
      doc.background.flatSilhouetteMode,
      doc.background.silhouetteFlashAtPct ?? 0,
      localProgress
    );
    if (silState === 'flashNegative') {
      renderer.setClearColor('#FFFFFF', 0.94);
    } else if (silState === 'flatSilhouette') {
      renderer.setClearColor('#05060A', 0.92);
    } else {
      renderer.setClearColor('#000000', 0);
    }

    // 1. Update GPU-Instanced 3D Background World if family === 'threeWorld'
    if (doc.background.family === 'threeWorld' && silState === 'normal') {
      worldBgGroup.visible = true;
      buildAndUpdateInstancedWorld(worldBgGroup, doc.background.preset, timeSec, palette);
    } else {
      worldBgGroup.visible = false;
    }

    // 2. Apply beat 6-DoF camera orientation to the volumetric scene root
    const pitchRad = THREE.MathUtils.degToRad(camPitchDeg * 0.55);
    const yawRad = THREE.MathUtils.degToRad(camYawDeg * 0.55);
    const rollRad = THREE.MathUtils.degToRad(camRollDeg * 0.55);
    worldBgGroup.rotation.set(pitchRad * 0.5, yawRad * 0.5, rollRad * 0.5);

    // Visible world frustum dimensions at z = 0 (`camera.position.z = 8.5`)
    const frustumHalfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * camera.position.z;
    const frustumHalfW = frustumHalfH * camera.aspect;

    // Collect 3D layers on active beat (`model3d` layers)
    const active3DLayers = beat.layers.filter((l) => l.kind === 'model3d');
    const activeIds = new Set(active3DLayers.map((l) => l.id));

    // Prune removed layers from scene
    for (const [id, entry] of layerCache.entries()) {
      if (!activeIds.has(id)) {
        layersGroup.remove(entry.group);
        layerCache.delete(id);
      }
    }

    shadowFloor.visible = active3DLayers.some((l) => l.castShadow3d) && silState === 'normal';

    for (const layer of active3DLayers) {
      const assembly = layer.assembly3d ?? 'FocusCoreDome';
      const primaryColor =
        layer.colorTone === 'custom' && layer.customColor
          ? layer.customColor
          : layer.colorTone === 'secondary'
          ? palette.fgSecondary
          : palette.fgAccent;

      const sig = [
        assembly,
        layer.material3d,
        primaryColor,
        palette.fgAccent2,
        layer.rimTint ?? '',
        layer.roughness3d,
        layer.metalness3d,
        layer.extrudeDepth,
        layer.bevelSize,
        layer.text3dContent ?? '',
        layer.glbDataUrl ?? '',
        layer.castShadow3d,
        layer.opacity.toFixed(2),
        silState,
      ].join('|');

      let entry = layerCache.get(layer.id);
      if (!entry || entry.sig !== sig) {
        if (entry) layersGroup.remove(entry.group);
        const built = buildDioramaAssemblyGroup({
          assembly,
          materialPreset: layer.material3d,
          primaryHex: primaryColor,
          secondaryHex: palette.fgAccent2,
          rimTintHex: layer.rimTint,
          roughness: layer.roughness3d,
          metalness: layer.metalness3d,
          extrudeDepth: layer.extrudeDepth,
          bevelSize: layer.bevelSize,
          text3dContent: layer.text3dContent,
          glbDataUrl: layer.glbDataUrl,
          castShadow: layer.castShadow3d,
          opacity: layer.opacity,
          silhouetteState: silState,
        });
        layersGroup.add(built);
        entry = { sig, group: built };
        layerCache.set(layer.id, entry);
      }

      // Map normalized `(x: 0..100%, y: 0..100%)` directly onto the z=0 world frustum!
      const worldX = ((layer.x - 50) / 50) * frustumHalfW;
      const worldY = ((50 - layer.y) / 50) * frustumHalfH;
      const worldZ = (layer.z / 120) * 1.2;

      entry.group.position.set(worldX, worldY, worldZ);

      // Base scale tied to widthPct & 4-corner `layer.scale` & `heightScale`
      const baseScale = (layer.widthPct / 58) * layer.scale * 0.92;
      entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);

      entry.group.rotation.set(
        THREE.MathUtils.degToRad(layer.rot3dX) + pitchRad,
        THREE.MathUtils.degToRad(layer.rot3dY) + yawRad,
        THREE.MathUtils.degToRad(-layer.rotationDeg) + rollRad
      );

      evaluateDioramaPose(
        entry.group,
        assembly,
        localSec,
        localProgress,
        layer.squashIntensity,
        layer.spinSpeed
      );
    }

    renderer.render(scene, camera);

    const frameMs = Number((performance.now() - t0).toFixed(2));
    sampleCounterRef.current += 1;
    if (onFrameSample && sampleCounterRef.current % 45 === 1) {
      onFrameSample(frameMs, renderer.info.render.calls, renderer.info.render.triangles);
    }
  }, [
    doc,
    beat,
    palette,
    timeSec,
    localSec,
    localProgress,
    camPitchDeg,
    camYawDeg,
    camRollDeg,
    camZoom,
    width,
    height,
    onFrameSample,
  ]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      }}
    />
  );
};
