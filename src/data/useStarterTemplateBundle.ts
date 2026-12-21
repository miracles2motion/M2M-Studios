import { useEffect, useState } from 'react';

type StarterBundle = typeof import('./starterProjects');

let cachedBundle: StarterBundle | null = null;
let inflight: Promise<StarterBundle> | null = null;

function loadBundle(): Promise<StarterBundle> {
  if (!inflight) {
    inflight = import('./starterProjects').then((m) => {
      cachedBundle = m;
      return m;
    });
  }
  return inflight;
}

/**
 * v0.14.0 (G1): the starter/lab film JSON registry is an async chunk, never
 * part of any entry payload. Components read `bundle` (null on first paint)
 * and fall back to empty lists until it lands — same-origin, milliseconds.
 */
export function useStarterTemplateBundle(): StarterBundle | null {
  const [bundle, setBundle] = useState<StarterBundle | null>(cachedBundle);
  useEffect(() => {
    if (cachedBundle) return;
    let alive = true;
    void loadBundle().then((m) => {
      if (alive) setBundle(m);
    });
    return () => {
      alive = false;
    };
  }, []);
  return bundle;
}
