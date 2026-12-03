import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { applyThemeVariables } from './design/m2mTokens';
import { CommandPaletteModal } from './shell/CommandPaletteModal';
import { LandingPage } from './shell/LandingPage';
import { LlmGuideModal } from './shell/LlmGuideModal';
import { ProjectsHub } from './shell/ProjectsHub';
import { SettingsScreen } from './shell/SettingsScreen';
import { StudioEditor } from './shell/StudioEditor';
import { useStudioStore } from './store/studioStore';

export const App: React.FC = () => {
  const theme = useStudioStore((s) => s.theme);

  useEffect(() => {
    applyThemeVariables(theme);
  }, [theme]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/projects" element={<ProjectsHub />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/studio/:id" element={<StudioEditor />} />
        <Route path="*" element={<Navigate to="/projects" replace />} />
      </Routes>
      <CommandPaletteModal />
      <LlmGuideModal />
    </BrowserRouter>
  );
};
