/**
 * Formats a standard `major.minor.patch` string into the M2 Engine display tag `vX.XX.XX`
 * (e.g. `"0.5.16"` -> `"v0.05.16"`, `"1.0.0"` -> `"v1.00.00"`).
 */
export function formatEngineVersionTag(semver: string): string {
  const parts = String(semver || '0.5.0')
    .trim()
    .replace(/^v/i, '')
    .split('.');
  const major = Number.parseInt(parts[0] ?? '0', 10) || 0;
  const minor = Number.parseInt(parts[1] ?? '5', 10) || 0;
  const patch = Number.parseInt(parts[2] ?? '0', 10) || 0;
  return `v${major}.${String(minor).padStart(2, '0')}.${String(patch).padStart(2, '0')}`;
}

declare const __M2M_RAW_VERSION__: string | undefined;
declare const __M2M_GIT_SHA__: string | undefined;
declare const __M2M_BUILD_ISO__: string | undefined;

export const M2M_RAW_VERSION: string =
  typeof __M2M_RAW_VERSION__ === 'string' && __M2M_RAW_VERSION__ ? __M2M_RAW_VERSION__ : '0.5.16';

export const M2M_ENGINE_VERSION: string = formatEngineVersionTag(M2M_RAW_VERSION);

export const M2M_GIT_SHA: string =
  typeof __M2M_GIT_SHA__ === 'string' && __M2M_GIT_SHA__ ? __M2M_GIT_SHA__ : 'dev';

export const M2M_BUILD_ISO: string =
  typeof __M2M_BUILD_ISO__ === 'string' && __M2M_BUILD_ISO__
    ? __M2M_BUILD_ISO__
    : new Date().toISOString();

export const M2M_VERSION_TOOLTIP = `M2 Engine ${M2M_ENGINE_VERSION} · Commit ${M2M_GIT_SHA} · Built ${M2M_BUILD_ISO.slice(
  0,
  16
).replace('T', ' ')} UTC`;
