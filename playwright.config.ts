import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  expect: { timeout: 10000 },
  workers: process.env.CI ? 1 : 2,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // The Stage and offscreen export both exercise WebGL in headless CI.
    launchOptions: {
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
      // Sandbox override: M2M_CHROMIUM_EXE points at a locally provisioned Chromium
      // (e.g. @sparticuz/chromium extracted to /tmp) when Playwright's CDN is unreachable.
      ...(process.env.M2M_CHROMIUM_EXE
        ? {
            executablePath: process.env.M2M_CHROMIUM_EXE,
            env: { ...process.env, LD_LIBRARY_PATH: process.env.M2M_CHROMIUM_LIBS || process.env.LD_LIBRARY_PATH || '' },
          }
        : {}),
    },
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 1000 } },
    },
    {
      name: 'mobile-chromium',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
      },
    },
  ],
  webServer: { command: 'npm run dev', url: 'http://127.0.0.1:5173', reuseExistingServer: true },
});
