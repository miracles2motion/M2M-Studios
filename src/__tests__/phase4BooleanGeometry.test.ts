import { describe, expect, it } from 'vitest';
import { booleanVectorPaths } from '../vector/booleanGeometry';
import { listVectorNodes } from '../vector/pathEditing';

const left = 'M 5 5 L 65 5 L 65 65 L 5 65 Z';
const right = 'M 35 35 L 95 35 L 95 95 L 35 95 Z';

describe('Phase 4 expanded boolean geometry', () => {
  for (const operation of ['union', 'subtract', 'intersect', 'exclude'] as const) {
    it(operation, () => {
      const result = booleanVectorPaths(left, right, operation);
      expect(result).toMatch(/^M/);
      expect(listVectorNodes(result).length).toBeGreaterThan(2);
    });
  }
});
