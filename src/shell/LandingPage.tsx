import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Box,
  Command,
  Download,
  Film,
  FolderOpen,
  Layers,
  Moon,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Volume2,
  Wand2,
} from 'lucide-react';
import type { StarterTemplate } from '../data/starterProjects';
import { useStarterTemplateBundle } from '../data/useStarterTemplateBundle';
import { getReflowFrame } from '../ops/aspectTransform';
import { LiveStageShowcasePlayer } from '../stage/LiveStageShowcasePlayer';
import { MiniStageThumbnail } from '../stage/MiniStageThumbnail';
import { useStudioStore } from '../store/studioStore';
import { resolvePixelDimensions, type AspectRatio } from '../types/motionDoc';
import { M2M_ENGINE_VERSION, M2M_VERSION_TOOLTIP } from '../version';
import { triggerCommandPaletteOpen } from './CommandPaletteModal';
import { BrandLogo } from './LlmGuideModal';

const HERO_PROMPT_SUGGESTIONS: Array<{ label: string; aspect: AspectRatio; prompt: string }> = [
  {
    label: '9:16 Product Reveal',
    aspect: '9:16',
    prompt:
      'Create a 24s 9:16 product reveal for a titanium desk lamp with warm editorial typography, spring cards, and subtle glass sound cues.',
  },
  {
    label: '16:9 FinTech Launch',
    aspect: '16:9',
    prompt:
      'Build a 6-beat 16:9 FinTech launch film showing instant treasury clearing, live odometer metrics, and crisp Swiss typography.',
  },
  {
    label: '1:1 Tactile Story',
    aspect: '1:1',
    prompt:
      'Direct a 1:1 12fps tactile, hand-built motion explainer about how two-minute creative rituals compound across 90 days.',
  },
];

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();

  const theme = useStudioStore((s) => s.theme);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const createBlankProject = useStudioStore((s) => s.createBlankProject);
  const claimOrOpenTemplate = useStudioStore((s) => s.claimOrOpenTemplate);
  const setDesktopLeftTab = useStudioStore((s) => s.setDesktopLeftTab);
  const setMobileTab = useStudioStore((s) => s.setMobileTab);

  // Default hero stage showcases the flagship Stroke & Stone film (first gallery film)
  const [heroTemplateId, setHeroTemplateId] = useState<string>('flagship-stroke-and-stone');
  const [quickPrompt, setQuickPrompt] = useState<string>(HERO_PROMPT_SUGGESTIONS[0].prompt);
  const [quickAspect, setQuickAspect] = useState<AspectRatio>('9:16');

  // Interactive Bento micro-states (pure CSS/DOM — zero extra WebGL contexts!)
  const [bentoAspect, setBentoAspect] = useState<AspectRatio>('9:16');
  const [bentoRenderMode, setBentoRenderMode] = useState<
    'hybridCinema' | '3dTactileClay' | '2.5dSpatial' | '2dMinimal'
  >('hybridCinema');
  const [activeAudioBar, setActiveAudioBar] = useState<number>(2);

  // v0.14.0 (G1): template registry is an async chunk (never in entry JS).
  const templateBundle = useStarterTemplateBundle();
  const starterTemplates: readonly StarterTemplate[] = templateBundle?.STARTER_TEMPLATES ?? [];
  const galleryTemplates: readonly StarterTemplate[] = templateBundle?.GALLERY_TEMPLATES ?? [];

  const heroTemplate = useMemo(
    () => starterTemplates.find((t) => t.id === heroTemplateId) ?? starterTemplates[0],
    [heroTemplateId, starterTemplates]
  );

  const templateMetrics = useMemo(
    () =>
      galleryTemplates.map((tpl) => {
        const durationSec = tpl.doc.beats.reduce((sum, b) => sum + b.durationSec, 0);
        return {
          tpl,
          qaScore: 100,
          durationSec,
          beatCount: tpl.doc.beats.length,
        };
      }),
    [galleryTemplates]
  );

  const safeEnv = getReflowFrame(bentoAspect); // reflow frame (display inset only)
  const bentoDims = resolvePixelDimensions(bentoAspect, '1080p');

  const handleOpenTemplate = async (templateId: string) => {
    const rec = await claimOrOpenTemplate(templateId);
    navigate(`/studio/${rec.id}`);
  };

  const handleDirectPromptInStudio = async (e: React.FormEvent) => {
    e.preventDefault();
    const rec = await createBlankProject({ aspectRatio: quickAspect });
    setDesktopLeftTab('director');
    setMobileTab('director');
    const trimmed = quickPrompt.trim();
    if (trimmed) {
      navigate(`/studio/${rec.id}?prompt=${encodeURIComponent(trimmed)}`);
    } else {
      navigate(`/studio/${rec.id}`);
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="m2m-landing-page" data-testid="m2m-landing-page">
      {/* Sticky Liquid-Glass Top Navigation */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 40,
          height: '60px',
          padding: '0 clamp(16px, 4vw, 40px)',
          background: 'var(--m2m-glass-surface)',
          backdropFilter: 'blur(18px)',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <BrandLogo alt="M2" style={{ height: '24px' }} />
          <span
            style={{
              fontWeight: 800,
              fontSize: '15.5px',
              letterSpacing: '-0.02em',
              whiteSpace: 'nowrap',
            }}
          >
            M2M Studio
          </span>
          <span
            className="m2m-badge m2m-mono"
            title={M2M_VERSION_TOOLTIP}
            style={{ fontSize: '10px', flexShrink: 0 }}
          >
            M2 ENGINE {M2M_ENGINE_VERSION}
          </span>
        </div>

        <nav className="m2m-landing-nav-links" aria-label="Landing sections">
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            onClick={() => scrollToSection('capabilities')}
          >
            Capabilities
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            onClick={() => scrollToSection('showcase')}
          >
            Showcase ({galleryTemplates.length})
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            onClick={triggerCommandPaletteOpen}
            title="Open Command Bar (⌘K / Ctrl+K)"
          >
            <Command size={13} />
            <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-md)' }}>
              ⌘K
            </span>
          </button>
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          <button
            type="button"
            className="m2m-icon-btn"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={toggleTheme}
            title="Toggle Light / Dark Theme"
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            type="button"
            className="m2m-icon-btn"
            aria-label="Workspace Settings"
            onClick={() => navigate('/settings')}
            title="Workspace Settings, My Brand & BYOK"
          >
            <Settings size={16} />
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-brand"
            onClick={() => navigate('/projects')}
            style={{ height: '34px' }}
          >
            <FolderOpen size={14} />
            <span>Open Studio</span>
          </button>
        </div>
      </header>

      {/* Main Editorial Content Container */}
      <main
        style={{
          width: '100%',
          maxWidth: '1320px',
          margin: '0 auto',
          padding: 'clamp(28px, 5vw, 64px) clamp(16px, 4vw, 40px) 72px',
          display: 'flex',
          flexDirection: 'column',
          gap: 'clamp(56px, 7vw, 96px)',
          flex: 1,
        }}
      >
        {/* ================================================================
            SECTION 1: ASYMMETRIC LIVE-STAGE HERO SPLIT
            ================================================================ */}
        <section className="m2m-landing-hero-grid" aria-label="M2M Studio Live Hero">
          {/* Left Column: Editorial Pitch + Prompt-to-Studio Director Launcher */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <span
                className="m2m-badge m2m-mono"
                style={{
                  background: 'var(--m2m-brand-subtle)',
                  borderColor: 'var(--m2m-border-accent)',
                  color: 'var(--m2m-text-brand)',
                }}
              >
                <Sparkles size={11} /> LIVE CLIENT-SIDE MOTION ENGINE
              </span>
              <span className="m2m-badge m2m-mono">ZERO SERVER · BYOK PRIVACY</span>
            </div>

            <h1
              style={{
                margin: 0,
                fontSize: 'clamp(34px, 4.4vw, 56px)',
                lineHeight: 1.04,
                letterSpacing: '-0.035em',
                fontWeight: 800,
                color: 'var(--m2m-text-primary)',
              }}
            >
              Direct cinema-grade{' '}
              <span
                style={{
                  fontFamily: '"Instrument Serif", Georgia, serif',
                  fontStyle: 'italic',
                  fontWeight: 400,
                  color: 'var(--m2m-text-brand)',
                  paddingRight: '4px',
                }}
              >
                motion films
              </span>{' '}
              in real time.
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: 'clamp(15px, 1.35vw, 17.5px)',
                lineHeight: 1.6,
                color: 'var(--m2m-text-secondary)',
                maxWidth: '560px',
              }}
            >
              Combine deterministic spring physics, poseable 3D rigs, spatial background worlds and your uploaded GLB models, synced{' '}
              <span className="m2m-mono" style={{ fontSize: '0.92em', color: 'var(--m2m-text-primary)' }}>
                48kHz
              </span>{' '}
              foley, and a surgical OpenUI AI Co-Director—then export crisp{' '}
              <span className="m2m-mono" style={{ fontSize: '0.92em', color: 'var(--m2m-text-primary)' }}>
                H.264 .mp4
              </span>{' '}
              entirely inside your browser.
            </p>

            {/* Prompt-to-Studio Quick Director Box */}
            <form
              onSubmit={(e) => void handleDirectPromptInStudio(e)}
              className="m2m-card"
              style={{
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                background: 'var(--m2m-fg)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)' }}>
                  START WITH A FILM BRIEF OR PICK A PRESET
                </span>
                <div style={{ display: 'inline-flex', gap: '4px' }}>
                  {(['9:16', '16:9', '1:1', '4:5'] as AspectRatio[]).map((ar) => (
                    <button
                      key={ar}
                      type="button"
                      className="m2m-chip m2m-mono"
                      data-active={quickAspect === ar ? 'true' : 'false'}
                      onClick={() => setQuickAspect(ar)}
                      style={{ height: '24px', padding: '0 8px', fontSize: '11px' }}
                    >
                      {ar}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                aria-label="Motion film prompt"
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                rows={2}
                placeholder="Describe a video, drop a screenshot, or paste a product URL (https://...)..."
                style={{
                  width: '100%',
                  resize: 'vertical',
                  minHeight: '54px',
                  padding: '10px 12px',
                  borderRadius: 'var(--m2m-radius-input)',
                  border: '1px solid var(--m2m-border-subtle)',
                  background: 'var(--m2m-sunk)',
                  color: 'var(--m2m-text-primary)',
                  fontSize: '13.5px',
                  lineHeight: 1.45,
                  fontFamily: 'var(--m2m-font-ui)',
                }}
              />

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {HERO_PROMPT_SUGGESTIONS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className="m2m-chip"
                    onClick={() => {
                      setQuickPrompt(item.prompt);
                      setQuickAspect(item.aspect);
                    }}
                    style={{ fontSize: 'var(--m2m-font-md)' }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  paddingTop: '4px',
                }}
              >
                <button
                  type="submit"
                  className="m2m-btn m2m-btn-brand"
                  style={{ height: '38px', padding: '0 18px', fontSize: '13.5px' }}
                >
                  <Wand2 size={15} />
                  <span>Direct in Studio</span>
                  <ArrowRight size={14} />
                </button>

                <button
                  type="button"
                  className="m2m-btn"
                  onClick={() => navigate('/projects')}
                  style={{ height: '38px', padding: '0 14px', fontSize: '13px' }}
                >
                  <FolderOpen size={14} />
                  <span>Projects &amp; Templates</span>
                </button>
              </div>
            </form>
          </div>

          {/* Right Column: Live Running M2M Stage Engine + 6-Film Switcher.
              G1: the template registry chunk lands async, so the hero mounts
              with it instead of shipping starter film JSON in the entry graph. */}
          {heroTemplate && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
            <LiveStageShowcasePlayer
              doc={heroTemplate.doc}
              enableWebGl3D
              maxStageHeightPx={410}
              onOpenInStudio={() => void handleOpenTemplate(heroTemplate.id)}
            />

            {/* Live Template Switcher Pills */}
            <div
              role="group"
              aria-label="Switch live hero film"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6px',
              }}
            >
              {galleryTemplates.map((tpl) => {
                const active = tpl.id === heroTemplate.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    className="m2m-chip"
                    data-active={active ? 'true' : 'false'}
                    onClick={() => setHeroTemplateId(tpl.id)}
                    style={{ height: '28px', fontSize: 'var(--m2m-font-md)' }}
                  >
                    <span>{tpl.label}</span>
                    <span className="m2m-mono" style={{ opacity: 0.72, fontSize: '10px' }}>
                      {tpl.doc.format.aspectRatio}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          )}
        </section>

        {/* ================================================================
            SECTION 2: INTERACTIVE BENTO ARCHITECTURE GRID (ZERO EXTRA WEBGL)
            ================================================================ */}
        <section id="capabilities" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: '16px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <span className="m2m-label">ENGINE ARCHITECTURE</span>
              <h2
                style={{
                  margin: 0,
                  fontSize: 'clamp(24px, 2.8vw, 34px)',
                  letterSpacing: '-0.025em',
                  fontWeight: 800,
                }}
              >
                Built like a non-linear cinema desk, not a black-box generator.
              </h2>
            </div>
            <span className="m2m-badge m2m-mono">
              <ShieldCheck size={12} /> 100% Deterministic Frame Evaluation
            </span>
          </div>

          <div className="m2m-landing-bento-grid">
            {/* Bento 1 (Wide): OpenUI Co-Director & Surgical Scene Graph */}
            <article
              className="m2m-card m2m-landing-bento-wide"
              style={{ padding: '22px', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span className="m2m-badge">
                  <Wand2 size={12} /> OpenUI Co-Director + 50-Step Undo
                </span>
                <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-tertiary)' }}>
                  mergeStatements()
                </span>
              </div>

              <h3 style={{ margin: 0, fontSize: '19px', fontWeight: 700 }}>
                Surgical single-beat patches without clobbering your timeline.
              </h3>
              <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55, color: 'var(--m2m-text-secondary)' }}>
                Ask the Co-Director to tighten Beat 3’s spring curve, replace an uploaded GLB model, or reflow to
                widescreen. Untouched beats, locked layers, and full flight-recorder history stay intact.
              </p>

              <div
                className="m2m-mono"
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-sunk)',
                  border: '1px solid var(--m2m-border-subtle)',
                  fontSize: 'var(--m2m-font-md)',
                  lineHeight: 1.65,
                  color: 'var(--m2m-text-secondary)',
                }}
              >
                <div style={{ color: 'var(--m2m-text-tertiary)' }}>
                  // Patch Beat 3 while preserving Beats 1–2 &amp; 4–6
                </div>
                <div style={{ color: 'var(--m2m-success-text)' }}>
                  + b3 = Beat(&quot;mechanism&quot;, 4.4, [headline, odometerCard], camDrift)
                </div>
                <div style={{ color: 'var(--m2m-info-text)' }}>
                  ✓ Auto-Healer: WCAG AA 8.4:1 · Read-Time Floor Passed · QA 100/100
                </div>
              </div>
            </article>

            {/* Bento 2 (Narrow): Supported 3D assets, rigs & render spectrum */}
            <article
              className="m2m-card m2m-landing-bento-narrow"
              style={{ padding: '22px', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="m2m-badge">
                  <Box size={12} /> Procedural 3D, editable rigs & your GLBs
                </span>
                <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-brand)' }}>
                  Primitives + Voxel Swarms + GLB
                </span>
              </div>

              <h3 style={{ margin: 0, fontSize: '19px', fontWeight: 700 }}>
                Editable 3D primitives, voxel swarms, poseable rigs, live worlds &amp; kinetic UI cards.
              </h3>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {(
                  [
                    ['hybridCinema', 'Hybrid Cinema'],
                    ['3dTactileClay', '12fps Clay'],
                    ['2.5dSpatial', '2.5D Spatial'],
                    ['2dMinimal', '2D Swiss'],
                  ] as const
                ).map(([modeId, label]) => (
                  <button
                    key={modeId}
                    type="button"
                    className="m2m-chip"
                    data-active={bentoRenderMode === modeId ? 'true' : 'false'}
                    onClick={() => setBentoRenderMode(modeId)}
                    style={{ fontSize: 'var(--m2m-font-md)' }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div
                style={{
                  marginTop: 'auto',
                  padding: '12px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-sunk)',
                  border: '1px solid var(--m2m-border-subtle)',
                  fontSize: 'var(--m2m-font-base)',
                  color: 'var(--m2m-text-secondary)',
                }}
              >
                {bentoRenderMode === 'hybridCinema' &&
                  'Two-pass depth-separated Three.js stage + crisp DOM typography & specular macro key light.'}
                {bentoRenderMode === '3dTactileClay' &&
                  'Volume-preserving Disney squash (sx·sy·sz = 1) quantized to authentic 12fps stop-motion.'}
                {bentoRenderMode === '2.5dSpatial' &&
                  '1100px perspective parallax planes, damped springs (ζ = 0.64), and procedural GLSL shaders.'}
                {bentoRenderMode === '2dMinimal' &&
                  'Ultra-crisp Swiss architectural grids, hairline baselines, and zero-distraction clarity.'}
              </div>
            </article>

            {/* Bento 3 (Narrow): Active 48kHz Audio & Per-Layer Foley */}
            <article
              className="m2m-card m2m-landing-bento-narrow"
              style={{ padding: '22px', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="m2m-badge">
                  <Volume2 size={12} /> 48kHz Master Audio Engine
                </span>
                <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-tertiary)' }}>
                  SND.dev + CC0
                </span>
              </div>

              <h3 style={{ margin: 0, fontSize: '19px', fontWeight: 700 }}>
                Frame-accurate foley, ducked score &amp; voiceover narration.
              </h3>
              <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55, color: 'var(--m2m-text-secondary)' }}>
                Every widget entrance, odometer tick, and beat transition compiles into a stereo{' '}
                <span className="m2m-mono">48,000 Hz</span> AAC master bus—identical in live preview and export.
              </p>

              <div
                style={{
                  marginTop: 'auto',
                  padding: '12px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-sunk)',
                  border: '1px solid var(--m2m-border-subtle)',
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'space-between',
                  gap: '6px',
                  height: '66px',
                }}
              >
                {[38, 68, 92, 54, 84, 46, 76, 62, 88, 44].map((pct, idx) => {
                  const active = idx === activeAudioBar;
                  return (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Audition audio bar ${idx + 1}`}
                      onMouseEnter={() => setActiveAudioBar(idx)}
                      onClick={() => setActiveAudioBar(idx)}
                      style={{
                        flex: 1,
                        height: `${pct}%`,
                        border: 'none',
                        borderRadius: '999px',
                        cursor: 'pointer',
                        background: active ? 'var(--m2m-brand)' : 'var(--m2m-border-interactive)',
                        transition: 'height 160ms ease, background 160ms ease',
                      }}
                    />
                  );
                })}
              </div>
            </article>

            {/* Bento 4 (Wide): Safe-Zone Reflow & Zero-Server 4K H.264 Export */}
            <article
              className="m2m-card m2m-landing-bento-wide"
              style={{ padding: '22px', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <span className="m2m-badge">
                  <Download size={12} /> Safe-Zone Reflow + WebCodecs H.264
                </span>
                <div style={{ display: 'inline-flex', gap: '4px' }}>
                  {(['9:16', '16:9', '1:1', '4:5'] as AspectRatio[]).map((ar) => (
                    <button
                      key={ar}
                      type="button"
                      className="m2m-chip m2m-mono"
                      data-active={bentoAspect === ar ? 'true' : 'false'}
                      onClick={() => setBentoAspect(ar)}
                      style={{ height: '24px', padding: '0 8px', fontSize: '11px' }}
                    >
                      {ar}
                    </button>
                  ))}
                </div>
              </div>

              <h3 style={{ margin: 0, fontSize: '19px', fontWeight: 700 }}>
                Switch between Reels, YouTube &amp; LinkedIn with zero clipped typography.
              </h3>
              <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55, color: 'var(--m2m-text-secondary)' }}>
                Smart cross-orientation reflow repositions vertical stacks into widescreen split columns,
                locks platform safe zones, and muxes even-pixel{' '}
                <span className="m2m-mono">
                  {bentoDims.width}×{bentoDims.height}
                </span>{' '}
                MP4 + <span className="m2m-mono">.srt</span> captions locally.
              </p>

              <div
                className="m2m-mono"
                style={{
                  marginTop: 'auto',
                  padding: '11px 14px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-sunk)',
                  border: '1px solid var(--m2m-border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                  fontSize: 'var(--m2m-font-md)',
                }}
              >
                <span style={{ color: 'var(--m2m-text-primary)' }}>
                  {safeEnv.label} ({bentoDims.width}×{bentoDims.height})
                </span>
                <span style={{ color: 'var(--m2m-success-text)' }}>
                  Safe X {safeEnv.left}%–{safeEnv.right}% · Y {safeEnv.top}%–{safeEnv.bottom}% · H.264 Ready
                </span>
              </div>
            </article>
          </div>
        </section>

        {/* ================================================================
            SECTION 3: ALL 6 SHIPPED SHOWCASE FILMS
            ================================================================ */}
        <section id="showcase" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: '16px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <span className="m2m-label">CURATED STARTER FILMS</span>
              <h2
                style={{
                  margin: 0,
                  fontSize: 'clamp(24px, 2.8vw, 34px)',
                  letterSpacing: '-0.025em',
                  fontWeight: 800,
                }}
              >
                Six complete story arcs—hover to scrub, click to direct.
              </h2>
            </div>

            <button
              type="button"
              className="m2m-btn"
              onClick={() => navigate('/projects')}
            >
              <Layers size={14} />
              <span>View All in Projects Hub</span>
            </button>
          </div>

          <div className="m2m-landing-showcase-grid">
            {templateMetrics.map(({ tpl, qaScore, durationSec, beatCount }) => (
              <article
                key={tpl.id}
                className="m2m-card"
                style={{
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <MiniStageThumbnail doc={tpl.doc} heightPx={236} />

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span className="m2m-badge m2m-mono" style={{ fontSize: 'var(--m2m-font-sm)' }}>
                    <Film size={11} /> {tpl.doc.format.aspectRatio} · {beatCount} Beats ·{' '}
                    {Math.round(durationSec)}s
                  </span>
                  <span
                    className="m2m-badge m2m-mono"
                    style={{
                      fontSize: 'var(--m2m-font-sm)',
                      color: 'var(--m2m-success-text)',
                      borderColor: 'var(--m2m-success-border)',
                      background: 'var(--m2m-success-bg)',
                    }}
                  >
                    QA {qaScore}
                  </span>
                </div>

                <div>
                  <h3 style={{ margin: '0 0 4px', fontSize: '16px', fontWeight: 700 }}>{tpl.label}</h3>
                  <p
                    style={{
                      margin: 0,
                      fontSize: 'var(--m2m-font-base)',
                      lineHeight: 1.45,
                      color: 'var(--m2m-text-secondary)',
                    }}
                  >
                    {tpl.tagline}
                  </p>
                </div>

                <div style={{ marginTop: 'auto', display: 'flex', gap: '8px', paddingTop: '4px' }}>
                  <button
                    type="button"
                    className="m2m-btn m2m-btn-primary"
                    onClick={() => void handleOpenTemplate(tpl.id)}
                    style={{ flex: 1 }}
                  >
                    <span>Open in Studio</span>
                    <ArrowRight size={13} />
                  </button>
                  <button
                    type="button"
                    className="m2m-btn"
                    onClick={() => {
                      setHeroTemplateId(tpl.id);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    title="Load into top Live Hero Stage"
                  >
                    Stage
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>

      {/* Footer Colophon */}
      <footer
        style={{
          borderTop: '1px solid var(--m2m-border-subtle)',
          background: 'var(--m2m-fg)',
          padding: '22px clamp(16px, 4vw, 40px)',
        }}
      >
        <div
          style={{
            maxWidth: '1320px',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            fontSize: 'var(--m2m-font-base)',
            color: 'var(--m2m-text-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <BrandLogo alt="M2" style={{ height: '18px' }} />
            <span>
              M2M Studio · Local-First IndexedDB · Direct Browser BYOK · Press{' '}
              <span className="m2m-mono">⌘K</span> anywhere
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              onClick={() => navigate('/projects')}
              style={{ height: '28px', fontSize: '12px' }}
            >
              Projects Hub
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              onClick={() => navigate('/settings')}
              style={{ height: '28px', fontSize: '12px' }}
            >
              Settings &amp; BYOK
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
