import type { Budget, Tier } from './types';

/** Per-tier limits from the world-engine plan (section 3.4). Export may force `high`. */
export const LIMITS: Record<Tier, Budget> = {
  low: { tris: 60_000, instances: 5_000, drawCalls: 40 },
  mid: { tris: 150_000, instances: 20_000, drawCalls: 80 },
  high: { tris: 400_000, instances: 60_000, drawCalls: 150 },
};

export function sumBudgets(items: Budget[]): Budget {
  return items.reduce(
    (acc, b) => ({ tris: acc.tris + b.tris, instances: acc.instances + b.instances, drawCalls: acc.drawCalls + b.drawCalls }),
    { tris: 0, instances: 0, drawCalls: 0 }
  );
}

export function withinLimits(b: Budget, tier: Tier): boolean {
  const l = LIMITS[tier];
  return b.tris <= l.tris && b.instances <= l.instances && b.drawCalls <= l.drawCalls;
}
