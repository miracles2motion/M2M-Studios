import { stageLayerSchema, type StageLayer } from '../types/motionDoc';

/**
 * Phase 7 (Launch Film) compound dealers: deterministic layer compounds the agent
 * can stamp and then steer — a mascot with poses/expressions/props and idle life,
 * and device scenes whose screens carry live UI. Compounds are ordinary grouped
 * layers (groupId 'mascot' / 'device'), so every existing tool (patchLayer,
 * keyframes, guard, export) works on them; re-stamping replaces the group.
 */

export interface MascotOptions {
  name?: string;
  x?: number;
  y?: number;
  widthPct?: number;
  body?: string;
  belly?: string;
  accent?: string;
  ink?: string;
  pose?: 'idle' | 'wave' | 'celebrate' | 'hold' | 'point';
  expression?: 'happy' | 'wow' | 'calm';
  prop?: 'none' | 'sailorHat' | 'chefHat' | 'bouquet' | 'giftBox';
  delaySec?: number;
}

export interface DeviceOptions {
  scene?: 'approval' | 'lockScreen' | 'chat' | 'call' | 'booking' | 'waveform';
  x?: number;
  y?: number;
  widthPct?: number;
  appName?: string;
  title?: string;
  body?: string;
  price?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  time?: string;
  day?: string;
  contact?: string;
  caption?: string;
  accent?: string;
  ink?: string;
  paper?: string;
  delaySec?: number;
}

type LayerInput = Record<string, unknown>;

const vec = (input: LayerInput): LayerInput => ({ kind: 'vector', vectorFill: { kind: 'solid', color: '#888888' }, vectorStroke: { kind: 'none' }, ...input });
const txt = (input: LayerInput): LayerInput => ({ kind: 'text', align: 'left', ...input });
const grad = (color: string, secondaryColor: string) => ({ kind: 'radialGradient', color, secondaryColor });

export function buildMascotLayers(beatId: string, raw: MascotOptions = {}): StageLayer[] {
  const o = {
    name: raw.name?.trim() || 'Mascot',
    x: raw.x ?? 68, y: raw.y ?? 60, widthPct: raw.widthPct ?? 24,
    body: raw.body ?? '#B7A6F5', belly: raw.belly ?? '#EFE9FF', accent: raw.accent ?? '#FF9FB2',
    ink: raw.ink ?? '#262040', pose: raw.pose ?? 'idle', expression: raw.expression ?? 'happy',
    prop: raw.prop ?? 'none', delaySec: raw.delaySec ?? 0,
  };
  const W = o.widthPct;
  const H = W * 0.92; // body height in stage-% terms (approx, renderer aspect-corrects)
  const cx = o.x; const cy = o.y;
  const id = (part: string) => `${beatId}-mascot-${part}`;
  const base = { groupId: 'mascot', entrance: 'none' as const, delaySec: o.delaySec };
  const blink = (part: string) => [1.4, 3.9].flatMap((t, i) => ([
    { id: `${part}-b${i}a`, timeSec: t, channel: 'scale' as const, value: 1, easing: 'easeInOut' as const },
    { id: `${part}-b${i}b`, timeSec: t + 0.09, channel: 'scale' as const, value: 0.12, easing: 'easeInOut' as const },
    { id: `${part}-b${i}c`, timeSec: t + 0.18, channel: 'scale' as const, value: 1, easing: 'easeInOut' as const },
  ]));
  const armRot = (side: 1 | -1): number => {
    if (o.pose === 'wave') return side === 1 ? -125 : 18;
    if (o.pose === 'celebrate') return side === 1 ? -118 : 118;
    if (o.pose === 'hold') return side === 1 ? -48 : 48;
    if (o.pose === 'point') return side === 1 ? -82 : 18;
    return side === 1 ? -18 : 18;
  };
  const layers: LayerInput[] = [
    vec({ ...base, id: id('shadow'), name: `${o.name} shadow`, x: cx, y: cy + H * 0.54, z: 0, widthPct: W * 0.94, heightScale: 0.42, vectorPrimitive: 'ellipse', vectorFill: { kind: 'solid', color: o.ink }, opacity: 0.16 }),
    vec({ ...base, id: id('feet'), name: `${o.name} feet`, x: cx, y: cy + H * 0.48, z: 1, widthPct: W * 0.62, heightScale: 0.4, vectorPrimitive: 'path', vectorPathData: 'M 12 50 a 13 8 0 1 0 26 0 a 13 8 0 1 0 -26 0 M 62 50 a 13 8 0 1 0 26 0 a 13 8 0 1 0 -26 0', vectorFill: { kind: 'solid', color: o.body } }),
    vec({
      ...base, id: id('body'), name: `${o.name} body`, x: cx, y: cy, z: 2, widthPct: W, heightScale: 1.04, vectorPrimitive: 'blob', vectorFill: grad(o.belly, o.body), entrance: 'popSpring',
      motionModifiers: [
        { id: id('breathe'), kind: 'pulse', channel: 'scale', amplitude: 0.022, frequencyHz: 0.22, phaseDeg: 0, seed: 7 },
        { id: id('bob'), kind: 'oscillate', channel: 'y', amplitude: 0.7, frequencyHz: 0.22, phaseDeg: 0, seed: 11 },
        ...(o.pose === 'celebrate' ? [{ id: id('hop'), kind: 'bounce' as const, channel: 'y' as const, amplitude: 2.4, frequencyHz: 0.85, phaseDeg: 0, seed: 5 }] : []),
      ],
    }),
    vec({ ...base, id: id('belly'), name: `${o.name} belly`, x: cx, y: cy + H * 0.18, z: 3, widthPct: W * 0.58, heightScale: 0.78, vectorPrimitive: 'ellipse', vectorFill: { kind: 'solid', color: o.belly }, opacity: 0.8 }),
    vec({ ...base, id: id('armL'), name: `${o.name} arm`, x: cx - W * 0.52, y: cy + H * 0.06, z: 3, widthPct: Math.max(0.5, W * 0.2), heightScale: 1.6, rotationDeg: armRot(-1), vectorPrimitive: 'ellipse', vectorFill: { kind: 'solid', color: o.body } }),
    vec({
      ...base, id: id('armR'), name: `${o.name} arm`, x: cx + W * 0.52, y: cy + H * 0.06, z: 3, widthPct: Math.max(0.5, W * 0.2), heightScale: 1.6, rotationDeg: armRot(1), vectorPrimitive: 'ellipse', vectorFill: { kind: 'solid', color: o.body },
      ...(o.pose === 'wave' ? { motionModifiers: [{ id: id('waveArm'), kind: 'oscillate' as const, channel: 'rotationDeg' as const, amplitude: 13, frequencyHz: 1.7, phaseDeg: 0, seed: 3 }] } : {}),
    }),
    vec({ ...base, id: id('blush'), name: `${o.name} blush`, x: cx, y: cy - H * 0.03, z: 4, widthPct: W * 0.66, heightScale: 0.4, vectorPrimitive: 'path', vectorPathData: 'M 6 50 a 11 7 0 1 0 22 0 a 11 7 0 1 0 -22 0 M 72 50 a 11 7 0 1 0 22 0 a 11 7 0 1 0 -22 0', vectorFill: { kind: 'solid', color: o.accent }, opacity: 0.55 }),
    vec({ ...base, id: id('eyes'), name: `${o.name} eyes`, x: cx, y: cy - H * 0.12, z: 5, widthPct: W * 0.42, heightScale: 0.42, vectorPrimitive: 'path', vectorPathData: o.expression === 'wow' ? 'M 20 50 a 10 12 0 1 0 20 0 a 10 12 0 1 0 -20 0 M 60 50 a 10 12 0 1 0 20 0 a 10 12 0 1 0 -20 0' : 'M 22 50 a 8 10 0 1 0 16 0 a 8 10 0 1 0 -16 0 M 62 50 a 8 10 0 1 0 16 0 a 8 10 0 1 0 -16 0', vectorFill: { kind: 'solid', color: o.ink }, motionKeyframes: blink(id('eyes')) }),
    vec({ ...base, id: id('eyeShine'), name: `${o.name} eye shine`, x: cx, y: cy - H * 0.145, z: 6, widthPct: W * 0.42, heightScale: 0.42, vectorPrimitive: 'path', vectorPathData: 'M 24.5 42 a 3 3.6 0 1 0 6 0 a 3 3.6 0 1 0 -6 0 M 64.5 42 a 3 3.6 0 1 0 6 0 a 3 3.6 0 1 0 -6 0', vectorFill: { kind: 'solid', color: '#FFFFFF' }, opacity: 0.95 }),
    o.expression === 'wow'
      ? vec({ ...base, id: id('mouth'), name: `${o.name} mouth`, x: cx, y: cy + H * 0.04, z: 5, widthPct: Math.max(0.5, W * 0.1), vectorPrimitive: 'circle', vectorFill: { kind: 'solid', color: o.ink } })
      : vec({ ...base, id: id('mouth'), name: `${o.name} mouth`, x: cx, y: cy + H * 0.015, z: 5, widthPct: Math.max(0.5, W * 0.3), heightScale: 0.62, vectorPrimitive: 'path', vectorPathData: 'M 32 36 Q 50 64 68 36', vectorFill: { kind: 'none' }, vectorStroke: { kind: 'solid', color: o.ink }, vectorStrokeWidth: 6 }),
  ];
  if (o.prop === 'sailorHat') {
    layers.push(
      vec({ ...base, id: id('hatBrim'), name: `${o.name} sailor hat`, x: cx, y: cy - H * 0.47, z: 7, widthPct: W * 0.6, heightScale: 0.4, vectorPrimitive: 'ellipse', vectorFill: { kind: 'solid', color: '#FFFFFF' } }),
      vec({ ...base, id: id('hatTop'), name: `${o.name} sailor hat top`, x: cx, y: cy - H * 0.55, z: 7, widthPct: W * 0.42, heightScale: 0.5, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 40, vectorFill: { kind: 'solid', color: '#FFFFFF' } }),
      vec({ ...base, id: id('hatBand'), name: `${o.name} hat band`, x: cx, y: cy - H * 0.485, z: 8, widthPct: W * 0.46, heightScale: 0.4, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 40, vectorFill: { kind: 'solid', color: o.ink } }),
    );
  } else if (o.prop === 'chefHat') {
    layers.push(
      vec({ ...base, id: id('hatPuff'), name: `${o.name} chef hat`, x: cx, y: cy - H * 0.52, z: 7, widthPct: W * 0.52, heightScale: 0.72, vectorPrimitive: 'cloud', vectorFill: { kind: 'solid', color: '#FFFFFF' } }),
      vec({ ...base, id: id('hatBand'), name: `${o.name} hat band`, x: cx, y: cy - H * 0.44, z: 8, widthPct: W * 0.44, heightScale: 0.4, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 30, vectorFill: { kind: 'solid', color: '#E8E4F5' } }),
    );
  } else if (o.prop === 'bouquet') {
    const tulipColors = [o.accent, '#F26D8D', '#FFFFFF'];
    const tulips = [-0.11, 0, 0.11].map((off, i) => vec({
      ...base, id: id(`tulip${i}`), name: `${o.name} tulip`, x: cx + off * W,
      y: cy + H * 0.22 - (i === 1 ? H * 0.03 : 0), z: 8, widthPct: Math.max(0.5, W * 0.13), heightScale: 1.15,
      vectorPrimitive: 'heart', vectorFill: { kind: 'solid', color: tulipColors[i] },
    }));
    layers.push(
      vec({ ...base, id: id('stems'), name: `${o.name} bouquet stems`, x: cx, y: cy + H * 0.36, z: 7, widthPct: Math.max(0.5, W * 0.2), heightScale: 1.1, rotationDeg: 180, vectorPrimitive: 'triangle', vectorFill: { kind: 'solid', color: '#3E9B6B' } }),
      ...tulips,
    );
  } else if (o.prop === 'giftBox') {
    layers.push(
      vec({ ...base, id: id('gift'), name: `${o.name} gift`, x: cx + W * 0.52, y: cy + H * 0.34, z: 7, widthPct: W * 0.34, heightScale: 0.85, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 18, vectorFill: { kind: 'solid', color: o.accent } }),
      vec({ ...base, id: id('giftRibbon'), name: `${o.name} gift ribbon`, x: cx + W * 0.52, y: cy + H * 0.34, z: 8, widthPct: Math.max(0.5, W * 0.34), heightScale: 0.85, vectorPrimitive: 'path', vectorPathData: 'M 44 2 H 56 V 98 H 44 Z M 2 44 H 98 V 56 H 2 Z', vectorFill: { kind: 'solid', color: '#FFFFFF' }, opacity: 0.85 }),
    );
  }
  return layers.map((layer) => stageLayerSchema.parse(layer));
}

/** Phone + live-UI compound. All scenes share one device frame; UI slots are layers. */
export function buildDeviceSceneLayers(beatId: string, raw: DeviceOptions = {}): StageLayer[] {
  const o = {
    scene: raw.scene ?? 'approval', x: raw.x ?? 50, y: raw.y ?? 54, widthPct: raw.widthPct ?? 27,
    appName: raw.appName ?? 'Wisp', title: raw.title ?? 'Allow the order?', body: raw.body ?? '',
    price: raw.price ?? '', primaryLabel: raw.primaryLabel ?? 'Allow', secondaryLabel: raw.secondaryLabel ?? 'Deny',
    time: raw.time ?? '8:02', day: raw.day ?? 'Thursday', contact: raw.contact ?? 'Gran',
    caption: raw.caption ?? '', accent: raw.accent ?? '#6C4CF1', ink: raw.ink ?? '#17141F', paper: raw.paper ?? '#FFFFFF',
    delaySec: raw.delaySec ?? 0,
  };
  const PW = o.widthPct; const PH = PW * 1.06; // phone height in stage-% terms (approx)
  const id = (part: string) => `${beatId}-device-${part}`;
  const base = { groupId: 'device', entrance: 'none' as const, delaySec: o.delaySec };
  const phoneX = o.scene === 'approval' ? o.x - PW * 0.85 : o.x;
  const cardX = o.x + PW * 0.95;
  const layers: LayerInput[] = [
    vec({ ...base, id: id('frame'), name: 'Phone frame', x: phoneX, y: o.y, z: 10, widthPct: PW, heightScale: 2.02, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 26, vectorFill: { kind: 'solid', color: o.ink }, entrance: 'slideUp' }),
    vec({ ...base, id: id('screen'), name: 'Phone screen', x: phoneX, y: o.y, z: 11, widthPct: PW * 0.93, heightScale: 1.94, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 22, vectorFill: { kind: 'linearGradient', color: '#DCD2FF', secondaryColor: '#FFD9C4' } }),
    vec({ ...base, id: id('notch'), name: 'Phone notch', x: phoneX, y: o.y - PH * 0.92, z: 12, widthPct: Math.max(0.5, PW * 0.32), heightScale: 0.42, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 40, vectorFill: { kind: 'solid', color: o.ink } }),
  ];
  const screenText = (part: string, text: string, dx: number, dy: number, size: number, extra: LayerInput = {}) =>
    txt({ ...base, id: id(part), name: part, text, x: phoneX + dx, y: o.y + dy, z: 13, widthPct: PW * 0.8, fontSizeMu: size, align: 'center', colorTone: 'custom', customColor: '#FFFFFF', fontWeight: 800, ...extra });
  if (o.scene === 'lockScreen' || o.scene === 'approval') {
    layers.push(
      screenText('day', o.day, 0, -PH * 0.62, 2.0, { fontWeight: 600 }),
      screenText('time', o.time, 0, -PH * 0.42, 6.4),
      vec({ ...base, id: id('notifCard'), name: 'Notification card', x: phoneX, y: o.y + PH * 0.05, z: 12, widthPct: PW * 0.8, heightScale: 0.52, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 24, vectorFill: { kind: 'solid', color: o.paper }, opacity: 0.96 }),
      vec({ ...base, id: id('notifIcon'), name: 'Notification icon', x: phoneX - PW * 0.3, y: o.y + PH * 0.0, z: 13, widthPct: Math.max(0.5, PW * 0.13), vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 30, vectorFill: { kind: 'solid', color: o.accent } }),
      screenText('notifTitle', o.appName, -PW * 0.08, -PH * 0.045, 1.9, { align: 'left', colorTone: 'custom', customColor: o.ink }),
      screenText('notifBody', o.body || 'Needs your OK first.', -PW * 0.08, PH * 0.055, 1.6, { align: 'left', fontWeight: 500, colorTone: 'custom', customColor: '#5A5570' }),
    );
  }
  if (o.scene === 'approval') {
    const cw = PW * 1.3;
    layers.push(
      vec({ ...base, id: id('card'), name: 'Approval card', x: cardX, y: o.y - PH * 0.1, z: 14, widthPct: cw, heightScale: 1.02, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 16, vectorFill: { kind: 'solid', color: o.paper }, entrance: 'popSpring', delaySec: o.delaySec + 0.25 }),
      vec({ ...base, id: id('cardIcon'), name: 'Approval app icon', x: cardX - cw * 0.4, y: o.y - PH * 0.1 - PH * 0.36, z: 15, widthPct: Math.max(0.5, PW * 0.14), vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 30, vectorFill: { kind: 'solid', color: o.accent } }),
      txt({ ...base, id: id('cardApp'), name: 'Approval app', text: o.appName, x: cardX - cw * 0.22, y: o.y - PH * 0.1 - PH * 0.36, z: 15, widthPct: cw * 0.5, fontSizeMu: 2.0, fontWeight: 700, colorTone: 'custom', customColor: o.ink }),
      txt({ ...base, id: id('cardTitle'), name: 'Approval title', text: o.title, x: cardX, y: o.y - PH * 0.1 - PH * 0.2, z: 15, widthPct: cw * 0.84, fontSizeMu: 3.1, fontWeight: 800, colorTone: 'custom', customColor: o.ink }),
      ...(o.body ? [txt({ ...base, id: id('cardBody'), name: 'Approval body', text: o.body, x: cardX, y: o.y - PH * 0.1 + PH * 0.02, z: 15, widthPct: cw * 0.84, fontSizeMu: 1.9, fontWeight: 500, colorTone: 'custom', customColor: '#5A5570' })] : []),
      ...(o.price ? [txt({ ...base, id: id('cardPrice'), name: 'Approval price', text: o.price, x: cardX - cw * 0.26, y: o.y - PH * 0.1 + PH * 0.17, z: 15, widthPct: cw * 0.4, fontSizeMu: 2.6, fontWeight: 800, colorTone: 'custom', customColor: o.ink })] : []),
      vec({ ...base, id: id('btnPrimary'), name: 'Allow button', x: cardX - cw * 0.22, y: o.y - PH * 0.1 + PH * 0.36, z: 15, widthPct: cw * 0.42, heightScale: 0.42, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 40, vectorFill: { kind: 'solid', color: o.accent } }),
      txt({ ...base, id: id('btnPrimaryText'), name: 'Allow label', text: o.primaryLabel, x: cardX - cw * 0.22, y: o.y - PH * 0.1 + PH * 0.36, z: 16, widthPct: cw * 0.42, fontSizeMu: 2.1, fontWeight: 700, align: 'center', colorTone: 'custom', customColor: '#FFFFFF' }),
      vec({ ...base, id: id('btnSecondary'), name: 'Deny button', x: cardX + cw * 0.24, y: o.y - PH * 0.1 + PH * 0.36, z: 15, widthPct: cw * 0.38, heightScale: 0.42, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 40, vectorFill: { kind: 'solid', color: '#EFEDF7' } }),
      txt({ ...base, id: id('btnSecondaryText'), name: 'Deny label', text: o.secondaryLabel, x: cardX + cw * 0.24, y: o.y - PH * 0.1 + PH * 0.36, z: 16, widthPct: cw * 0.38, fontSizeMu: 2.1, fontWeight: 700, align: 'center', colorTone: 'custom', customColor: o.ink }),
    );
  }
  if (o.scene === 'chat') {
    const bubbles: Array<[string, number, string, boolean]> = [
      ['Need anything for Friday?', -1, '#FFFFFF', false],
      ['Book Osteria Nina, 7 pm please', 1, o.accent, true],
      ['Done — table for 2 confirmed', -1, '#FFFFFF', false],
    ];
    bubbles.forEach(([text, side, color, light], i) => {
      layers.push(
        vec({ ...base, id: id(`bubble${i}`), name: 'Chat bubble', x: phoneX + side * PW * 0.16, y: o.y - PH * 0.4 + i * PH * 0.3, z: 12, widthPct: PW * 0.62, heightScale: 0.5, vectorPrimitive: 'speechBubble', vectorFill: { kind: 'solid', color } }),
        txt({ ...base, id: id(`bubbleText${i}`), name: 'Chat text', text, x: phoneX + side * PW * 0.16, y: o.y - PH * 0.4 + i * PH * 0.3, z: 13, widthPct: PW * 0.54, fontSizeMu: 1.7, fontWeight: 600, align: 'center', colorTone: 'custom', customColor: light ? '#FFFFFF' : o.ink }),
      );
    });
  }
  if (o.scene === 'call') {
    layers.push(
      vec({ ...base, id: id('callScreen'), name: 'Call screen', x: phoneX, y: o.y, z: 12, widthPct: PW * 0.93, heightScale: 1.94, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 22, vectorFill: { kind: 'linearGradient', color: '#241B3A', secondaryColor: '#17141F' } }),
      screenText('callName', o.contact, 0, -PH * 0.4, 3.4),
      vec({ ...base, id: id('callHeart'), name: 'Call heart', x: phoneX, y: o.y - PH * 0.05, z: 13, widthPct: Math.max(0.5, PW * 0.22), vectorPrimitive: 'heart', vectorFill: { kind: 'solid', color: '#F26D8D' } }),
      vec({ ...base, id: id('callAccept'), name: 'Accept call', x: phoneX - PW * 0.2, y: o.y + PH * 0.62, z: 13, widthPct: Math.max(0.5, PW * 0.17), vectorPrimitive: 'circle', vectorFill: { kind: 'solid', color: '#35C759' } }),
      vec({ ...base, id: id('callDecline'), name: 'Decline call', x: phoneX + PW * 0.2, y: o.y + PH * 0.62, z: 13, widthPct: Math.max(0.5, PW * 0.17), vectorPrimitive: 'circle', vectorFill: { kind: 'solid', color: '#FF3B30' } }),
    );
  }
  if (o.scene === 'booking') {
    const cw = PW * 1.5;
    layers.length = 0;
    layers.push(
      vec({ ...base, id: id('card'), name: 'Booking card', x: o.x, y: o.y, z: 14, widthPct: cw, heightScale: 0.95, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 14, vectorFill: { kind: 'solid', color: o.paper }, entrance: 'popSpring' }),
      txt({ ...base, id: id('cardTitle'), name: 'Booking title', text: o.title, x: o.x - cw * 0.1, y: o.y - PH * 0.3, z: 15, widthPct: cw * 0.7, fontSizeMu: 2.8, fontWeight: 800, colorTone: 'custom', customColor: o.ink }),
      txt({ ...base, id: id('cardBody'), name: 'Booking body', text: o.body || 'Fri · 7:00 pm · Table for 2', x: o.x - cw * 0.1, y: o.y - PH * 0.08, z: 15, widthPct: cw * 0.7, fontSizeMu: 1.9, fontWeight: 500, colorTone: 'custom', customColor: '#5A5570' }),
      vec({ ...base, id: id('btnPrimary'), name: 'Booking confirm', x: o.x, y: o.y + PH * 0.24, z: 15, widthPct: cw * 0.8, heightScale: 0.4, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 40, vectorFill: { kind: 'solid', color: o.accent } }),
      txt({ ...base, id: id('btnPrimaryText'), name: 'Booking confirm label', text: o.primaryLabel === 'Allow' ? 'Confirm booking' : o.primaryLabel, x: o.x, y: o.y + PH * 0.24, z: 16, widthPct: cw * 0.8, fontSizeMu: 2.1, fontWeight: 700, align: 'center', colorTone: 'custom', customColor: '#FFFFFF' }),
    );
  }
  if (o.scene === 'waveform') {
    layers.length = 0;
    layers.push(
      vec({ ...base, id: id('pill'), name: 'Voice note pill', x: o.x, y: o.y, z: 14, widthPct: PW * 1.7, heightScale: 0.42, vectorPrimitive: 'capsule', vectorFill: { kind: 'solid', color: o.ink }, entrance: 'popSpring' }),
      vec({
        ...base, id: id('waveBars'), name: 'Waveform bars', x: o.x, y: o.y, z: 15, widthPct: PW * 1.45, heightScale: 0.42,
        vectorPrimitive: 'path',
        vectorPathData: Array.from({ length: 11 }, (_, i) => { const h = 18 + ((i * 37) % 10) * 5.2; const x = 4 + i * 8.6; return `M ${x} ${50 - h / 2} h 4.6 v ${h} h -4.6 Z`; }).join(' '),
        vectorFill: { kind: 'solid', color: '#FFFFFF' },
        motionModifiers: [{ id: id('wavePulse'), kind: 'pulse' as const, channel: 'scale' as const, amplitude: 0.16, frequencyHz: 1.3, phaseDeg: 0, seed: 4 }],
      }),
      ...(o.caption ? [txt({ ...base, id: id('caption'), name: 'Voice caption', text: o.caption, x: o.x, y: o.y + PH * 0.3, z: 15, widthPct: PW * 1.9, fontSizeMu: 2.2, fontWeight: 600, align: 'center', colorTone: 'custom', customColor: o.ink })] : []),
    );
  }
  return layers.map((layer) => stageLayerSchema.parse(layer));
}
