import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Box,
  Command,
  Download,
  Film,
  FolderOpen,
  Home,
  KeyRound,
  LayoutGrid,
  Minimize2,
  Moon,
  Pause,
  Play,
  Plus,
  Redo2,
  Search,
  Settings,
  Sparkles,
  Sun,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { STARTER_TEMPLATES } from '../data/starterProjects';
import { useStudioStore } from '../store/studioStore';
import type { AspectRatio } from '../types/motionDoc';

export const OPEN_COMMAND_PALETTE_EVENT = 'm2m:open-command-palette';

export function triggerCommandPaletteOpen(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_COMMAND_PALETTE_EVENT));
  }
}

interface CommandItem {
  id: string;
  group: 'Studio Director' | 'Scene Beats' | 'Create & Templates' | 'Navigation & Workspace';
  label: string;
  subtitle: string;
  shortcut?: string;
  icon: React.ReactNode;
  keywords: string;
  run: () => void | Promise<void>;
}

export const CommandPaletteModal: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const isStudioRoute = location.pathname.startsWith('/studio');

  const theme = useStudioStore((s) => s.theme);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const activeProject = useStudioStore((s) => s.activeProject);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const togglePlaying = useStudioStore((s) => s.togglePlaying);
  const addLayerToSelectedBeat = useStudioStore((s) => s.addLayerToSelectedBeat);
  const addBeatAfterSelected = useStudioStore((s) => s.addBeatAfterSelected);
  const selectBeat = useStudioStore((s) => s.selectBeat);
  const fitSafeZone = useStudioStore((s) => s.fitSafeZone);
  const setProjectAspectRatio = useStudioStore((s) => s.setProjectAspectRatio);
  const setExportModalOpen = useStudioStore((s) => s.setExportModalOpen);
  const setProviderModalOpen = useStudioStore((s) => s.setProviderModalOpen);
  const undoStack = useStudioStore((s) => s.undoStack);
  const redoStack = useStudioStore((s) => s.redoStack);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const createBlankProject = useStudioStore((s) => s.createBlankProject);
  const claimOrOpenTemplate = useStudioStore((s) => s.claimOrOpenTemplate);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        setIsOpen(false);
      }
    };
    const onCustomOpen = () => setIsOpen(true);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onCustomOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onCustomOpen);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 10);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [isOpen]);

  const commands = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];

    if (isStudioRoute && activeProject) {
      list.push(
        {
          id: 'studio-play-pause',
          group: 'Studio Director',
          label: isPlaying ? 'Pause Timeline Playback' : 'Play Timeline Preview',
          subtitle: `${activeProject.doc.title} · ${activeProject.doc.format.fps}fps`,
          shortcut: 'Space',
          icon: isPlaying ? <Pause size={15} /> : <Play size={15} />,
          keywords: 'play pause preview timeline transport',
          run: () => togglePlaying(),
        },
        {
          id: 'studio-fit-safe-zone',
          group: 'Studio Director',
          label: 'Fit All Beats Into Safe Zone',
          subtitle: `Auto-clamp & resize layers inside ${activeProject.doc.format.aspectRatio} safe margins`,
          icon: <Minimize2 size={15} />,
          keywords: 'safe zone fit margin clamp resize',
          run: () => {
            fitSafeZone('all', true, 'user');
          },
        },
        {
          id: 'studio-add-headline',
          group: 'Studio Director',
          label: 'Add Kinetic Headline Layer',
          subtitle: 'Insert styled headline into current beat',
          icon: <Type size={15} />,
          keywords: 'add text headline title layer typography',
          run: () => {
            addLayerToSelectedBeat({
              kind: 'text',
              name: 'Headline',
              text: 'Crafted for *instant clarity*.',
              textRole: 'title',
            });
          },
        },
        {
          id: 'studio-add-widget',
          group: 'Studio Director',
          label: 'Add Kinetic UI Widget Card',
          subtitle: 'Insert animated OdometerStat card into current beat',
          icon: <LayoutGrid size={15} />,
          keywords: 'add widget card odometer chart ui layer',
          run: () => {
            addLayerToSelectedBeat({
              kind: 'widget',
              name: 'Metric Card',
              widgetKind: 'OdometerStat',
              widgetTitle: 'Live Performance',
            });
          },
        },
        {
          id: 'studio-add-3d',
          group: 'Studio Director',
          label: 'Add Volumetric 3D Object',
          subtitle: 'Insert sculpted Pixar-clay / SDF 3D assembly',
          icon: <Box size={15} />,
          keywords: 'add 3d clay sdf model diorama object',
          run: () => {
            addLayerToSelectedBeat({
              kind: 'model3d',
              name: '3D Sculpture',
              assembly3d: 'FocusCoreDome',
              material3d: 'brushedMetal',
            });
          },
        },
        {
          id: 'studio-add-beat',
          group: 'Studio Director',
          label: 'Append New Story Beat',
          subtitle: 'Add a fresh choreographed scene to the timeline',
          icon: <Plus size={15} />,
          keywords: 'add new beat scene slide timeline',
          run: () => addBeatAfterSelected(),
        },
        {
          id: 'studio-export-mp4',
          group: 'Studio Director',
          label: 'Export Master H.264 MP4 + SRT Bundle',
          subtitle: 'Open WebCodecs hardware-accelerated export flight modal',
          icon: <Download size={15} />,
          keywords: 'export render mp4 video download srt json',
          run: () => setExportModalOpen(true),
        },
        {
          id: 'studio-byok-modal',
          group: 'Studio Director',
          label: 'Configure AI Co-Director Provider (BYOK)',
          subtitle: 'Connect OpenAI, Anthropic, Gemini, Meta Llama, Groq, or OpenRouter',
          icon: <KeyRound size={15} />,
          keywords: 'ai model key byok provider co-director llm',
          run: () => setProviderModalOpen(true),
        }
      );

      for (const ratio of ['9:16', '16:9', '1:1', '4:5'] as AspectRatio[]) {
        if (ratio !== activeProject.doc.format.aspectRatio) {
          list.push({
            id: `studio-aspect-${ratio}`,
            group: 'Studio Director',
            label: `Reflow Canvas to ${ratio}`,
            subtitle: 'Smart cross-orientation layout & safe-zone reflow',
            icon: <Film size={15} />,
            keywords: `aspect ratio format ${ratio} portrait landscape square reflow`,
            run: () => setProjectAspectRatio(ratio, 'user'),
          });
        }
      }

      if (undoStack.length > 0) {
        list.push({
          id: 'studio-undo',
          group: 'Studio Director',
          label: 'Undo Last Studio Edit',
          subtitle: `${undoStack.length} undo step(s) available`,
          shortcut: '⌘Z',
          icon: <Undo2 size={15} />,
          keywords: 'undo revert history',
          run: () => undo(),
        });
      }
      if (redoStack.length > 0) {
        list.push({
          id: 'studio-redo',
          group: 'Studio Director',
          label: 'Redo Studio Edit',
          subtitle: `${redoStack.length} redo step(s) available`,
          shortcut: '⇧⌘Z',
          icon: <Redo2 size={15} />,
          keywords: 'redo forward history',
          run: () => redo(),
        });
      }

      activeProject.doc.beats.forEach((beat, idx) => {
        const previewLine =
          beat.layers.find((l) => l.kind === 'text')?.text?.replace(/[*~/]/g, '') ??
          beat.headline?.replace(/[*~/]/g, '') ??
          beat.role;
        list.push({
          id: `jump-beat-${beat.id}`,
          group: 'Scene Beats',
          label: `Jump to Beat ${idx + 1} · ${beat.role.toUpperCase()}`,
          subtitle: `${previewLine.slice(0, 64)} (${beat.durationSec.toFixed(1)}s)`,
          icon: <Film size={15} />,
          keywords: `jump beat ${idx + 1} ${beat.role} ${previewLine}`,
          run: () => selectBeat(beat.id),
        });
      });
    }

    // Create & Showcase Templates (available from EVERY screen)
    list.push(
      {
        id: 'create-blank-9x16',
        group: 'Create & Templates',
        label: 'New Blank 9:16 Vertical Motion Film',
        subtitle: 'Fresh Reels / Shorts / TikTok portrait canvas',
        icon: <Plus size={15} />,
        keywords: 'new blank create vertical portrait 9:16 project',
        run: async () => {
          const rec = await createBlankProject({ aspectRatio: '9:16' });
          navigate(`/studio/${rec.id}`);
        },
      },
      {
        id: 'create-blank-16x9',
        group: 'Create & Templates',
        label: 'New Blank 16:9 Widescreen Motion Film',
        subtitle: 'Fresh YouTube / Product Launch widescreen canvas',
        icon: <Plus size={15} />,
        keywords: 'new blank create widescreen landscape 16:9 project',
        run: async () => {
          const rec = await createBlankProject({ aspectRatio: '16:9' });
          navigate(`/studio/${rec.id}`);
        },
      }
    );

    for (const tpl of STARTER_TEMPLATES) {
      list.push({
        id: `open-tpl-${tpl.id}`,
        group: 'Create & Templates',
        label: `Open Showcase: ${tpl.label}`,
        subtitle: tpl.tagline,
        icon: <Sparkles size={15} />,
        keywords: `template showcase ${tpl.label} ${tpl.id} ${tpl.tagline}`,
        run: async () => {
          const rec = await claimOrOpenTemplate(tpl.id);
          navigate(`/studio/${rec.id}`);
        },
      });
    }

    // Global Navigation & Workspace
    list.push(
      {
        id: 'nav-projects',
        group: 'Navigation & Workspace',
        label: 'Go to Projects Hub & Templates',
        subtitle: 'Manage your films, templates, imports, and 3-day Trash',
        icon: <FolderOpen size={15} />,
        keywords: 'projects hub home library templates trash',
        run: () => navigate('/projects'),
      },
      {
        id: 'nav-landing',
        group: 'Navigation & Workspace',
        label: 'Go to M2M Studio Live Showcase (/)',
        subtitle: 'Interactive live stage hero & engine overview',
        icon: <Home size={15} />,
        keywords: 'landing home showcase overview root',
        run: () => navigate('/'),
      },
      {
        id: 'nav-settings',
        group: 'Navigation & Workspace',
        label: 'Open Workspace Settings, My Brand & BYOK',
        subtitle: 'Appearance, default brand kit, AI keys, and Trash retention',
        icon: <Settings size={15} />,
        keywords: 'settings preferences brand kit byok api keys theme',
        run: () => navigate('/settings'),
      },
      {
        id: 'workspace-toggle-theme',
        group: 'Navigation & Workspace',
        label: theme === 'dark' ? 'Switch to Light Studio Theme' : 'Switch to Dark Cinema Theme',
        subtitle: 'WCAG AAA Astryx & Liquid Glass token palette',
        icon: theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />,
        keywords: 'theme dark light mode appearance toggle',
        run: () => toggleTheme(),
      }
    );

    return list;
  }, [
    isStudioRoute,
    activeProject,
    isPlaying,
    togglePlaying,
    fitSafeZone,
    addLayerToSelectedBeat,
    addBeatAfterSelected,
    setExportModalOpen,
    setProviderModalOpen,
    setProjectAspectRatio,
    undoStack.length,
    redoStack.length,
    undo,
    redo,
    selectBeat,
    createBlankProject,
    claimOrOpenTemplate,
    navigate,
    theme,
    toggleTheme,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    const terms = q.split(/\s+/);
    return commands.filter((cmd) => {
      const hay = `${cmd.label} ${cmd.subtitle} ${cmd.group} ${cmd.keywords}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [commands, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const executeItem = async (item: CommandItem | undefined) => {
    if (!item) return;
    setIsOpen(false);
    await item.run();
  };

  return (
    <div
      className="m2m-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="M2M Studio Command Bar"
      data-testid="command-palette-modal"
      onClick={() => setIsOpen(false)}
      style={{ alignItems: 'flex-start', paddingTop: 'min(11vh, 88px)' }}
    >
      <div
        className="m2m-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(620px, 94vw)',
          maxHeight: 'min(76vh, 560px)',
          padding: 0,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Search Input Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '13px 16px',
            borderBottom: '1px solid var(--m2m-border-subtle)',
            background: 'var(--m2m-fg)',
          }}
        >
          <Search size={16} style={{ color: 'var(--m2m-text-brand)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            aria-label="Search Studio Commands"
            placeholder={
              isStudioRoute
                ? 'Type a command: add widget, 16:9, fit safe zone, jump beat, export...'
                : 'Type a command: new 9:16 film, open template, projects, settings, theme...'
            }
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                void executeItem(filtered[activeIndex]);
              }
            }}
            style={{
              flex: 1,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              color: 'var(--m2m-text-primary)',
              fontSize: '14px',
              fontFamily: 'var(--m2m-font-ui)',
            }}
          />
          <span
            className="m2m-mono"
            style={{
              fontSize: '10.5px',
              padding: '2px 7px',
              borderRadius: '6px',
              background: 'var(--m2m-sunk)',
              color: 'var(--m2m-text-secondary)',
              border: '1px solid var(--m2m-border-subtle)',
            }}
          >
            ESC
          </span>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            aria-label="Close Command Bar"
            onClick={() => setIsOpen(false)}
            style={{ width: '28px', height: '28px', padding: 0 }}
          >
            <X size={14} />
          </button>
        </div>

        {/* Results List */}
        <div
          role="listbox"
          aria-label="Available Studio Commands"
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          {filtered.length === 0 ? (
            <div
              style={{
                padding: '28px 16px',
                textAlign: 'center',
                color: 'var(--m2m-text-secondary)',
                fontSize: '13px',
              }}
            >
              No matching studio commands for “{query}”.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isSelected = idx === activeIndex;
              const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
              const showGroupHeading = item.group !== prevGroup;

              return (
                <React.Fragment key={item.id}>
                  {showGroupHeading && (
                    <div
                      className="m2m-mono"
                      style={{
                        fontSize: '10px',
                        fontWeight: 700,
                        letterSpacing: '0.07em',
                        textTransform: 'uppercase',
                        color: 'var(--m2m-text-tertiary)',
                        padding: idx === 0 ? '4px 10px 4px' : '10px 10px 4px',
                      }}
                    >
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => void executeItem(item)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '11px',
                      padding: '9px 11px',
                      borderRadius: 'var(--m2m-radius-md)',
                      border: isSelected
                        ? '1px solid var(--m2m-border-accent)'
                        : '1px solid transparent',
                      background: isSelected ? 'var(--m2m-brand-subtle)' : 'transparent',
                      color: 'var(--m2m-text-primary)',
                      cursor: 'pointer',
                    }}
                  >
                    <span
                      style={{
                        width: '30px',
                        height: '30px',
                        borderRadius: '8px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: isSelected ? 'var(--m2m-brand)' : 'var(--m2m-sunk)',
                        color: isSelected
                          ? 'var(--m2m-text-on-brand)'
                          : 'var(--m2m-text-secondary)',
                        flexShrink: 0,
                      }}
                    >
                      {item.icon}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: '13px',
                          fontWeight: 600,
                          color: 'var(--m2m-text-primary)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.label}
                      </div>
                      <div
                        style={{
                          fontSize: '11.5px',
                          color: 'var(--m2m-text-secondary)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.subtitle}
                      </div>
                    </div>
                    {item.shortcut && (
                      <span
                        className="m2m-mono"
                        style={{
                          fontSize: '10.5px',
                          padding: '2px 7px',
                          borderRadius: '6px',
                          background: 'var(--m2m-sunk)',
                          color: 'var(--m2m-text-secondary)',
                          border: '1px solid var(--m2m-border-subtle)',
                          flexShrink: 0,
                        }}
                      >
                        {item.shortcut}
                      </span>
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div
          style={{
            padding: '8px 14px',
            borderTop: '1px solid var(--m2m-border-subtle)',
            background: 'var(--m2m-sunk)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            fontSize: '11px',
            color: 'var(--m2m-text-secondary)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <Command size={12} /> ↑↓ Navigate · Enter Run · ⌘K Toggle Anywhere
          </span>
          <span className="m2m-mono">{filtered.length} actions</span>
        </div>
      </div>
    </div>
  );
};
