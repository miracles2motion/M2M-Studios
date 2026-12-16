import { thingDefinitionSchema, type MotionDoc, type ThingDefinition } from '../types/motionDoc';

type Definitions = NonNullable<MotionDoc['thingDefinitions']>;

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, stable(entry)]));
  return value;
}

function equivalent(left: ThingDefinition, right: ThingDefinition): boolean {
  const normalize = (value: ThingDefinition) => {
    const parsed = thingDefinitionSchema.safeParse(value);
    const { id: _id, ...rest } = parsed.success ? parsed.data : value;
    return JSON.stringify(stable(rest));
  };
  return normalize(left) === normalize(right);
}

function bounded(value: string, max = 60): string {
  if (value.length <= max) return value;
  let hash = 2166136261; for (const ch of value) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  const suffix = `-${(hash >>> 0).toString(36)}`;
  return `${value.slice(0, max - suffix.length)}${suffix}`;
}

/** Preserve project instances; a conflicting imported Thing gets a deterministic, scoped ID. */
export function resolveSkillThingDefinitions(existing: Definitions = [], imported: Definitions = [], skillId = 'skill'): { definitions: Definitions; references: Map<string, string> } {
  const definitions = [...existing];
  const byId = new Map(definitions.map((entry) => [entry.id, entry]));
  const reserved = new Set([...byId.keys(), ...imported.map((entry) => entry.id)]);
  const references = new Map<string, string>();
  for (const entry of imported) {
    const prior = byId.get(entry.id);
    if (prior && equivalent(prior, entry)) continue;
    if (!prior) {
      byId.set(entry.id, entry); definitions.push(entry); continue;
    }
    const stem = bounded(`skill-${skillId}-${entry.id}`, 50);
    let id = stem, suffix = 2;
    while (byId.has(id) && !equivalent(byId.get(id)!, entry) || !byId.has(id) && reserved.has(id)) id = bounded(`${stem}-${suffix++}`);
    if (!byId.has(id)) { const renamed = { ...entry, id }; byId.set(id, renamed); definitions.push(renamed); }
    references.set(entry.id, id);
    reserved.add(id);
  }
  return { definitions, references };
}

/** Remap only imported references; project-owned layers must never pass through this helper. */
export function remapSkillThingReferences<T>(value: T, references: ReadonlyMap<string, string>): T {
  if (!references.size) return value;
  if (Array.isArray(value)) return value.map((entry) => remapSkillThingReferences(entry, references)) as T;
  if (value && typeof value === 'object') {
    const output = { ...value } as Record<string, unknown>;
    for (const [key, entry] of Object.entries(output)) {
      if (key === 'thingInstance' && entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const instance = entry as Record<string, unknown>;
        const id = typeof instance.thingId === 'string' ? references.get(instance.thingId) : undefined;
        if (id) output[key] = { ...instance, thingId: id };
      } else output[key] = remapSkillThingReferences(entry, references);
    }
    return output as T;
  }
  return value;
}
