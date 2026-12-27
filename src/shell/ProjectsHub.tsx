import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Copy,
  Download,
  FolderOpen,
  Moon,
  Plus,
  RotateCcw,
  Settings,
  Share2,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useStarterTemplateBundle } from '../data/useStarterTemplateBundle';
import { importProjectJson, serializeProjectJson, triggerJsonDownload } from '../export/projectJson';
import { createShareLink } from '../persist/shareService';
import type { PackManifest } from '../types/packSchema';
import { readAssetBlobsForRefs } from '../persist/db';
import { replaceAssetRefs } from '../persist/assetRefs';
import { MiniStageThumbnail } from '../stage/MiniStageThumbnail';
import { useStudioStore } from '../store/studioStore';
import {
  PROJECT_TRASH_RETENTION_DAYS,
  resolvePixelDimensions,
  type ProjectRecord,
} from '../types/motionDoc';
import { M2M_ENGINE_VERSION, M2M_VERSION_TOOLTIP } from '../version';
import { MarketplaceHubPane } from '../marketplace/MarketplaceHubPane';
import { NewFilmFromSkillModal, type NewFilmFromSkillOptions } from '../marketplace/NewFilmFromSkillModal';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { BrandLogo } from './LlmGuideModal';
import { ShareModal } from './ShareModal';
import { AppToastHost, showAppToast } from './appToast';
import { CopyDiagnosticsButton } from './CopyDiagnosticsButton';
import { TrashBinSection } from './SettingsScreen';

export type HubTabId = 'projects' | 'templates' | 'marketplace';
const HUB_TAB_ORDER: HubTabId[] = ['projects', 'templates', 'marketplace'];

export const ProjectsHub: React.FC = () => {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pagerViewportRef = useRef<HTMLDivElement | null>(null);

  const [activeTab, setActiveTab] = useState<HubTabId>('projects');
  const [templateSection, setTemplateSection] = useState<'curated' | 'labs'>('curated');
  // v0.14.0 (G1): taste-skill registry is an async chunk — never entry/hub JS.
  // v0.14.30 (§3.1): the Marketplace badge counts INSTALLED packs + library
  // skills (it previously counted only published marketplace skills and
  // sat at 0 with packs installed). Refreshes on pack-library changes and
  // whenever the active tab switches.
  const [marketplaceInstalledCount, setMarketplaceInstalledCount] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const refreshInstalledCount = async () => {
      const [skillsMod, packsMod] = await Promise.all([
        import('../marketplace/tasteSkillsRegistry'),
        import('../packs/packStore'),
      ]);
      if (alive) setMarketplaceInstalledCount(skillsMod.listLibrarySkills().length + packsMod.listInstalledPacks().length);
    };
    void refreshInstalledCount();
    const onPacksChanged = () => void refreshInstalledCount();
    window.addEventListener('m2m:packs-changed', onPacksChanged);
    return () => {
      alive = false;
      window.removeEventListener('m2m:packs-changed', onPacksChanged);
    };
  }, [activeTab]);
  // v0.14.0 (G1): template registry is an async chunk, never entry JS.
  const templateBundle = useStarterTemplateBundle();
  const curatedGalleryTemplates = templateBundle?.CURATED_GALLERY_TEMPLATES ?? [];
  const labsAndFixtureTemplates = templateBundle?.LABS_AND_FIXTURE_TEMPLATES ?? [];
  const visibleTemplates = templateSection === 'curated' ? curatedGalleryTemplates : labsAndFixtureTemplates;
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const [shareModalState, setShareModalState] = useState<{ title: string; url: string; modeLabel: string } | null>(null);

  const [isFabOpen, setIsFabOpen] = useState(false);
  const [showInlineTrash, setShowInlineTrash] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Double-confirmation state before moving a project to Trash
  const [pendingSkillForNewFilm, setPendingSkillForNewFilm] = useState<TasteSkillSpec | null>(null);
  const [pendingDeleteState, setPendingDeleteState] = useState<{
    project: ProjectRecord;
    step: 1 | 2;
  } | null>(null);

  const touchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: 'undecided' | 'horizontal' | 'vertical';
    active: boolean;
  }>({
    startX: 0,
    startY: 0,
    startTime: 0,
    axis: 'undecided',
    active: false,
  });

  const theme = useStudioStore((s) => s.theme);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const projects = useStudioStore((s) => s.projects);
  const trashedProjects = useStudioStore((s) => s.trashedProjects);
  const hydrateProjects = useStudioStore((s) => s.hydrateProjects);
  const purgeExpiredTrash = useStudioStore((s) => s.purgeExpiredTrash);
  const claimOrOpenTemplate = useStudioStore((s) => s.claimOrOpenTemplate);
  const createBlankProject = useStudioStore((s) => s.createBlankProject);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const duplicateProjectById = useStudioStore((s) => s.duplicateProjectById);
  const trashProjectById = useStudioStore((s) => s.trashProjectById);
  const importProjectRecord = useStudioStore((s) => s.importProjectRecord);
  const createNewProject = useStudioStore((s) => s.createNewProject);
  const globalBrand = useStudioStore((s) => s.globalBrand);
  const byok = useStudioStore((s) => s.byok);
  const uiInteractionLog = useStudioStore((s) => s.uiInteractionLog);
  const renderDiagnostics = useStudioStore((s) => s.renderDiagnostics);

  useEffect(() => {
    void hydrateProjects();
    // Periodically sweep >3-day expired trash while the hub stays open
    const timer = window.setInterval(() => {
      void purgeExpiredTrash();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [hydrateProjects, purgeExpiredTrash]);

  // Close FAB or Delete Confirmation on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingDeleteState) setPendingDeleteState(null);
        else if (isFabOpen) setIsFabOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFabOpen, pendingDeleteState]);

  const claimedTemplateIds = useMemo(
    () =>
      new Set(
        projects.flatMap(
          (p) => [p.sourceTemplateId, p.doc.templateId].filter(Boolean) as string[]
        )
      ),
    [projects]
  );

  const handleNewBlankFilm = async () => {
    setIsFabOpen(false);
    // No creation modal: create immediately with defaults and open in Plan,
    // where title/brand/orientation are finalized before handover.
    const created = await createBlankProject();
    navigate(`/studio/${created.id}`);
  };

  const handleTriggerImport = () => {
    setIsFabOpen(false);
    fileInputRef.current?.click();
  };

  const handleUseTemplate = async (templateId: string) => {
    const existing = projects.find(
      (p) => p.sourceTemplateId === templateId || p.doc.templateId === templateId
    );
    if (existing) {
      const opened = await claimOrOpenTemplate(templateId);
      navigate(`/studio/${opened.id}`);
      return;
    }
    // Fresh template film: create immediately (template setup applied) and
    // open in Plan — no format/brand modal gate.
    const created = await createNewProject(templateId);
    navigate(`/studio/${created.id}`);
  };

  const handleStartFreshFromTemplate = async (templateId: string) => {
    const created = await createNewProject(templateId);
    navigate(`/studio/${created.id}`);
  };

  const handleUseTasteSkill = (skill: TasteSkillSpec) => {
    setPendingSkillForNewFilm(skill);
  };

  const handleConfirmTasteSkillFilm = async (opts: NewFilmFromSkillOptions) => {
    const skill = pendingSkillForNewFilm;
    if (!skill) return;
    setPendingSkillForNewFilm(null);
    const created = await createBlankProject({
      title: opts.title,
      aspectRatio: opts.aspectRatio,
    });
    const { applyTasteSkillToDoc } = await import('../marketplace/tasteSkillsRegistry');
    mutateDoc('apply_taste_skill', `Applied Taste Skill "${skill.name}"`, (doc) =>
      applyTasteSkillToDoc(doc, skill, {
        colorSource: opts.colorSource,
        customBrandKit: opts.customBrandKit,
        aspectRatio: opts.aspectRatio,
      })
    );
    navigate(`/studio/${created.id}`);
  };

  // v0.14.30 (§3.2): "Use in New Film" for an installed pack — blank film +
  // packDependencies pinned + Skill v3 lookDev3d on the background +
  // starter assetRef layer on Beat 1 (pure transform in packStarter).
  const handleUsePackInNewFilm = async (pack: PackManifest) => {
    const created = await createBlankProject({ title: pack.name });
    const { applyPackStarterToDoc } = await import('../packs/packStarter');
    mutateDoc('use_pack_new_film', `Started new film from pack "${pack.name}"`, (doc) =>
      applyPackStarterToDoc(doc, pack),
    );
    navigate(`/studio/${created.id}`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setImportError(null);
      const text = await file.text();
      const rec = importProjectJson(text);
      const saved = await importProjectRecord(rec);
      navigate(`/studio/${saved.id}`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not parse project.json');
    }
  };

  const handleQuickExportJson = async (proj: ProjectRecord) => {
    // Gate G2: hub rows are lightweight manifests — hydrate THIS record so the
    // downloaded .m2m is 100% canonical JSON (zero asset:// refs).
    const dataByHash = await readAssetBlobsForRefs(proj);
    const content = serializeProjectJson({
      project: replaceAssetRefs(proj, dataByHash),
      includeDiagnostics: true,
      uiInteractionLog,
      renderDiagnostics,
      appMilestone: 'M2-FreeformStage-Components-32Grounds-13Transitions',
    });
    const slug = proj.doc.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    triggerJsonDownload(`${slug || 'm2m-film'}.project.json`, content);
  };

  const handleShareDoc = async (_key: string, doc: ProjectRecord['doc'], templateId?: string, projectId?: string) => {
    try {
      // Gate G2: hub rows are manifests — hydrate before minting a share link
      // so the shared doc is 100% canonical JSON (zero asset:// refs).
      const shareDoc = replaceAssetRefs(doc, await readAssetBlobsForRefs(doc));
      const res = await createShareLink(shareDoc, { templateId, projectId });
      const modeLabel =
        res.mode === 'template' ? 'Template Link'
        : res.cached ? 'Short Link (Cached)' : 'Cloudflare Short Link';
      setShareModalState({ title: shareDoc.title, url: res.url, modeLabel });
    } catch (err) {
      // Phase C: never mint fallback links - tell the user and stop.
      showAppToast(err instanceof Error ? err.message : "Can't generate a share link right now. Try again later.", 'error');
    }
  };

  const handleConfirmMoveToTrash = async () => {
    if (!pendingDeleteState) return;
    const targetId = pendingDeleteState.project.id;
    setPendingDeleteState(null);
    await trashProjectById(targetId);
  };

  // Horizontal touch swipe handlers between `Your Projects (x)` and `Templates`
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: Date.now(),
      axis: 'undecided',
      active: true,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const state = touchRef.current;
    if (!state.active || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - state.startX;
    const dy = t.clientY - state.startY;

    if (state.axis === 'undecided') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.15) {
        state.axis = 'horizontal';
        setIsSwiping(true);
      } else {
        state.axis = 'vertical';
        return;
      }
    }

    if (state.axis !== 'horizontal') return;

    // Apply soft rubber-band resistance when swiping past the outer tab edges
    const atLeftEdgeSwipingRight = activeTab === 'projects' && dx > 0;
    const atRightEdgeSwipingLeft = activeTab === 'marketplace' && dx < 0;
    const dampedDx = atLeftEdgeSwipingRight || atRightEdgeSwipingLeft ? dx * 0.24 : dx;
    setDragOffsetPx(dampedDx);
  };

  const finishSwipe = (endX?: number) => {
    const state = touchRef.current;
    if (!state.active) return;
    const wasHorizontal = state.axis === 'horizontal';
    const dx = endX !== undefined ? endX - state.startX : dragOffsetPx;
    const elapsedMs = Math.max(1, Date.now() - state.startTime);
    const velocityPxPerMs = Math.abs(dx) / elapsedMs;

    touchRef.current.active = false;
    touchRef.current.axis = 'undecided';
    setIsSwiping(false);
    setDragOffsetPx(0);

    if (!wasHorizontal) return;

    const viewportW = pagerViewportRef.current?.clientWidth || 360;
    const distanceThreshold = Math.min(96, viewportW * 0.2);
    const shouldSwitch = Math.abs(dx) >= distanceThreshold || (Math.abs(dx) >= 28 && velocityPxPerMs > 0.42);

    if (shouldSwitch) {
      const idx = HUB_TAB_ORDER.indexOf(activeTab);
      if (dx < 0 && idx < HUB_TAB_ORDER.length - 1) {
        setActiveTab(HUB_TAB_ORDER[idx + 1]);
      } else if (dx > 0 && idx > 0) {
        setActiveTab(HUB_TAB_ORDER[idx - 1]);
      }
    }
  };

  const hasConfiguredSettings = byok.apiKey.trim().length > 0 || globalBrand.isConfigured;
  const activeTabIndex = HUB_TAB_ORDER.indexOf(activeTab);
  const basePercent = -(activeTabIndex * (100 / 3));
  const viewportWidth = pagerViewportRef.current?.clientWidth || 1;
  const indicatorProgress = Math.max(
    0,
    Math.min(2, activeTabIndex - dragOffsetPx / viewportWidth)
  );

  return (
    <div
      style={{
        height: '100dvh',
        maxHeight: '100dvh',
        overflow: 'hidden',
        background: 'var(--m2m-bg-canvas)',
        color: 'var(--m2m-text-primary)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Hidden JSON File Input triggered by the expandable FAB */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleImportFile}
      />

      {/* Clean Single-Row Top Header: [M2] [M2M Studio] [M2 ENGINE] <--- flex: 1 ---> [Theme] [Settings] */}
      <header
        style={{
          flexShrink: 0,
          zIndex: 30,
          background: 'var(--m2m-liquid-glass)',
          backdropFilter: 'blur(16px)',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          padding: '10px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'nowrap',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            minWidth: 0,
            overflow: 'hidden',
          }}
        >
          <BrandLogo alt="M2M Studio" style={{ height: '24px' }} />
          <span
            style={{
              fontSize: '15px',
              fontWeight: 800,
              letterSpacing: '-0.02em',
              whiteSpace: 'nowrap',
            }}
          >
            M2M Studio
          </span>
          <span
            className="m2m-badge m2m-mono"
            title={M2M_VERSION_TOOLTIP}
            aria-label={`M2 Engine ${M2M_ENGINE_VERSION}`}
            style={{
              fontSize: '10px',
              padding: '2px 7px',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            M2 ENGINE {M2M_ENGINE_VERSION}
          </span>
        </div>

        {/* Flex Spacer Weight pushing Theme & Settings cleanly to the far right */}
        <div style={{ flex: 1, minWidth: '8px' }} aria-hidden="true" />

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <button
            type="button"
            className="m2m-icon-btn"
            onClick={toggleTheme}
            aria-label="Toggle Light/Dark Studio Theme"
            title="Toggle Light/Dark Studio Theme"
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          <button
            type="button"
            className="m2m-icon-btn"
            style={{ position: 'relative' }}
            onClick={() => navigate('/settings')}
            aria-label="Open Studio Settings"
            title="Settings (My Brand, BYOK AI Vault & Trash)"
          >
            <Settings size={16} />
            {hasConfiguredSettings && (
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: '6px',
                  right: '6px',
                  width: '6px',
                  height: '6px',
                  borderRadius: '999px',
                  background: 'var(--m2m-ok)',
                }}
              />
            )}
          </button>
        </div>
      </header>

      {/* Sticky 3-Tab Menu Bar: Your Projects (x) | Templates | Marketplace */}
      <nav
        aria-label="Workspace Navigation"
        style={{
          flexShrink: 0,
          zIndex: 25,
          background: 'var(--m2m-bg-surface)',
          borderBottom: '1px solid var(--m2m-border-subtle)',
        }}
      >
        <div
          role="tablist"
          aria-label="Projects, Templates and Marketplace"
          style={{
            maxWidth: '1260px',
            margin: '0 auto',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr',
            position: 'relative',
          }}
        >
          <button
            type="button"
            role="tab"
            id="hub-tab-projects"
            aria-controls="hub-panel-projects"
            aria-selected={activeTab === 'projects'}
            onClick={() => {
              setActiveTab('projects');
              setDragOffsetPx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') setActiveTab('templates');
            }}
            style={{
              padding: '13px 12px',
              background: 'transparent',
              border: 'none',
              color:
                activeTab === 'projects'
                  ? 'var(--m2m-text-primary)'
                  : 'var(--m2m-text-secondary)',
              fontWeight: activeTab === 'projects' ? 700 : 600,
              fontSize: '13.5px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <span>Your Projects ({projects.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            id="hub-tab-templates"
            aria-controls="hub-panel-templates"
            aria-selected={activeTab === 'templates'}
            onClick={() => {
              setActiveTab('templates');
              setDragOffsetPx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setActiveTab('projects');
              if (e.key === 'ArrowRight') setActiveTab('marketplace');
            }}
            style={{
              padding: '13px 12px',
              background: 'transparent',
              border: 'none',
              color:
                activeTab === 'templates'
                  ? 'var(--m2m-text-primary)'
                  : 'var(--m2m-text-secondary)',
              fontWeight: activeTab === 'templates' ? 700 : 600,
              fontSize: '13.5px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <span>Templates</span>
            <span className="m2m-badge m2m-mono" style={{ fontSize: '10px', padding: '1px 6px' }}>
              {curatedGalleryTemplates.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            id="hub-tab-marketplace"
            aria-controls="hub-panel-marketplace"
            aria-selected={activeTab === 'marketplace'}
            onClick={() => {
              setActiveTab('marketplace');
              setDragOffsetPx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setActiveTab('templates');
            }}
            style={{
              padding: '13px 12px',
              background: 'transparent',
              border: 'none',
              color:
                activeTab === 'marketplace'
                  ? 'var(--m2m-text-primary)'
                  : 'var(--m2m-text-secondary)',
              fontWeight: activeTab === 'marketplace' ? 700 : 600,
              fontSize: '13.5px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <span>Marketplace</span>
            <span className="m2m-badge m2m-mono" style={{ fontSize: '10px', padding: '1px 6px' }}>
              {marketplaceInstalledCount ?? 0}
            </span>
          </button>

          {/* Sliding Active Tab Indicator synced with touch swipe */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              width: '33.333%',
              height: '2.5px',
              background: 'var(--m2m-ribbon-gradient)',
              transform: `translateX(${indicatorProgress * 100}%)`,
              transition: isSwiping ? 'none' : 'transform 300ms var(--m2m-ease-spring)',
            }}
          />
        </div>
      </nav>

      {/* Error Banner for Invalid JSON Import */}
      {importError && (
        <div
          style={{
            maxWidth: '1260px',
            width: 'calc(100% - 32px)',
            margin: '16px auto 0',
            padding: '12px 16px',
            borderRadius: 'var(--m2m-radius-md)',
            border: '1px solid var(--m2m-danger-border)',
            background: 'var(--m2m-danger-bg)',
            color: 'var(--m2m-danger-text)',
            fontSize: '13px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <span>Import failed: {importError}</span>
          <CopyDiagnosticsButton text={`Import failed: ${importError}`} />
          <button
            type="button"
            className="m2m-icon-btn"
            onClick={() => setImportError(null)}
            aria-label="Dismiss import error"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Horizontal Swipeable Pager Viewport — each tab owns an independent vertical scroll container */}
      <div
        ref={pagerViewportRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={(e) => finishSwipe(e.changedTouches[0]?.clientX)}
        onTouchCancel={() => finishSwipe()}
        style={{
          flex: 1,
          minHeight: 0,
          width: '100%',
          overflow: 'hidden',
        }}
      >
        <div
          data-testid="hub-swipe-track"
          style={{
            display: 'flex',
            width: '300%',
            height: '100%',
            transform: `translate3d(calc(${basePercent}% + ${dragOffsetPx}px), 0, 0)`,
            transition: isSwiping ? 'none' : 'transform 320ms var(--m2m-ease-spring)',
          }}
        >
          {/* ================= PANE 1: YOUR PROJECTS (x) ================= */}
          <section
            id="hub-panel-projects"
            role="tabpanel"
            aria-labelledby="hub-tab-projects"
            aria-hidden={activeTab !== 'projects'}
            className="m2m-scroll"
            style={{
              width: '33.3333%',
              height: '100%',
              flexShrink: 0,
              overflowY: 'auto',
              overscrollBehaviorY: 'contain',
              WebkitOverflowScrolling: 'touch',
              touchAction: 'pan-y',
              padding: '20px 16px 96px',
            }}
          >
            <div
              style={{
                maxWidth: '1260px',
                margin: '0 auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '18px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <span className="m2m-label">LOCAL INDEXEDDB WORKSPACE</span>
                  <h2
                    style={{
                      margin: 0,
                      fontSize: '18px',
                      fontWeight: 700,
                      letterSpacing: '-0.02em',
                    }}
                  >
                    Your Projects ({projects.length})
                  </h2>
                </div>

                {/* Quick Trash Pill (always visible when Trash has items, or accessible anytime) */}
                <button
                  type="button"
                  className="m2m-btn"
                  onClick={() => setShowInlineTrash((v) => !v)}
                  style={{
                    fontSize: '12px',
                    borderColor:
                      trashedProjects.length > 0
                        ? 'var(--m2m-alert-border)'
                        : 'var(--m2m-border-subtle)',
                  }}
                >
                  <Trash2
                    size={13}
                    style={{
                      color:
                        trashedProjects.length > 0
                          ? 'var(--m2m-alert-text)'
                          : 'var(--m2m-text-muted)',
                    }}
                  />
                  <span>
                    {showInlineTrash
                      ? 'Hide Trash'
                      : `Trash (${trashedProjects.length})`}
                  </span>
                </button>
              </div>

              {showInlineTrash && <TrashBinSection />}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(285px, 1fr))',
                  gap: '14px',
                }}
              >
                {/* Dedicated Blank Canvas Quick-Start Card */}
                <button
                  type="button"
                  onClick={handleNewBlankFilm}
                  className="m2m-card"
                  style={{
                    padding: '18px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '10px',
                    minHeight: '250px',
                    border: '1.5px dashed var(--m2m-border-strong)',
                    background: 'var(--m2m-bg-inset)',
                    color: 'var(--m2m-text-primary)',
                    cursor: 'pointer',
                    textAlign: 'center',
                  }}
                >
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '50%',
                      background: 'var(--m2m-accent-soft)',
                      color: 'var(--m2m-text-brand)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Plus size={22} />
                  </div>
                  <div style={{ fontSize: '15px', fontWeight: 700 }}>Start Blank Canvas</div>
                  <div
                    style={{
                      fontSize: '12px',
                      color: 'var(--m2m-text-secondary)',
                      maxWidth: '215px',
                      lineHeight: 1.45,
                    }}
                  >
                    Empty stage — place text, numbers, shapes, and widgets freely anywhere on
                    screen.
                  </div>
                </button>

                {projects.map((proj) => {
                  const totalSec = proj.doc.beats.reduce((acc, b) => acc + b.durationSec, 0);
                  const dims = resolvePixelDimensions(
                    proj.doc.format.aspectRatio,
                    proj.doc.format.resolutionTier
                  );
                  return (
                    <div
                      key={proj.id}
                      className="m2m-card"
                      style={{
                        padding: '14px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: '12px',
                        background: 'var(--m2m-bg-surface)',
                      }}
                    >
                      <MiniStageThumbnail doc={proj.doc} heightPx={248} />

                      <div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: '5px',
                          }}
                        >
                          <span className="m2m-badge m2m-mono">
                            {proj.doc.format.aspectRatio} · {proj.doc.format.fps}fps
                          </span>
                          <span
                            className="m2m-mono"
                            style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}
                          >
                            {proj.doc.beats.length}{' '}
                            {proj.doc.beats.length === 1 ? 'beat' : 'beats'} ·{' '}
                            {totalSec.toFixed(1)}s
                          </span>
                        </div>

                        <h3 style={{ margin: '0 0 3px', fontSize: '15px', fontWeight: 700 }}>
                          {proj.doc.title}
                        </h3>
                        <div
                          className="m2m-mono"
                          style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-secondary)' }}
                        >
                          {dims.width}×{dims.height} · {proj.doc.background.preset}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="m2m-btn m2m-btn-primary"
                          style={{ flex: 1 }}
                          onClick={() => navigate(`/studio/${proj.id}`)}
                        >
                          <FolderOpen size={14} /> Open
                        </button>

                        <button
                          type="button"
                          className="m2m-btn"
                          onClick={() => void handleShareDoc(proj.id, proj.doc, undefined, proj.id)}
                          title="Share Project"
                          aria-label={`Share ${proj.doc.title}`}
                        >
                          <Share2 size={14} />
                        </button>

                        <button
                          type="button"
                          className="m2m-btn"
                          onClick={() => handleQuickExportJson(proj)}
                          title="Export project.json with Flight Recorder"
                          aria-label={`Export ${proj.doc.title} JSON`}
                        >
                          <Download size={14} />
                        </button>

                        <button
                          type="button"
                          className="m2m-btn"
                          onClick={() => void duplicateProjectById(proj.id)}
                          title="Duplicate Project"
                          aria-label={`Duplicate ${proj.doc.title}`}
                        >
                          <Copy size={14} />
                        </button>

                        <button
                          type="button"
                          className="m2m-btn"
                          onClick={() => setPendingDeleteState({ project: proj, step: 1 })}
                          title="Move Project to Trash"
                          aria-label={`Delete ${proj.doc.title}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* ================= PANE 2: TEMPLATES ================= */}
          <section
            id="hub-panel-templates"
            role="tabpanel"
            aria-labelledby="hub-tab-templates"
            aria-hidden={activeTab !== 'templates'}
            className="m2m-scroll"
            style={{
              width: '33.3333%',
              height: '100%',
              flexShrink: 0,
              overflowY: 'auto',
              overscrollBehaviorY: 'contain',
              WebkitOverflowScrolling: 'touch',
              touchAction: 'pan-y',
              padding: '20px 16px 96px',
            }}
          >
            <div
              style={{
                maxWidth: '1260px',
                margin: '0 auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '18px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <span className="m2m-label">
                    {templateSection === 'curated' ? 'CURATED STUDIO TEMPLATES (WITH SOUND)' : '3D, VECTOR & FEATURE LABS'}
                  </span>
                  <h2
                    style={{
                      margin: 0,
                      fontSize: '18px',
                      fontWeight: 700,
                      letterSpacing: '-0.02em',
                    }}
                  >
                    {templateSection === 'curated'
                      ? `Curated Films (${curatedGalleryTemplates.length})`
                      : `Labs & Fixtures (${labsAndFixtureTemplates.length})`}
                  </h2>
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className={`m2m-btn ${templateSection === 'curated' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
                    style={{ height: '30px', padding: '0 12px', fontSize: '12px' }}
                    onClick={() => setTemplateSection('curated')}
                  >
                    Curated ({curatedGalleryTemplates.length})
                  </button>
                  <button
                    type="button"
                    className={`m2m-btn ${templateSection === 'labs' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
                    style={{ height: '30px', padding: '0 12px', fontSize: '12px' }}
                    onClick={() => setTemplateSection('labs')}
                  >
                    Labs & Fixtures ({labsAndFixtureTemplates.length})
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(285px, 1fr))',
                  gap: '14px',
                }}
              >
                {visibleTemplates.map((tpl) => {
                  const dims = resolvePixelDimensions(
                    tpl.doc.format.aspectRatio,
                    tpl.doc.format.resolutionTier
                  );
                  const isAlreadyClaimed = claimedTemplateIds.has(tpl.id);
                  return (
                    <div
                      key={tpl.id}
                      className="m2m-card"
                      style={{
                        padding: '14px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: '12px',
                        background: 'var(--m2m-bg-surface)',
                      }}
                    >
                      <MiniStageThumbnail doc={tpl.doc} heightPx={248} />

                      <div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '6px',
                            marginBottom: '6px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span className="m2m-badge m2m-mono">
                            {tpl.doc.format.aspectRatio} · {dims.width}×{dims.height}
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <button
                          type="button"
                          className="m2m-btn"
                          onClick={() => void handleShareDoc(`tpl:${tpl.id}`, tpl.doc, tpl.id)}
                          title="Share Template"
                          aria-label={`Share ${tpl.doc.title}`}
                        >
                          <Share2 size={14} />
                        </button>
                        {isAlreadyClaimed && (
                              <span
                                className="m2m-badge m2m-mono"
                                style={{
                                  color: 'var(--m2m-ok)',
                                  borderColor: 'var(--m2m-border-subtle)',
                                }}
                              >
                                In Projects
                              </span>
                            )}
                            <span
                              className="m2m-mono"
                              style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-accent-2)' }}
                            >
                              {tpl.doc.typography.archetype}
                            </span>
                          </div>
                        </div>

                        <h3 style={{ margin: '0 0 4px', fontSize: '15px', fontWeight: 700 }}>
                          {tpl.label}
                        </h3>
                        <p
                          style={{
                            margin: 0,
                            fontSize: '12px',
                            color: 'var(--m2m-text-secondary)',
                            lineHeight: 1.4,
                          }}
                        >
                          {tpl.tagline}
                        </p>
                      </div>

                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          className="m2m-btn m2m-btn-primary"
                          style={{ flex: 1 }}
                          onClick={() => void handleUseTemplate(tpl.id)}
                        >
                          <Sparkles size={13} />{' '}
                          {isAlreadyClaimed ? 'Open in Studio' : 'Use Template'}
                        </button>
                        <button
                          type="button"
                          className="m2m-btn"
                          onClick={() => void handleShareDoc(`tpl:${tpl.id}`, tpl.doc, tpl.id)}
                          title="Share Template"
                          aria-label={`Share ${tpl.doc.title}`}
                        >
                          <Share2 size={14} />
                        </button>
                        {isAlreadyClaimed && (
                          <button
                            type="button"
                            className="m2m-btn"
                            onClick={() => handleStartFreshFromTemplate(tpl.id)}
                            title="Create a fresh new copy from this template"
                          >
                            <Plus size={14} /> New Copy
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* ================= PANE 3: MARKETPLACE ================= */}
          <section
            id="hub-panel-marketplace"
            role="tabpanel"
            aria-labelledby="hub-tab-marketplace"
            aria-hidden={activeTab !== 'marketplace'}
            className="m2m-scroll"
            style={{
              width: '33.3333%',
              height: '100%',
              flexShrink: 0,
              overflowY: 'auto',
              overscrollBehaviorY: 'contain',
              WebkitOverflowScrolling: 'touch',
              touchAction: 'pan-y',
              padding: '20px 16px 96px',
            }}
          >
            <MarketplaceHubPane onUseInNewFilm={(skill) => handleUseTasteSkill(skill)} onUsePackInNewFilm={(pack) => void handleUsePackInNewFilm(pack)} />
      {pendingSkillForNewFilm && (
        <NewFilmFromSkillModal
          skill={pendingSkillForNewFilm}
          onCancel={() => setPendingSkillForNewFilm(null)}
          onConfirm={(opts) => void handleConfirmTasteSkillFilm(opts)}
        />
      )}
          </section>
        </div>
      </div>

      {/* ================= FLOATING ACTION BUTTON (FAB) SPEED DIAL ================= */}
      {isFabOpen && (
        <div
          aria-hidden="true"
          onClick={() => setIsFabOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 44,
            background: 'var(--m2m-overlay-backdrop)',
            backdropFilter: 'blur(4px)',
          }}
        />
      )}

      <div
        style={{
          position: 'fixed',
          right: '20px',
          bottom: 'calc(22px + env(safe-area-inset-bottom, 0px))',
          zIndex: 45,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: '10px',
        }}
      >
        {isFabOpen && (
          <div
            role="menu"
            aria-label="Quick Create or Import"
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: '10px',
            }}
          >
            <button
              type="button"
              role="menuitem"
              className="m2m-btn"
              onClick={handleTriggerImport}
              style={{
                height: '44px',
                padding: '0 16px',
                borderRadius: 'var(--m2m-radius-pill)',
                background: 'var(--m2m-bg-elevated)',
                border: '1px solid var(--m2m-border-strong)',
                boxShadow: 'var(--m2m-shadow-high)',
                fontWeight: 700,
                fontSize: '13.5px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Upload size={15} style={{ color: 'var(--m2m-accent-2)' }} />
              <span>Import</span>
            </button>

            <button
              type="button"
              role="menuitem"
              className="m2m-btn m2m-btn-primary"
              onClick={handleNewBlankFilm}
              style={{
                height: '46px',
                padding: '0 18px',
                borderRadius: 'var(--m2m-radius-pill)',
                boxShadow: 'var(--m2m-shadow-high)',
                fontWeight: 700,
                fontSize: '13.5px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Plus size={16} />
              <span>+ New Motion Film</span>
            </button>
          </div>
        )}

        <button
          type="button"
          aria-label={isFabOpen ? 'Close Actions Menu' : 'Open Actions Menu'}
          aria-expanded={isFabOpen}
          onClick={() => setIsFabOpen((v) => !v)}
          style={{
            width: '56px',
            height: '56px',
            borderRadius: '999px',
            border: '1px solid var(--m2m-border-accent)',
            background: 'var(--m2m-ribbon-gradient)',
            color: 'var(--m2m-text-on-brand)',
            boxShadow: 'var(--m2m-shadow-high)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            transition: 'transform 220ms var(--m2m-ease-spring)',
            transform: isFabOpen ? 'rotate(45deg)' : 'rotate(0deg)',
          }}
        >
          <Plus size={26} />
        </button>
      </div>

      <AppToastHost />
      {shareModalState && (
        <ShareModal
          isOpen={true}
          onClose={() => setShareModalState(null)}
          title={shareModalState.title}
          url={shareModalState.url}
          modeLabel={shareModalState.modeLabel}
        />
      )}

      {/* ================= DOUBLE-CONFIRMATION MOVE TO TRASH MODAL ================= */}
      {pendingDeleteState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Project"
          onClick={() => setPendingDeleteState(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 85,
            background: 'var(--m2m-overlay-backdrop)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '430px',
              background: 'var(--m2m-bg-elevated)',
              border: `1px solid ${
                pendingDeleteState.step === 2
                  ? 'var(--m2m-danger-border)'
                  : 'var(--m2m-border-strong)'
              }`,
              borderRadius: 'var(--m2m-radius-lg)',
              boxShadow: 'var(--m2m-shadow-high)',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertTriangle
                  size={18}
                  style={{
                    color:
                      pendingDeleteState.step === 2
                        ? 'var(--m2m-danger-text)'
                        : 'var(--m2m-alert-text)',
                  }}
                />
                <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>
                  {pendingDeleteState.step === 1
                    ? 'Delete Project?'
                    : 'Final Confirmation — Move to Trash'}
                </h3>
              </div>
              <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
                Step {pendingDeleteState.step} of 2
              </span>
            </div>

            {pendingDeleteState.step === 1 ? (
              <p
                style={{
                  margin: 0,
                  fontSize: '13px',
                  color: 'var(--m2m-text-secondary)',
                  lineHeight: 1.5,
                }}
              >
                Do you want to move{' '}
                <strong style={{ color: 'var(--m2m-text-primary)' }}>
                  &ldquo;{pendingDeleteState.project.doc.title}&rdquo;
                </strong>{' '}
                to Trash? You can restore it anytime from Trash or Settings within{' '}
                <strong>{PROJECT_TRASH_RETENTION_DAYS} days</strong>.
              </p>
            ) : (
              <div
                style={{
                  padding: '12px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-danger-bg)',
                  border: '1px solid var(--m2m-danger-border)',
                  color: 'var(--m2m-danger-text)',
                  fontSize: 'var(--m2m-font-base)',
                  lineHeight: 1.5,
                }}
              >
                Please confirm one more time: <strong>&ldquo;{pendingDeleteState.project.doc.title}&rdquo;</strong>{' '}
                will move to Trash now and will be{' '}
                <strong>automatically deleted forever after {PROJECT_TRASH_RETENTION_DAYS} days</strong>{' '}
                unless you restore it.
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              {pendingDeleteState.step === 1 ? (
                <>
                  <button
                    type="button"
                    className="m2m-btn"
                    onClick={() => setPendingDeleteState(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="m2m-btn m2m-btn-primary"
                    onClick={() =>
                      setPendingDeleteState({
                        project: pendingDeleteState.project,
                        step: 2,
                      })
                    }
                  >
                    <span>Continue</span>
                    <ArrowRight size={14} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="m2m-btn"
                    onClick={() =>
                      setPendingDeleteState({
                        project: pendingDeleteState.project,
                        step: 1,
                      })
                    }
                  >
                    <RotateCcw size={13} /> Back
                  </button>
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{
                      background: 'var(--m2m-danger-border)',
                      color: 'var(--m2m-text-on-brand)',
                      borderColor: 'var(--m2m-danger-border)',
                      fontWeight: 700,
                    }}
                    onClick={() => void handleConfirmMoveToTrash()}
                  >
                    <Trash2 size={14} /> Move to Trash
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
