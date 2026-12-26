import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { applyThemeVariables } from './design/m2mTokens';
import { CommandPaletteModal } from './shell/CommandPaletteModal';
import { useStudioStore } from './store/studioStore';

const LlmGuideModal = lazy(() => import('./shell/LlmGuideModal').then((m) => ({ default: m.LlmGuideModal })));
const EditAssetHost = lazy(() => import('./packs/EditAssetHost').then((m) => ({ default: m.EditAssetHost })));
const PackImportHost = lazy(() => import('./packs/PackImportHost').then((m) => ({ default: m.PackImportHost })));
const LandingPage = lazy(() => import('./shell/LandingPage').then((m) => ({ default: m.LandingPage })));
const ProjectsHub = lazy(() => import('./shell/ProjectsHub').then((m) => ({ default: m.ProjectsHub })));
const SettingsScreen = lazy(() => import('./shell/SettingsScreen').then((m) => ({ default: m.SettingsScreen })));
const StudioEditor = lazy(() => import('./shell/StudioEditor').then((m) => ({ default: m.StudioEditor })));
const WatchPlayerPage = lazy(() => import('./shell/WatchPlayerPage').then((m) => ({ default: m.WatchPlayerPage })));

export const App: React.FC = () => {
  const theme = useStudioStore((s) => s.theme);

  useEffect(() => {
    applyThemeVariables(theme);
  }, [theme]);

  return (
    <BrowserRouter>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/projects" element={<ProjectsHub />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/studio/:id" element={<StudioEditor />} />
          <Route path="/watch/:id" element={<WatchPlayerPage />} />
          <Route path="*" element={<Navigate to="/projects" replace />} />
        </Routes>
      </Suspense>
      <CommandPaletteModal />
      {/* Pack v1 Phase 2 (v0.14.24): Edit Asset Canvas host behind a lazy boundary (entry-graph gate G1). */}
      <Suspense fallback={null}>
        <EditAssetHost />
      </Suspense>
      {/* Pack v1 (v0.14.29): persistent pack-import host — shell-level file input + review
          modal on every route (incl. /studio/:projectId), behind the same lazy boundary. */}
      <Suspense fallback={null}>
        <PackImportHost />
      </Suspense>
      {/* v0.14.0 (G1): the guide modal pulls the taste-skill registry — async chunk. */}
      <Suspense fallback={null}>
        <LlmGuideModal />
      </Suspense>
    </BrowserRouter>
  );
};
