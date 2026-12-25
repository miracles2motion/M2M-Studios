/**
 * Ink-Story-Shorts Phase 4 — ligne-claire palette recipes + outline policy.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  addInkOutlines,
  BLUE_MOON_LOOK,
  DARK_RIFT_LOOK,
  GOLDEN_SUN_LOOK,
  isInkOutlineSkipped,
  resolveInkLookPalette,
} from '../stage/three/inkLookPresets';
import type { InkShortProfile } from '../types/motionDoc';

describe('resolveInkLookPalette', () => {
  it('defaults to GOLDEN_SUN when the profile is absent', () => {
    const p = resolveInkLookPalette(undefined);
    expect(p.palette).toBe('GOLDEN_SUN');
    expect(p.skyHexes).toEqual(['#F5D0B5', '#F2B59A', '#E99F84']);
    expect(p.shadowHex).toBe('#263A7A');
    expect(p.deepShadowHex).toBe('#1D2C5E');
    expect(p.accentHex).toBe('#DCA906');
    expect(p.inkHex).toBe('#0B0B0B');
    expect(p.disc).toBe('sun');
    expect(p.preserveFlatColor).toBe(true);
    expect(GOLDEN_SUN_LOOK.shadowHex).toBe('#263A7A');
  });

  it('resolves BLUE_MOON indigo night values', () => {
    const p = resolveInkLookPalette({ palette: 'BLUE_MOON' } as never);
    expect(p.palette).toBe('BLUE_MOON');
    expect(p.disc).toBe('moon');
    expect(p.skyHexes[0]).toBe('#0D1430');
    expect(p.rimHex).toBe('#CFE8FF');
    expect(BLUE_MOON_LOOK.inkHex).toBe('#0B0B0B');
  });

  it('CUSTOM applies authored overrides over the GOLDEN_SUN base', () => {
    const p = resolveInkLookPalette({
      palette: 'CUSTOM',
      skyHex: '#A0B0C0',
      shadowHex: '#112233',
      accentHex: '#FF8800',
      outlineInkHex: '#101010',
      outlineThickness: 0.01,
      preserveFlatColor: false,
    } as never);
    expect(p.palette).toBe('CUSTOM');
    expect(p.skyHexes).toEqual(['#A0B0C0', '#A0B0C0', '#A0B0C0']);
    expect(p.shadowHex).toBe('#112233');
    expect(p.accentHex).toBe('#FF8800');
    expect(p.inkHex).toBe('#101010');
    expect(p.outlineThickness).toBe(0.01);
    expect(p.preserveFlatColor).toBe(false);
    expect(p.disc).toBe('sun');
  });
});

describe('addInkOutlines skip policy', () => {
  const toonMesh = (name: string) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshToonMaterial({ color: '#FFFFFF' }));
    mesh.name = name;
    return mesh;
  };

  it('outlines 3D architecture meshes only', () => {
    const root = new THREE.Group();
    const building = toonMesh('building');
    const card = toonMesh('cutout-torso');
    const ground = toonMesh('groundShadow');
    const flagged = toonMesh('flagged');
    flagged.userData.skipInkOutline = true;
    const basic = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    basic.name = 'flatCard';
    root.add(building, card, ground, flagged, basic);

    expect(addInkOutlines(root)).toBe(1);
    expect(building.children.some((c) => c.name === 'toon-outline')).toBe(true);
    expect(card.children.length).toBe(0);
    expect(ground.children.length).toBe(0);
    expect(flagged.children.length).toBe(0);
    expect(basic.children.length).toBe(0);
  });

  it('isInkOutlineSkipped names the flat layers explicitly', () => {
    expect(isInkOutlineSkipped(toonMesh('cutout-head'))).toBe(true);
    expect(isInkOutlineSkipped(toonMesh('shadowFloor'))).toBe(true);
    expect(isInkOutlineSkipped(toonMesh('tower'))).toBe(false);
  });

  it('resolves DARK_RIFT (v0.14.19 Layer 2 cinematic recipe)', () => {
    const p = resolveInkLookPalette({ palette: 'DARK_RIFT' } as InkShortProfile);
    expect(p.palette).toBe('DARK_RIFT');
    expect(p.accentHex).toBe('#22D3EE');
    expect(p.rimHex).toBe('#22D3EE');
    expect(p.inkHex).toBe('#05070D');
    expect(p.shadowHex).toBe('#0B1120');
    expect(p.disc).toBe('none');
    expect(DARK_RIFT_LOOK.palette).toBe('DARK_RIFT');
    // CUSTOM still starts from GOLDEN_SUN and applies authored overrides
    const custom = resolveInkLookPalette({ palette: 'CUSTOM', skyHex: '#101010' } as InkShortProfile);
    expect(custom.palette).toBe('CUSTOM');
    expect(custom.skyHexes).toEqual(['#101010', '#101010', '#101010']);
  });
});
