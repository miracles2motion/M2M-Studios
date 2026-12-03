import { z } from 'zod';
import type { Lint } from './types';

/** Numeric param: non-finite or missing values fall back to the default; out-of-range values clamp. Never throws. */
export const num = (min: number, max: number, def: number) =>
  z.preprocess((v) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : def;
    return Math.min(max, Math.max(min, n));
  }, z.number()).default(def);

/** Enum param: unknown values fall back to the default. */
export const oneOf = <T extends readonly [string, ...string[]]>(vals: T, def: T[number]) =>
  z.preprocess((v) => (typeof v === 'string' && (vals as readonly string[]).includes(v) ? v : def), z.enum(vals));

/** Hex colour param: anything that is not #RRGGBB falls back to the default. */
export const hex = (def: string) =>
  z.preprocess((v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : def), z.string());

/**
 * Parse raw params with a generator schema and report every substitution as a lint note. Unknown keys are
 * reported as info; adjusted values as warn. The result is always a valid object, even for non-objects.
 */
export function parseWithLint<P>(schema: z.ZodType<P>, raw: unknown, path: string, lint: (l: Lint) => void): P {
  const input: Record<string, unknown> =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const parsed = schema.safeParse(input);
  const value = (parsed.success ? parsed.data : schema.parse({})) as Record<string, unknown>;
  for (const key of Object.keys(input)) {
    if (!(key in value)) {
      lint({ level: 'info', path: `${path}.${key}`, msg: `Unknown param "${key}" ignored.` });
    } else if (JSON.stringify(value[key]) !== JSON.stringify(input[key])) {
      lint({ level: 'warn', path: `${path}.${key}`, msg: `Value adjusted to ${JSON.stringify(value[key])}.` });
    }
  }
  return value as P;
}
