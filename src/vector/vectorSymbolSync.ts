import type { MotionDoc, StageLayer } from '../types/motionDoc';

/**
 * v0.14.0 (G1): pure vector-symbol synchronisation with zero geometry deps.
 * The store imports THIS leaf instead of vectorScene, which pulls pathEditing
 * (paper/svgpath) into the /projects entry graph.
 */
export function vectorProperties(layer: StageLayer): Partial<StageLayer> {
  return Object.fromEntries(
    Object.entries(layer).filter(
      ([key]) =>
        key.startsWith('vector') &&
        !['vectorSymbolId', 'vectorSymbolSourceId', 'vectorSourceIds'].includes(key)
    )
  ) as Partial<StageLayer>;
}

export function synchronizeVectorSymbols(doc: MotionDoc, previous?: MotionDoc): MotionDoc {
  const all = doc.beats.flatMap((beat) => beat.layers);
  const masters = new Map<string, StageLayer>();
  for (const layer of all)
    if (layer.kind === 'vector' && layer.vectorSymbolId && !layer.vectorSymbolSourceId) {
      if (masters.has(layer.vectorSymbolId))
        throw new Error(`Duplicate vector symbol master: ${layer.vectorSymbolId}`);
      masters.set(layer.vectorSymbolId, layer);
    }
  if (previous) {
    const before = previous.beats.flatMap((beat) => beat.layers);
    for (const instance of all.filter((layer) => layer.vectorSymbolSourceId)) {
      const old = before.find((layer) => layer.id === instance.id);
      const master = masters.get(instance.vectorSymbolSourceId!);
      const oldMaster = before.find(
        (layer) =>
          layer.vectorSymbolId === instance.vectorSymbolSourceId && !layer.vectorSymbolSourceId
      );
      if (
        old &&
        master &&
        oldMaster &&
        JSON.stringify(vectorProperties(master)) === JSON.stringify(vectorProperties(oldMaster)) &&
        JSON.stringify(vectorProperties(instance)) !== JSON.stringify(vectorProperties(old))
      ) {
        masters.set(instance.vectorSymbolSourceId!, { ...master, ...vectorProperties(instance) });
      }
    }
  }
  return {
    ...doc,
    beats: doc.beats.map((beat) => ({
      ...beat,
      layers: beat.layers.map((layer) => {
        if (layer.vectorSymbolId && !layer.vectorSymbolSourceId)
          return masters.get(layer.vectorSymbolId) ?? layer;
        if (!layer.vectorSymbolSourceId) return layer;
        const master = masters.get(layer.vectorSymbolSourceId);
        return master
          ? { ...layer, ...vectorProperties(master) }
          : { ...layer, vectorSymbolSourceId: undefined };
      }),
    })),
  };
}
