/**
 * Milestone B / Phase 4: Zero-eval Deterministic Motion Expressions,
 * Manim-style ValueTracker, Roving Keyframes & Time Remap (src/stage/motionExpressions.ts)
 *
 * Pure deterministic TypeScript math parser & evaluator (zero eval / zero new Function)
 * so Stage Preview, thumbnails, and WebCodecs MP4 Export are 100% frame-identical.
 */
import type { BeatNode, LayerEasing, MotionKeyframe, StageLayer } from '../types/motionDoc';
import { clamp, evaluateLayerEasingCurve, lerp, springEval } from './physics';

/* ==========================================================================
   1. Layer Time Remap (speed, freezeAtSec, posterizeFps)
   ========================================================================== */

export function evaluateLayerTimeRemap(
  timeSec: number,
  timeRemap?: StageLayer['timeRemap']
): number {
  const safeTime = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
  if (!timeRemap) return safeTime;

  if (typeof timeRemap.freezeAtSec === 'number' && Number.isFinite(timeRemap.freezeAtSec)) {
    return Math.max(0, timeRemap.freezeAtSec);
  }

  const speed = typeof timeRemap.speed === 'number' && Number.isFinite(timeRemap.speed)
    ? Math.max(0, timeRemap.speed)
    : 1;

  let remapped = safeTime * speed;

  if (
    typeof timeRemap.posterizeFps === 'number' &&
    Number.isFinite(timeRemap.posterizeFps) &&
    timeRemap.posterizeFps > 0
  ) {
    remapped = Math.floor(remapped * timeRemap.posterizeFps) / timeRemap.posterizeFps;
  }

  return Math.max(0, remapped);
}

/* ==========================================================================
   2. Manim-style ValueTracker Evaluation
   ========================================================================== */

export type ValueTrackerSpec = Omit<NonNullable<BeatNode['valueTrackers']>[number], 'easing'> & {
  easing?: LayerEasing | 'springSnappy' | string;
};

export function evaluateValueTracker(tracker: ValueTrackerSpec, timeSec: number): number {
  const startSec = Number.isFinite(tracker.startSec) ? tracker.startSec : 0;
  const endSec = Number.isFinite(tracker.endSec) ? tracker.endSec : 2;
  const from = Number.isFinite(tracker.from) ? tracker.from : 0;
  const to = Number.isFinite(tracker.to) ? tracker.to : 1;

  if (!Number.isFinite(timeSec) || timeSec <= startSec) return from;
  if (endSec <= startSec || timeSec >= endSec) return to;

  const span = endSec - startSec;
  const tRel = timeSec - startSec;
  const u = clamp(tRel / span, 0, 1);

  let eased: number;
  switch (tracker.easing) {
    case 'linear':
      eased = u;
      break;
    case 'easeIn':
      eased = u * u * u;
      break;
    case 'easeOut':
      eased = evaluateLayerEasingCurve('easeOut', tRel, span, false);
      break;
    case 'easeInOut':
      eased = evaluateLayerEasingCurve('easeInOut', tRel, span, false);
      break;
    case 'springSnappy': {
      const scaledT = tRel * (0.55 / Math.max(0.1, span));
      eased = clamp(springEval(scaledT, { stiffness: 320, damping: 22 }), 0, 1.15);
      break;
    }
    case 'springGentle':
    case 'springBouncy':
    case 'overshootSnap':
    case 'elasticBounce':
    case 'auto':
      eased = evaluateLayerEasingCurve(tracker.easing, tRel, span, false);
      break;
    default:
      eased = evaluateLayerEasingCurve('easeInOut', tRel, span, false);
      break;
  }

  return lerp(from, to, eased);
}

/* ==========================================================================
   3. Roving Keyframes (Constant-Velocity Arc-Length Re-Timing)
   ========================================================================== */

function sampleLinearKeyframes(
  keys: Array<{ timeSec: number; value: number }>,
  timeSec: number
): number {
  if (keys.length === 1 || timeSec <= keys[0].timeSec) return keys[0].value;
  const last = keys[keys.length - 1];
  if (timeSec >= last.timeSec) return last.value;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (timeSec >= a.timeSec && timeSec <= b.timeSec) {
      const span = Math.max(1e-6, b.timeSec - a.timeSec);
      return lerp(a.value, b.value, clamp((timeSec - a.timeSec) / span, 0, 1));
    }
  }
  return last.value;
}

export function evaluateRovingPosition(
  keyframes: MotionKeyframe[],
  timeSec: number
): { x?: number; y?: number } | null {
  const xKeys = keyframes
    .filter((k) => k.channel === 'x')
    .sort((a, b) => a.timeSec - b.timeSec || a.id.localeCompare(b.id));
  const yKeys = keyframes
    .filter((k) => k.channel === 'y')
    .sort((a, b) => a.timeSec - b.timeSec || a.id.localeCompare(b.id));

  const hasX = xKeys.length > 0;
  const hasY = yKeys.length > 0;
  if (!hasX && !hasY) return null;

  const uniqueTimesSet = new Set<number>();
  for (const k of xKeys) uniqueTimesSet.add(k.timeSec);
  for (const k of yKeys) uniqueTimesSet.add(k.timeSec);

  const times = Array.from(uniqueTimesSet).sort((a, b) => a - b);
  if (times.length < 3) return null;

  const tStart = times[0];
  const tEnd = times[times.length - 1];
  if (tEnd <= tStart) return null;

  const points = times.map((t) => ({
    x: hasX ? sampleLinearKeyframes(xKeys, t) : 0,
    y: hasY ? sampleLinearKeyframes(yKeys, t) : 0,
  }));

  const cumDist: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    const dx = hasX ? points[i].x - points[i - 1].x : 0;
    const dy = hasY ? points[i].y - points[i - 1].y : 0;
    cumDist.push(cumDist[i - 1] + Math.hypot(dx, dy));
  }

  const totalDist = cumDist[cumDist.length - 1];
  if (timeSec <= tStart || totalDist <= 1e-9) {
    return {
      ...(hasX ? { x: points[0].x } : {}),
      ...(hasY ? { y: points[0].y } : {}),
    };
  }
  if (timeSec >= tEnd) {
    const last = points[points.length - 1];
    return {
      ...(hasX ? { x: last.x } : {}),
      ...(hasY ? { y: last.y } : {}),
    };
  }

  const u = clamp((timeSec - tStart) / (tEnd - tStart), 0, 1);
  const targetDist = u * totalDist;

  let segIdx = 1;
  while (segIdx < cumDist.length - 1 && cumDist[segIdx] < targetDist) {
    segIdx++;
  }

  const segSpan = Math.max(1e-9, cumDist[segIdx] - cumDist[segIdx - 1]);
  const segU = clamp((targetDist - cumDist[segIdx - 1]) / segSpan, 0, 1);
  const pA = points[segIdx - 1];
  const pB = points[segIdx];

  return {
    ...(hasX ? { x: lerp(pA.x, pB.x, segU) } : {}),
    ...(hasY ? { y: lerp(pA.y, pB.y, segU) } : {}),
  };
}

/* ==========================================================================
   4. Deterministic Expression Built-ins (wiggle, loopOut, inertiaOvershoot, follow, tracker)
   ========================================================================== */

export interface MotionExpressionContext {
  timeSec: number;
  baseValue: number;
  channel: string;
  seed?: number;
  keyframes?: Array<{ timeSec: number; value: number }>;
  beat?: BeatNode;
  resolveSiblingChannel?: (
    layerId: string,
    channel: string,
    atSec: number
  ) => number | undefined;
}

function hashStringSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

function hash1D(n: number, seed: number): number {
  let h = (Math.imul(n | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 2147483647.5 - 1;
}

function evalWiggle(
  ctx: MotionExpressionContext,
  freqHz: number,
  amp: number,
  seedArg?: number
): number {
  if (!Number.isFinite(freqHz) || !Number.isFinite(amp) || freqHz <= 0 || amp === 0) {
    return ctx.baseValue;
  }
  const seed =
    typeof seedArg === 'number' && Number.isFinite(seedArg)
      ? Math.round(seedArg)
      : typeof ctx.seed === 'number' && Number.isFinite(ctx.seed)
      ? Math.round(ctx.seed)
      : hashStringSeed(ctx.channel);

  const x = ctx.timeSec * freqHz;
  const i = Math.floor(x);
  const f = x - i;

  const p0 = hash1D(i - 1, seed);
  const p1 = hash1D(i, seed);
  const p2 = hash1D(i + 1, seed);
  const p3 = hash1D(i + 2, seed);

  // Deterministic Catmull-Rom cubic interpolation
  const f2 = f * f;
  const f3 = f2 * f;
  const noise =
    0.5 *
    (2 * p1 +
      (-p0 + p2) * f +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * f3);

  return ctx.baseValue + clamp(noise, -1, 1) * amp;
}

function evalLoopOut(ctx: MotionExpressionContext, mode: string): number {
  const keys = (ctx.keyframes ?? [])
    .slice()
    .sort((a, b) => a.timeSec - b.timeSec);
  if (keys.length < 2) return ctx.baseValue;

  const t0 = keys[0].timeSec;
  const tN = keys[keys.length - 1].timeSec;
  const dur = tN - t0;
  if (dur <= 1e-6 || ctx.timeSec <= tN) return ctx.baseValue;

  const elapsed = ctx.timeSec - tN;
  const normalizedMode = mode.trim().toLowerCase();

  let sampleT: number;
  if (normalizedMode === 'pingpong') {
    const cycleIdx = Math.floor(elapsed / dur);
    const rem = elapsed - cycleIdx * dur;
    sampleT = cycleIdx % 2 === 0 ? tN - rem : t0 + rem;
  } else {
    const rem = elapsed % dur;
    sampleT = t0 + rem;
  }

  return sampleLinearKeyframes(keys, sampleT);
}

function evalInertiaOvershoot(
  ctx: MotionExpressionContext,
  amp = 0.08,
  freq = 2.5,
  decay = 5.0
): number {
  const keys = (ctx.keyframes ?? [])
    .slice()
    .sort((a, b) => a.timeSec - b.timeSec);
  if (keys.length < 2) return ctx.baseValue;

  const last = keys[keys.length - 1];
  const prev = keys[keys.length - 2];
  if (ctx.timeSec <= last.timeSec) return ctx.baseValue;

  const dt = Math.max(1e-4, last.timeSec - prev.timeSec);
  const velocity = (last.value - prev.value) / dt;
  const tAfter = ctx.timeSec - last.timeSec;
  const safeAmp = Number.isFinite(amp) ? amp : 0.08;
  const safeFreq = Number.isFinite(freq) ? freq : 2.5;
  const safeDecay = Number.isFinite(decay) ? Math.max(0.01, decay) : 5.0;

  const overshoot =
    (velocity * safeAmp * Math.sin(safeFreq * tAfter * 2 * Math.PI)) /
    Math.exp(safeDecay * tAfter);

  return last.value + overshoot;
}

function evalFollow(
  ctx: MotionExpressionContext,
  layerId: string,
  channelArg?: string,
  lagSecArg?: number
): number {
  if (!ctx.resolveSiblingChannel || !layerId) return ctx.baseValue;
  const targetChannel = channelArg && channelArg.length > 0 ? channelArg : ctx.channel;
  const lagSec =
    typeof lagSecArg === 'number' && Number.isFinite(lagSecArg) ? Math.max(0, lagSecArg) : 0;
  const atSec = Math.max(0, ctx.timeSec - lagSec);
  const resolved = ctx.resolveSiblingChannel(layerId, targetChannel, atSec);
  return typeof resolved === 'number' && Number.isFinite(resolved) ? resolved : ctx.baseValue;
}

export function evalNoise1D(ctx: MotionExpressionContext, x: number, seedArg?: number): number {
  const seed = typeof seedArg === 'number' && Number.isFinite(seedArg) ? Math.round(seedArg) : hashStringSeed(ctx.channel);
  const i = Math.floor(x); const f = x - i;
  const p0 = hash1D(i - 1, seed), p1 = hash1D(i, seed), p2 = hash1D(i + 1, seed), p3 = hash1D(i + 2, seed);
  const f2 = f * f, f3 = f2 * f;
  return clamp(0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (-p0 + 3 * p1 - 3 * p2 + p3) * f3), -1, 1);
}

function evalTracker(ctx: MotionExpressionContext, trackerId: string): number {
  if (!trackerId || !ctx.beat?.valueTrackers?.length) return ctx.baseValue;
  const found = ctx.beat.valueTrackers.find((t) => t.id === trackerId);
  if (!found) return ctx.baseValue;
  return evaluateValueTracker(found, ctx.timeSec);
}

/* ==========================================================================
   5. Zero-eval Tokenizer & Recursive-Descent Expression Parser
   ========================================================================== */

type Token =
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      let str = '';
      while (i < len && input[i] !== quote) {
        if (input[i] === '\\' && i + 1 < len) {
          i++;
          str += input[i];
        } else {
          str += input[i];
        }
        i++;
      }
      if (i >= len || input[i] !== quote) {
        throw new Error('Unterminated string literal');
      }
      i++;
      tokens.push({ type: 'string', value: str });
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let start = i;
      let hasDot = ch === '.';
      i++;
      while (i < len) {
        const c = input[i];
        if (c >= '0' && c <= '9') {
          i++;
        } else if (c === '.' && !hasDot) {
          hasDot = true;
          i++;
        } else {
          break;
        }
      }
      const num = Number(input.slice(start, i));
      if (!Number.isFinite(num)) throw new Error('Invalid number literal');
      tokens.push({ type: 'number', value: num });
      continue;
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const start = i;
      i++;
      while (i < len) {
        const c = input[i];
        if (
          (c >= 'a' && c <= 'z') ||
          (c >= 'A' && c <= 'Z') ||
          (c >= '0' && c <= '9') ||
          c === '_'
        ) {
          i++;
        } else {
          break;
        }
      }
      tokens.push({ type: 'ident', value: input.slice(start, i) });
      continue;
    }
    throw new Error(`Unexpected character: ${ch}`);
  }

  return tokens;
}

type ExprArg = number | string;

class ExpressionParser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly ctx: MotionExpressionContext
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const tok = this.tokens[this.pos];
    this.pos++;
    return tok;
  }

  public parse(): number {
    if (this.tokens.length === 0) return this.ctx.baseValue;
    const val = this.parseAddSub();
    if (this.pos < this.tokens.length) {
      throw new Error('Unexpected trailing tokens');
    }
    return val;
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();
    while (true) {
      const tok = this.peek();
      if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        this.consume();
        const right = this.parseMulDiv();
        left = tok.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(): number {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok && tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        this.consume();
        const right = this.parseUnary();
        if (tok.value === '*') {
          left = left * right;
        } else {
          if (Math.abs(right) < 1e-12) throw new Error('Division by zero');
          left = left / right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      this.consume();
      const v = this.parseUnary();
      return tok.value === '-' ? -v : v;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const tok = this.peek();
    if (!tok) throw new Error('Unexpected end of expression');

    if (tok.type === 'number') {
      this.consume();
      return tok.value;
    }

    if (tok.type === 'lparen') {
      this.consume();
      const val = this.parseAddSub();
      const close = this.consume();
      if (!close || close.type !== 'rparen') throw new Error('Missing closing parenthesis');
      return val;
    }

    if (tok.type === 'ident') {
      this.consume();
      const name = tok.value;
      const next = this.peek();
      if (next && next.type === 'lparen') {
        this.consume(); // consume '('
        const args: ExprArg[] = [];
        const afterOpen = this.peek();
        if (afterOpen && afterOpen.type !== 'rparen') {
          while (true) {
            const argTok = this.peek();
            if (argTok && argTok.type === 'string') {
              this.consume();
              args.push(argTok.value);
            } else {
              args.push(this.parseAddSub());
            }
            const sep = this.peek();
            if (sep && sep.type === 'comma') {
              this.consume();
            } else {
              break;
            }
          }
        }
        const close = this.consume();
        if (!close || close.type !== 'rparen') {
          throw new Error(`Missing closing parenthesis for ${name}()`);
        }
        return this.evalCall(name, args);
      }

      // Built-in scalar identifiers
      switch (name) {
        case 't':
        case 'time':
        case 'timeSec':
          return this.ctx.timeSec;
        case 'value':
        case 'baseValue':
          return this.ctx.baseValue;
        case 'PI':
          return Math.PI;
        default:
          throw new Error(`Unknown identifier: ${name}`);
      }
    }

    throw new Error('Unexpected token');
  }

  private evalCall(name: string, args: ExprArg[]): number {
    const numArg = (idx: number, fallback?: number): number | undefined => {
      const a = args[idx];
      if (typeof a === 'number' && Number.isFinite(a)) return a;
      return fallback;
    };
    const strArg = (idx: number, fallback = ''): string => {
      const a = args[idx];
      return typeof a === 'string' ? a : fallback;
    };

    switch (name) {
      case 'wiggle': {
        const freq = numArg(0);
        const amp = numArg(1);
        if (freq === undefined || amp === undefined) return this.ctx.baseValue;
        return evalWiggle(this.ctx, freq, amp, numArg(2));
      }
      case 'loopOut': {
        return evalLoopOut(this.ctx, strArg(0, 'cycle'));
      }
      case 'inertiaOvershoot': {
        return evalInertiaOvershoot(
          this.ctx,
          numArg(0, 0.08),
          numArg(1, 2.5),
          numArg(2, 5.0)
        );
      }
      case 'follow': {
        const layerId = strArg(0);
        if (!layerId) return this.ctx.baseValue;
        const ch = strArg(1, this.ctx.channel);
        const lag = numArg(2, 0);
        return evalFollow(this.ctx, layerId, ch, lag);
      }
      case 'tracker': {
        const trackerId = strArg(0);
        if (!trackerId) return this.ctx.baseValue;
        return evalTracker(this.ctx, trackerId);
      }
      case 'signal': {
        const id = strArg(0); if (!id) return this.ctx.baseValue;
        return evalTracker(this.ctx, id);
      }
      case 'lerp2':
        return lerp(numArg(0, 0)!, numArg(1, 0)!, clamp(numArg(2, 0)!, 0, 1));
      case 'mapRange': {
        const v = numArg(0, 0)!, a0 = numArg(1, 0)!, a1 = numArg(2, 1)!, b0 = numArg(3, 0)!, b1 = numArg(4, 1)!;
        if (Math.abs(a1 - a0) < 1e-9) return b0;
        return b0 + ((v - a0) / (a1 - a0)) * (b1 - b0);
      }
      case 'noise1d':
        return evalNoise1D(this.ctx, numArg(0, this.ctx.timeSec)!, numArg(1));
      case 'pulse': {
        const t = numArg(0, this.ctx.timeSec)!, c = numArg(1, 0)!, w = Math.max(1e-6, numArg(2, 0.25)!);
        const d = Math.max(0, 1 - Math.abs(t - c) / w);
        return d * d;
      }
      case 'sin':
        return Math.sin(numArg(0, 0)!);
      case 'cos':
        return Math.cos(numArg(0, 0)!);
      case 'abs':
        return Math.abs(numArg(0, 0)!);
      case 'min':
        return Math.min(numArg(0, 0)!, numArg(1, 0)!);
      case 'max':
        return Math.max(numArg(0, 0)!, numArg(1, 0)!);
      case 'clamp':
        return clamp(numArg(0, 0)!, numArg(1, 0)!, numArg(2, 1)!);
      default:
        throw new Error(`Unknown function: ${name}`);
    }
  }
}

export function evaluateMotionExpression(
  expr: string,
  ctx: MotionExpressionContext
): number {
  if (typeof expr !== 'string' || !expr.trim()) return ctx.baseValue;
  try {
    const tokens = tokenize(expr);
    const parser = new ExpressionParser(tokens, ctx);
    const result = parser.parse();
    return Number.isFinite(result) ? result : ctx.baseValue;
  } catch {
    return ctx.baseValue;
  }
}
