import type { Generator } from './types';

/**
 * Generator registry. Phase A registers synchronously, because a build runs inside the render path and cannot
 * await an import. Lazy, code-split loading is deferred until a generator is large enough to need it.
 */
const generators = new Map<string, Generator<any>>();

export function registerGenerator<P>(gen: Generator<P>): void {
  generators.set(gen.id, gen);
}

export function getGenerator(id: string): Generator<any> | undefined {
  return generators.get(id);
}

export function listGenerators(): string[] {
  return [...generators.keys()].sort();
}
