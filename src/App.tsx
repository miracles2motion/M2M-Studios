import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { applyThemeVariables } from './design/m2mTokens';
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
        {/* Root routes to Projects Hub during M1-M6; Award-Grade taste-skill Landing Page lands at "/" in M7 */}
        <Route path="/" element={<Navigate to="/projects" replace />} />
        <Route path="/projects" element={<ProjectsHub />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/studio/:id" element={<StudioEditor />} />
        <Route path="*" element={<Navigate to="/projects" replace />} />
      </Routes>
    </BrowserRouter>
  );
};
