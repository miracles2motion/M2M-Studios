import React from 'react';
import ReactDOM from 'react-dom/client';

// Load all 6 bundled Typography Archetype font families for 100% offline/MP4 parity
import '@fontsource-variable/figtree';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/instrument-serif';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';

import { App } from './App';
import './design/shell.css';

// Milestone C Slice C5a — offline-first PWA: register the service worker in
// production only. registerType is 'autoUpdate' (see src/pwa/pwaConfig.ts), so
// no "new version available" UI is needed: the SW refreshes on navigation and
// project state stays local-first (IndexedDB) regardless.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void import('virtual:pwa-register').then(({ registerSW }) => {
    registerSW({
      immediate: true,
      onNeedRefresh() {
        // autoUpdate + skipWaiting: the new worker activates itself; the
        // controllerchange handler below reloads into the fresh shell.
      },
      onOfflineReady() {},
    });
  });
  // Phase 0: reload once when a new SW takes control, and re-check hourly /
  // on focus so an installed PWA never sits on a stale build.
  void import('./pwa/updateCheck').then(({ reloadOnControllerChange, scheduleUpdateChecks }) => {
    reloadOnControllerChange();
    scheduleUpdateChecks(() => {
      window.setTimeout(() => window.location.reload(), 1500);
    });
  });
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
