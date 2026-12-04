import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { applyThemeVariables } from './design/m2mTokens';
import { CommandPaletteModal } from './shell/CommandPaletteModal';
import { LandingPage } from './shell/LandingPage';
import { LlmGuideModal } from './shell/LlmGuideModal';
import { useStudioStore } from './store/studioStore';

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
      <LlmGuideModal />
    </BrowserRouter>
  );
};
