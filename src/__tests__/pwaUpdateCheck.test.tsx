import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppUpdatePanel } from '../shell/AppUpdatePanel';
import { pwaOptions } from '../pwa/pwaConfig';
import {
  activateWaitingWorker,
  checkForUpdate,
  compareSemver,
  parseVersionJson,
} from '../pwa/updateCheck';

describe('Phase 0 — PWA update check', () => {
  it('generated SW activates immediately instead of waiting forever', () => {
    expect(pwaOptions.workbox.skipWaiting).toBe(true);
    expect(pwaOptions.workbox.clientsClaim).toBe(true);
  });

  it('compareSemver handles v-prefix and unequal lengths', () => {
    expect(compareSemver('0.10.51', '0.10.50')).toBeGreaterThan(0);
    expect(compareSemver('v0.10.50', '0.10.50')).toBe(0);
    expect(compareSemver('0.9.99', '0.10.0')).toBeLessThan(0);
    expect(compareSemver('1.0.0', '0.99.99')).toBeGreaterThan(0);
  });

  it('parseVersionJson reads appVersion from the deployed manifest shape', () => {
    expect(parseVersionJson({ appVersion: '0.10.51', guideVersion: 'v0.10.51' })).toBe('0.10.51');
    expect(parseVersionJson({ guideVersion: 'v0.10.51' })).toBe('0.10.51');
    expect(parseVersionJson({})).toBeNull();
    expect(parseVersionJson(null)).toBeNull();
  });

  it('checkForUpdate reports update-available only when deployed is newer', async () => {
    const mk = (v: string) =>
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ appVersion: v }) })) as unknown as typeof fetch;
    await expect(
      checkForUpdate({ fetchImpl: mk('0.10.51'), currentVersion: '0.10.50' }),
    ).resolves.toEqual({ kind: 'update-available', latest: '0.10.51' });
    await expect(
      checkForUpdate({ fetchImpl: mk('0.10.50'), currentVersion: '0.10.50' }),
    ).resolves.toEqual({ kind: 'up-to-date', latest: '0.10.50' });
    await expect(
      checkForUpdate({ fetchImpl: mk('0.10.49'), currentVersion: '0.10.50' }),
    ).resolves.toEqual({ kind: 'up-to-date', latest: '0.10.49' });
  });

  it('checkForUpdate maps fetch failure to offline, bad status to error', async () => {
    const fail = vi.fn(async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    await expect(checkForUpdate({ fetchImpl: fail, currentVersion: '0.10.50' })).resolves.toEqual({
      kind: 'offline',
    });
    const bad = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })) as unknown as typeof fetch;
    const r = await checkForUpdate({ fetchImpl: bad, currentVersion: '0.10.50' });
    expect(r.kind).toBe('error');
  });

  it('activateWaitingWorker posts SKIP_WAITING to the waiting worker', () => {
    const postMessage = vi.fn();
    const reg = { waiting: { postMessage } } as unknown as ServiceWorkerRegistration;
    expect(activateWaitingWorker(reg)).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(activateWaitingWorker({} as ServiceWorkerRegistration)).toBe(false);
  });

  it('AppUpdatePanel renders current vs latest and checks on click', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true, status: 200, json: async () => ({ appVersion: '99.0.0' }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    render(<AppUpdatePanel />);
    expect(screen.getByTestId('app-update-panel')).toBeTruthy();
    expect(screen.getByTestId('current-version').textContent).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(screen.getByTestId('latest-version').textContent).toBe('—');
    fireEvent.click(screen.getByTestId('check-update-button'));
    expect(await screen.findByTestId('update-available-badge')).toBeTruthy();
    expect(screen.getByTestId('latest-version').textContent).toBe('99.0.0');
    expect(screen.getByTestId('apply-update-button')).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
