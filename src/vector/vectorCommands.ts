import { z } from 'zod/v3';
import {
  motionDocSchema,
  vectorPaintObjectSchema,
  stageLayerSchema,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import {
  booleanVectorPaths,
  offsetVectorPath,
  type VectorBooleanOperation,
} from './booleanGeometry';
import {
  alignVectorNodes,
  closeVectorPath,
  compoundVectorPaths,
  convertVectorNodeType,
  createVectorGeometry,
  deleteVectorNode,
  flipVectorPath,
  insertVectorNode,
  joinVectorPaths,
  listVectorNodes,
  moveVectorHandle,
  moveVectorNode,
  normalizeVectorPath,
  parseVectorViewBox,
  openVectorPath,
  reverseVectorPath,
  rotateVectorPath,
  roundVectorCorners,
  serializeVectorGeometry,
  simplifyVectorPath,
  splitVectorPathAtNode,
} from './pathEditing';
import {
  resolveVectorSymbol,
  synchronizeVectorSymbols,
  vectorPath,
  vectorPathInLayer,
  vectorProperties,
} from './vectorScene';
import { vectorDash } from './vectorRendering';

export const vectorOperationSchema = z.enum([
  'set',
  'convert',
  'union',
  'subtract',
  'intersect',
  'exclude',
  'divide',
  'trim',
  'merge',
  'compound',
  'release',
  'join',
  'split',
  'outline',
  'offset',
  'repair',
  'round',
  'insertNode',
  'deleteNode',
  'moveNode',
  'moveHandle',
  'nodeType',
  'alignNodes',
  'reverse',
  'simplify',
  'open',
  'close',
  'flipHorizontal',
  'flipVertical',
  'rotate',
  'normalize',
  'mask',
  'unmask',
  'createSymbol',
  'createInstance',
  'detachSymbol',
]);
export const vectorCommandSchema = z
  .object({
    operation: vectorOperationSchema,
    layerIds: z
      .array(z.string().min(1).max(120))
      .min(1)
      .max(16)
      .refine((ids) => new Set(ids).size === ids.length, 'Select each vector only once.'),
    options: z
      .object({
        patch: stageLayerSchema
          .partial()
          .omit({
            id: true,
            kind: true,
            vectorFill: true,
            vectorStroke: true,
            vectorMaskPaint: true,
          })
          .extend({
            vectorFill: vectorPaintObjectSchema.partial().optional(),
            vectorStroke: vectorPaintObjectSchema.partial().optional(),
            vectorMaskPaint: vectorPaintObjectSchema.partial().optional(),
          })
          .strict()
          .optional(),
        node: z.number().int().min(0).max(2047).optional(),
        nodes: z.array(z.number().int().min(0).max(2047)).max(2048).optional(),
        x: z.number().min(-1e6).max(1e6).optional(),
        y: z.number().min(-1e6).max(1e6).optional(),
        handle: z.enum(['in', 'out']).optional(),
        nodeType: z.enum(['corner', 'smooth', 'symmetric']).optional(),
        alignment: z.enum(['x', 'y', 'distributeX', 'distributeY']).optional(),
        tolerance: z.number().min(0.01).max(20).optional(),
        distance: z.number().min(-1000).max(1000).optional(),
        degrees: z.number().min(-360).max(360).optional(),
        radius: z.number().min(0).max(1000).optional(),
        close: z.boolean().optional(),
        symbolId: z.string().min(1).max(100).optional(),
        maskMode: z.enum(['clip', 'alpha', 'luminance', 'inverted']).optional(),
      })
      .strict()
      .default({}),
  })
  .strict();
export type VectorCommand = z.input<typeof vectorCommandSchema>;

export function applyVectorCommand(input: MotionDoc, raw: VectorCommand): MotionDoc {
  const command = vectorCommandSchema.parse(raw);
  const doc = motionDocSchema.parse(input);
  const beat = doc.beats.find((b) => b.layers.some((layer) => layer.id === command.layerIds[0]));
  if (!beat) throw new Error('The requested vector layer no longer exists.');
  const targets = command.layerIds.map((id) => beat.layers.find((layer) => layer.id === id));
  if (targets.some((layer) => !layer || layer.kind !== 'vector'))
    throw new Error('Select vector layers from one beat.');
  const selected = targets as StageLayer[];
  const unlockOnly =
    command.operation === 'set' &&
    command.options.patch?.locked === false &&
    Object.keys(command.options.patch).length === 1;
  if (!unlockOnly && selected.some((layer) => layer.locked))
    throw new Error('Unlock selected vectors before editing them.');
  const first = selected[0];
  const primary = resolveVectorSymbol(doc, first);
  const { operation: op, options: o } = command;
  const path = vectorPath(primary);
  if (o.nodes) o.nodes = [...new Set(o.nodes)];
  if (
    [
      'insertNode',
      'deleteNode',
      'moveNode',
      'moveHandle',
      'nodeType',
      'alignNodes',
      'split',
    ].includes(op)
  ) {
    const nodes = listVectorNodes(path);
    const indexes = o.nodes ?? [o.node ?? (op === 'split' ? 1 : 0)];
    if (!indexes.length || indexes.some((index) => !nodes[index]))
      throw new Error('Select existing anchors before applying this node operation.');
    if (
      op === 'insertNode' &&
      !nodes[indexes[0]].closed &&
      nodes[indexes[0] + 1]?.subpath !== nodes[indexes[0]].subpath
    )
      throw new Error('Choose an anchor with an outgoing segment to insert a node.');
    if (op === 'deleteNode' && indexes.length >= nodes.length)
      throw new Error(
        'A path must retain at least one anchor. Delete the layer to remove it entirely.'
      );
    if (op === 'alignNodes' && indexes.length < (o.alignment?.startsWith('distribute') ? 3 : 2))
      throw new Error('Select at least two anchors to align, or three to distribute.');
  }
  let patch: Partial<StageLayer> = {};
  let replacements: StageLayer[] | undefined;
  let consumed = new Set<string>();
  const geometry = (data: string): Partial<StageLayer> => ({
    vectorPrimitive: 'path',
    vectorPathData: data,
    vectorNodeTypes: {},
  });
  const uniqueId = (stem: string) => {
    const ids = new Set(doc.beats.flatMap((b) => b.layers.map((layer) => layer.id)));
    let i = 1;
    while (ids.has(`${stem}-${i}`)) i++;
    return `${stem}-${i}`;
  };
  if (op === 'set') {
    if (!o.patch) throw new Error('Set requires a validated property patch.');
    if (
      Object.keys(o.patch).some(
        (key) =>
          !key.startsWith('vector') &&
          ![
            'name',
            'x',
            'y',
            'widthPct',
            'heightScale',
            'scale',
            'rotationDeg',
            'opacity',
            'groupId',
            'entrance',
            'soundCue',
            'locked',
            'easing',
            'exitAnimation',
            'loopMotion',
            'delaySec',
            'entranceDurationSec',
          ].includes(key)
      )
    )
      throw new Error('Vector edits may only change vector, styling, and placement properties.');
    const { vectorFill, vectorStroke, vectorMaskPaint, ...properties } = o.patch;
    patch = {
      ...properties,
      ...(vectorFill ? { vectorFill: { ...primary.vectorFill, ...vectorFill } } : {}),
      ...(vectorStroke ? { vectorStroke: { ...primary.vectorStroke, ...vectorStroke } } : {}),
      ...(vectorMaskPaint
        ? { vectorMaskPaint: { ...primary.vectorMaskPaint, ...vectorMaskPaint } }
        : {}),
    };
  } else if (
    [
      'union',
      'subtract',
      'intersect',
      'exclude',
      'divide',
      'trim',
      'merge',
      'compound',
      'join',
      'mask',
    ].includes(op)
  ) {
    if (selected.length < 2)
      throw new Error(
        `${op} requires at least two vectors. Select the base first and cutter second.`
      );
    if (op === 'join' || op === 'mask') {
      if (selected.length !== 2) throw new Error(`${op} requires exactly two vectors.`);
    }
    if (selected.some((layer) => layer.vectorSymbolSourceId || layer.vectorSymbolId))
      throw new Error('Detach symbol instances or duplicate the master before combining vectors.');
    if (selected.some((layer) => layer.vectorRepeaterCopies > 1))
      throw new Error(
        'Set repeater Copies to 1 before combining base paths. Repeater animation is not expanded destructively.'
      );
    const aligned = selected.map((layer) => vectorPathInLayer(layer, primary, doc));
    if (
      op === 'divide' ||
      op === 'trim' ||
      (op === 'merge' &&
        !selected.every(
          (layer) =>
            layer.vectorFill.kind === 'solid' &&
            JSON.stringify(layer.vectorFill) === JSON.stringify(primary.vectorFill)
        ))
    ) {
      if (op === 'divide' && selected.length !== 2)
        throw new Error('Divide two vectors at a time to keep every resulting piece editable.');
      const sources = [
        ...new Set(selected.flatMap((layer) => [...layer.vectorSourceIds, layer.id])),
      ].slice(0, 32);
      replacements = selected.flatMap((layer, i) => {
        let result = vectorPath(layer);
        const cutters =
          op === 'divide' ? selected.filter((_, index) => index !== i) : selected.slice(i + 1);
        for (const cutter of cutters)
          result = booleanVectorPaths(result, vectorPathInLayer(cutter, layer, doc), 'subtract');
        return result
          ? [
              stageLayerSchema.parse({
                ...layer,
                ...geometry(result),
                vectorSourceIds: sources,
                groupId: primary.groupId ?? `vector-pieces-${first.id}`,
                ...(op === 'trim' || op === 'merge'
                  ? { vectorStroke: { ...layer.vectorStroke, kind: 'none' } }
                  : {}),
              }),
            ]
          : [];
      });
      if (op === 'divide') {
        const intersection = booleanVectorPaths(aligned[0], aligned[1], 'intersect');
        if (intersection)
          replacements.push(
            stageLayerSchema.parse({
              ...primary,
              ...geometry(intersection),
              id: uniqueId(`${first.id}-intersection`),
              name: `${first.name.slice(0, 40)} Intersection`,
              vectorSourceIds: sources,
              groupId: primary.groupId ?? `vector-pieces-${first.id}`,
            })
          );
      }
      if (!replacements.length)
        replacements = [
          stageLayerSchema.parse({ ...primary, ...geometry(''), vectorSourceIds: sources }),
        ];
    } else if (op === 'compound') patch = geometry(compoundVectorPaths(aligned));
    else if (op === 'join') patch = geometry(joinVectorPaths(aligned[0], aligned[1], o.close));
    else if (op === 'mask')
      patch = { vectorClipPathData: aligned[1], vectorMaskMode: o.maskMode ?? 'clip' };
    else
      patch = {
        ...geometry(
          aligned
            .slice(1)
            .reduce(
              (result, next) => booleanVectorPaths(result, next, op as VectorBooleanOperation),
              aligned[0]
            )
        ),
        ...(op === 'merge'
          ? { vectorStroke: { ...primary.vectorStroke, kind: 'none' as const } }
          : {}),
      };
    consumed = new Set(selected.slice(1).map((layer) => layer.id));
    patch.vectorSourceIds = [
      ...new Set([...first.vectorSourceIds, ...selected.map((layer) => layer.id)]),
    ].slice(0, 32);
  } else if (op === 'release') {
    const item = createVectorGeometry(path);
    if (item.children.length < 2) throw new Error('This path has only one subpath.');
    replacements = item.children.map((child, i) =>
      stageLayerSchema.parse({
        ...primary,
        ...geometry(serializeVectorGeometry(child as paper.Path)),
        id: i === 0 ? first.id : uniqueId(`${first.id}-part-${i}`),
        name: `${first.name.slice(0, 45)} Part ${i + 1}`,
        vectorSymbolId: undefined,
        vectorSymbolSourceId: undefined,
      })
    );
  } else if (op === 'split') {
    const result = splitVectorPathAtNode(path, o.node ?? 1);
    if (!result) throw new Error('Choose an interior node on an open path to split it.');
    replacements = result
      .filter((data) => data.trim())
      .map((data, i) =>
        stageLayerSchema.parse({
          ...primary,
          ...geometry(data),
          id: i === 0 ? first.id : uniqueId(`${first.id}-split`),
          name: `${first.name.slice(0, 45)} ${i + 1}`,
          vectorSymbolId: undefined,
          vectorSymbolSourceId: undefined,
        })
      );
  } else if (op === 'createSymbol') {
    if (first.vectorSymbolSourceId)
      throw new Error('Detach this instance before making it a master.');
    patch = { vectorSymbolId: o.symbolId ?? `symbol-${first.id}`, vectorSymbolSourceId: undefined };
  } else if (op === 'createInstance') {
    const symbolId = first.vectorSymbolSourceId ?? first.vectorSymbolId;
    if (!symbolId) throw new Error('Create a symbol master first.');
    const instance = stageLayerSchema.parse({
      ...primary,
      id: uniqueId(`${first.id}-instance`),
      name: `${first.name.slice(0, 45)} Instance`,
      x: Math.min(110, first.x + 8),
      y: Math.min(110, first.y + 6),
      vectorSymbolId: undefined,
      vectorSymbolSourceId: symbolId,
    });
    replacements = [first, instance];
  } else if (op === 'detachSymbol')
    patch = {
      ...vectorProperties(primary),
      vectorSymbolId: undefined,
      vectorSymbolSourceId: undefined,
    };
  else if (op === 'unmask') {
    const original = stageLayerSchema.parse({
      ...primary,
      vectorMaskMode: 'none',
      vectorClipPathData: undefined,
    });
    replacements = primary.vectorClipPathData
      ? [
          original,
          stageLayerSchema.parse({
            ...primary,
            ...geometry(primary.vectorClipPathData),
            id: uniqueId(`${first.id}-released-mask`),
            name: `${first.name.slice(0, 40)} Released Mask`,
            vectorMaskMode: 'none',
            vectorClipPathData: undefined,
            vectorFill: primary.vectorMaskPaint,
            vectorMaskOpacity: 1,
            vectorSymbolId: undefined,
            vectorSymbolSourceId: undefined,
          }),
        ]
      : [original];
  } else if (op === 'convert') patch = geometry(path);
  else if (op === 'reverse') patch = geometry(reverseVectorPath(path));
  else if (op === 'simplify') patch = geometry(simplifyVectorPath(path, o.tolerance ?? 0.8));
  else if (op === 'open') patch = geometry(openVectorPath(path));
  else if (op === 'close') patch = geometry(closeVectorPath(path));
  else if (op === 'flipHorizontal' || op === 'flipVertical')
    patch = geometry(
      flipVectorPath(
        path,
        primary.vectorViewBox,
        op === 'flipHorizontal' ? 'horizontal' : 'vertical'
      )
    );
  else if (op === 'rotate')
    patch = geometry(rotateVectorPath(path, primary.vectorViewBox, o.degrees ?? 90));
  else if (op === 'normalize') {
    const normalized = normalizeVectorPath(path, primary.vectorViewBox);
    const box = parseVectorViewBox(primary.vectorViewBox);
    const scale = 100 / Math.max(box.width, box.height);
    patch = {
      ...geometry(normalized.pathData),
      vectorViewBox: normalized.viewBox,
      vectorStrokeWidth: primary.vectorStrokeWidth * scale,
      vectorDashArray: primary.vectorDashArray
        ? primary.vectorDashArray
            .split(/[ ,]+/)
            .map((value) => Number((Number(value) * scale).toFixed(4)))
            .join(' ')
        : '',
      vectorDashOffset: primary.vectorDashOffset * scale,
      vectorClipPathData: primary.vectorClipPathData
        ? normalizeVectorPath(primary.vectorClipPathData, primary.vectorViewBox).pathData
        : undefined,
    };
  } else if (op === 'outline') {
    if (primary.vectorStroke.kind === 'none' || primary.vectorStrokeWidth <= 0)
      throw new Error('Add a visible stroke before outlining it.');
    patch = {
      ...geometry(
        offsetVectorPath(
          path,
          primary.vectorStrokeWidth / 2,
          true,
          primary.vectorStrokeLinejoin,
          primary.vectorStrokeLinecap,
          vectorDash(primary, 1)
        )
      ),
      vectorFill: primary.vectorStroke,
      vectorStroke: { ...primary.vectorStroke, kind: 'none' },
      vectorStrokeWidth: 0,
      vectorTrimStart: 0,
      vectorTrimEnd: 1,
      vectorTrimAnimated: false,
      vectorDashArray: '',
      vectorDashOffset: 0,
    };
  } else if (op === 'offset')
    patch = geometry(offsetVectorPath(path, o.distance ?? 2, false, primary.vectorStrokeLinejoin));
  else if (op === 'repair') {
    const item = createVectorGeometry(path) as paper.CompoundPath & {
      resolveCrossings(): paper.CompoundPath;
    };
    patch = geometry(
      serializeVectorGeometry(
        item.resolveCrossings().reorient(primary.vectorFillRule === 'nonzero')
      )
    );
  } else if (op === 'round') patch = geometry(roundVectorCorners(path, o.radius ?? 4, o.nodes));
  else if (op === 'insertNode') patch = geometry(insertVectorNode(path, o.node ?? 0));
  else if (op === 'deleteNode') {
    let data = path;
    for (const node of [...(o.nodes ?? [o.node ?? 0])].sort((a, b) => b - a))
      data = deleteVectorNode(data, node);
    patch = geometry(data);
  } else if (op === 'moveNode') {
    if (o.x === undefined || o.y === undefined)
      throw new Error('Moving a node requires finite x and y coordinates.');
    patch = {
      ...geometry(moveVectorNode(path, o.node ?? 0, o.x, o.y)),
      vectorNodeTypes: primary.vectorNodeTypes,
    };
  } else if (op === 'moveHandle') {
    if (o.x === undefined || o.y === undefined)
      throw new Error('Moving a handle requires finite x and y coordinates.');
    patch = {
      ...geometry(
        moveVectorHandle(
          path,
          o.node ?? 0,
          o.handle ?? 'out',
          o.x,
          o.y,
          o.nodeType ?? primary.vectorNodeTypes[String(o.node ?? 0)]
        )
      ),
      vectorNodeTypes: primary.vectorNodeTypes,
    };
  } else if (op === 'nodeType') {
    let data = path;
    const types = { ...primary.vectorNodeTypes };
    for (const index of o.nodes ?? [o.node ?? 0]) {
      data = convertVectorNodeType(data, index, o.nodeType ?? 'smooth');
      types[String(index)] = o.nodeType ?? 'smooth';
    }
    patch = { ...geometry(data), vectorNodeTypes: types };
  } else if (op === 'alignNodes')
    patch = geometry(alignVectorNodes(path, o.nodes ?? [], o.alignment ?? 'x'));
  if (
    op !== 'createInstance' &&
    op !== 'unmask' &&
    (replacements || consumed.size) &&
    (first.vectorSymbolSourceId || first.vectorSymbolId)
  )
    throw new Error('Detach the symbol before changing its structure.');
  const applyPatch = (layer: StageLayer): StageLayer => {
    const resolved = resolveVectorSymbol(doc, layer);
    const requested = op === 'set' ? o.patch : undefined;
    return stageLayerSchema.parse({
      ...layer,
      ...patch,
      ...(requested?.vectorFill
        ? { vectorFill: { ...resolved.vectorFill, ...requested.vectorFill } }
        : {}),
      ...(requested?.vectorStroke
        ? { vectorStroke: { ...resolved.vectorStroke, ...requested.vectorStroke } }
        : {}),
      ...(requested?.vectorMaskPaint
        ? { vectorMaskPaint: { ...resolved.vectorMaskPaint, ...requested.vectorMaskPaint } }
        : {}),
    });
  };
  const result = {
    ...doc,
    beats: doc.beats.map((b) =>
      b.id !== beat.id
        ? b
        : {
            ...b,
            layers: b.layers.flatMap((layer) =>
              consumed.has(layer.id)
                ? []
                : layer.id === first.id
                  ? (replacements ?? [applyPatch(layer)])
                  : op === 'set' && command.layerIds.includes(layer.id)
                    ? [applyPatch(layer)]
                    : [layer]
            ),
          }
    ),
  };
  return synchronizeVectorSymbols(motionDocSchema.parse(result), doc);
}
