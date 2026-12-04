import type { StageLayer } from './motionDoc';

/**
 * Blueprint Pillar 2 / R3: nested components with override slots.
 *
 * A component is a reusable set of layers in local coordinates (its origin (0, 0) is the instance point,
 * and layers are in stage-percent units). A beat instance places a component at (x, y) with a scale.
 * Slots name a child layer's `text` or `customColor` field, and an instance's `overrides` fill them.
 *
 * Expansion is a pure pre-pass run by `normalizeMotionDoc`, so Stage, export and lint read the same layers.
 * Expanded children carry `layerRole: 'component'` and an id prefixed with `<instanceId>.`. Re-normalising
 * strips them first, so the pass is idempotent.
 *
 * Limits: nesting depth 3, at most 96 layers per instance tree, cycles rejected. A bad instance is dropped
 * and reported in `errors`; it never throws. Editing an expanded child in Stage is overwritten by the next
 * normalisation: change the component definition or an override instead.
 */
export const MAX_COMPONENT_DEPTH = 3;
export const MAX_COMPONENT_LAYERS = 96;

export type ComponentSlotField =
  | 'text'
  | 'customColor'
  | 'primitiveColor'
  | 'emissiveColor'
  | 'emissiveIntensity'
  | 'material3d'
  | 'opacity'
  | 'rotationDeg'
  | 'z'
  | 'widthPct'
  | 'spinSpeed'
  | 'deform3d'
  | 'loopMotion'
  | 'entranceDelaySec';

export interface ComponentSlotLike { id: string; layerId: string; field: ComponentSlotField }
export interface ComponentOverrideLike {
  text?: string;
  customColor?: string;
  primitiveColor?: string;
  emissiveColor?: string;
  emissiveIntensity?: number;
  material3d?: StageLayer['material3d'];
  opacity?: number;
  rotationDeg?: number;
  z?: number;
  widthPct?: number;
  spinSpeed?: number;
  deform3d?: StageLayer['deform3d'];
  loopMotion?: StageLayer['loopMotion'];
  entranceDelaySec?: number;
}
export interface ComponentInstanceLike {
  id: string;
  componentId: string;
  x: number;
  y: number;
  scale: number;
  overrides?: Record<string, ComponentOverrideLike>;
}
export interface ComponentDefLike {
  id: string;
  layers: StageLayer[];
  instances?: ComponentInstanceLike[];
  slots?: ComponentSlotLike[];
}

export interface ComponentExpansion {
  layers: StageLayer[];
  errors: string[];
}

interface Frame { x: number; y: number; scale: number }

export function isExpandedComponentLayer(layer: StageLayer, instanceIds: ReadonlySet<string>): boolean {
  if (layer.layerRole !== 'component') return false;
  const dot = layer.id.indexOf('.');
  return dot > 0 && instanceIds.has(layer.id.slice(0, dot));
}

export function expandComponentInstances(
  instances: readonly ComponentInstanceLike[],
  components: readonly ComponentDefLike[],
): ComponentExpansion {
  const errors: string[] = [];
  const out: StageLayer[] = [];
  const defs = new Map(components.map((c) => [c.id, c]));
  for (const inst of instances) {
    const layers = expandOne(inst, defs, { x: 0, y: 0, scale: 1 }, [], inst.id, 1, errors, inst.overrides ?? {});
    if (layers) out.push(...layers);
  }
  return { layers: out, errors };
}

function expandOne(
  inst: ComponentInstanceLike,
  defs: ReadonlyMap<string, ComponentDefLike>,
  parent: Frame,
  stack: string[],
  prefix: string,
  depth: number,
  errors: string[],
  overrides: Record<string, ComponentOverrideLike>,
): StageLayer[] | null {
  const def = defs.get(inst.componentId);
  if (!def) { errors.push(`Instance ${inst.id} references unknown component ${inst.componentId}.`); return null; }
  if (stack.includes(def.id)) { errors.push(`Component ${def.id} cannot contain itself (cycle at ${inst.id}).`); return null; }
  if (depth > MAX_COMPONENT_DEPTH) { errors.push(`Instance ${inst.id} is nested deeper than ${MAX_COMPONENT_DEPTH} levels.`); return null; }

  if (depth === 1) {
    // Top-level override keys must name a slot here or a slot in a nested instance ("<nestedId>/<slotId>").
    const own = new Set((def.slots ?? []).map((sl) => sl.id));
    const nestedIds = new Set((def.instances ?? []).map((n) => n.id));
    for (const key of Object.keys(overrides)) {
      const slash = key.indexOf('/');
      const ok = slash < 0 ? own.has(key) : nestedIds.has(key.slice(0, slash));
      if (!ok) errors.push(`Instance ${inst.id} overrides unknown slot "${key}" on ${def.id}.`);
    }
  }
  const frame: Frame = {
    x: parent.x + inst.x * parent.scale,
    y: parent.y + inst.y * parent.scale,
    scale: parent.scale * inst.scale,
  };
  const out: StageLayer[] = [];

  for (const child of def.layers) {
    // Slots are addressed by slot id; a layer may carry several slots (e.g. text and colour).
    const next: StageLayer = {
      ...child,
      id: `${prefix}.${child.id}`,
      x: frame.x + child.x * frame.scale,
      y: frame.y + child.y * frame.scale,
      widthPct: child.widthPct * frame.scale,
      layerRole: 'component',
      groupId: child.groupId ? `${prefix}.${child.groupId}` : prefix,
      parentLayerId: child.parentLayerId ? `${prefix}.${child.parentLayerId}` : undefined,
      layoutParentId: child.layoutParentId ? `${prefix}.${child.layoutParentId}` : undefined,
    };
    for (const slot of def.slots ?? []) {
      if (slot.layerId !== child.id) continue;
      const override = overrides[slot.id];
      if (!override) continue;
      if (slot.field === 'customColor' && override.customColor !== undefined) {
        next.customColor = override.customColor;
        next.colorTone = 'custom';
      } else if (slot.field !== 'customColor') {
        const val = override[slot.field];
        if (val !== undefined) {
          (next as Record<string, unknown>)[slot.field] = val;
        }
      }
    }
    out.push(next);
  }

  // Nested instances inside this component. Outer overrides addressed as "<nestedId>/<slot>" are passed down.
  for (const nested of def.instances ?? []) {
    const nestedOverrides: Record<string, ComponentOverrideLike> = {};
    for (const [key, value] of Object.entries(overrides)) {
      if (key.startsWith(`${nested.id}/`)) nestedOverrides[key.slice(nested.id.length + 1)] = value;
    }
    const merged = { ...(nested.overrides ?? {}), ...nestedOverrides };
    const sub = expandOne({ ...nested, overrides: merged }, defs, frame, [...stack, def.id], `${prefix}.${nested.id}`, depth + 1, errors, merged);
    // A structural failure anywhere in the tree drops the whole top-level instance, not a partial one.
    if (!sub) return null;
    out.push(...sub);
  }

  if (out.length > MAX_COMPONENT_LAYERS) {
    errors.push(`Instance ${inst.id} expands to ${out.length} layers; the limit is ${MAX_COMPONENT_LAYERS}.`);
    return null;
  }
  return out;
}
