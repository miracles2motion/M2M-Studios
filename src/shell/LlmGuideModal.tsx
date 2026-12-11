import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Copy, Download, FileJson, FileText, Sparkles, X } from 'lucide-react';
import {
  buildSkillPromptPack,
  listAllSkills,
  listLibrarySkills,
} from '../marketplace/tasteSkillsRegistry';
import { useStudioStore } from '../store/studioStore';
import { M2M_ENGINE_VERSION } from '../version';

export const OPEN_LLM_GUIDE_EVENT = 'm2m:open-llm-guide';

export function triggerLlmGuideOpen(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_LLM_GUIDE_EVENT));
  }
}

/**
 * The M2M brand logo, wired everywhere to open the "Teach any AI" guide.
 * Clicking the logo in any part of the app opens the downloads popup so an
 * owner can hand any external LLM the full M2M authoring pack.
 */
export const BrandLogo: React.FC<{
  alt?: string;
  style?: React.CSSProperties;
}> = ({ alt = 'M2M Studio', style }) => (
  <img
    src="/brands/m2/logo-gradient.png"
    alt={alt}
    role="button"
    tabIndex={0}
    title="Teach any AI — M2M film guide & downloads"
    aria-label="Teach any AI — open the M2M film guide and downloads"
    onClick={triggerLlmGuideOpen}
    onKeyDown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerLlmGuideOpen();
      }
    }}
    style={{ width: 'auto', objectFit: 'contain', flexShrink: 0, cursor: 'pointer', ...style }}
  />
);

const SITE = 'https://m2m-studios.vercel.app';

const STARTER_PROMPT = `Read ${SITE}/docs/m2m-core-guide.txt (the small M2M Studio core guide for AI assistants; the complete guide is ${SITE}/llms-full.txt). Begin by stating the Guide version printed at the top of that file, so I know your copy is current. If you cannot open the link, tell me and I will paste the file instead.

Then create a motion film for me with M2M Studio:
- Topic: [DESCRIBE YOUR FILM]
- Length: [e.g. 45] seconds, format [1:1 / 9:16 / 16:9]
- Voice: [narrated / music only]
- Brand colours: [hex colours, or "choose for me"]
- Must show exactly: [your facts, numbers, quotes]

Follow the JSON specification exactly, imitate the sample project, obey the design rules (varied cameras, spoken-words-only narration, grouped pill/card components, counting numbers), run the self-check list, and return ONE single JSON file only — no explanation inside the file.`;

interface GuideFile {
  href: string;
  filename: string;
  title: string;
  detail: string;
  icon: 'full' | 'spec' | 'rules' | 'sample' | 'recipes' | 'import' | 'overview';
  recommended?: boolean;
}

const GUIDE_FILES: GuideFile[] = [
  {
    href: '/docs/m2m-core-guide.txt',
    filename: 'm2m-core-guide.txt',
    title: 'Core AI guide (small)',
    detail: 'Everything essential in one small file — contract, fields, enums, design rules, self-check. Best for AI fetch tools and quick pastes.',
    icon: 'full',
    recommended: true,
  },
  {
    href: '/llms-full.txt',
    filename: 'llms-full.txt',
    title: 'Complete AI guide',
    detail: 'Everything in one file — spec, design rules, recipes and the sample project. Paste this into any AI chat.',
    icon: 'full',
  },
  {
    href: '/docs/m2m-capability-map.txt',
    filename: 'm2m-capability-map.txt',
    title: 'Capability map',
    detail: 'Every app tab checked: what an AI can do in JSON, what stays human (assets, accounts), and the cannot-fake list.',
    icon: 'spec',
  },
  {
    href: '/docs/m2m-project-json-spec.txt',
    filename: 'm2m-project-json-spec.txt',
    title: 'Project JSON specification',
    detail: 'The exact MotionDoc contract: beats, layers, widgets, vectors, cameras, every allowed value, plus auto-layout, components, ==highlights== and the asset library.',
    icon: 'spec',
  },
  {
    href: '/docs/m2m-design-rules.txt',
    filename: 'm2m-design-rules.txt',
    title: 'Design rules',
    detail: 'The quality gates: camera variety, narration integrity, grouped components, counting numbers, safe zones, and the authoring mistakes from the render post-mortem.',
    icon: 'rules',
  },
  {
    href: '/docs/m2m-sample-project.txt',
    filename: 'm2m-sample-project.txt',
    title: 'Sample project',
    detail: 'A small valid film as plain-text JSON — the structure your AI should imitate. The next-gen showcase templates in the app show the newest features.',
    icon: 'sample',
  },
  {
    href: '/docs/m2m-prompt-recipes.txt',
    filename: 'm2m-prompt-recipes.txt',
    title: 'Prompt recipes',
    detail: 'Copy-paste prompts for building, fixing, restyling and extending films with any AI.',
    icon: 'recipes',
  },
  {
    href: '/docs/m2m-overview.txt',
    filename: 'm2m-overview.txt',
    title: 'Overview for AI assistants',
    detail: 'What M2M Studio is and what an AI can create with it.',
    icon: 'overview',
  },
  {
    href: '/docs/m2m-import-guide.txt',
    filename: 'm2m-import-guide.txt',
    title: 'Import guide',
    detail: 'How to turn the AI\u2019s JSON file into a playable film — and how to fix a rejected import.',
    icon: 'import',
  },
];

function iconFor(kind: GuideFile['icon']) {
  if (kind === 'sample') return <FileJson size={16} />;
  if (kind === 'full') return <Sparkles size={16} />;
  return <FileText size={16} />;
}

export const LlmGuideModal: React.FC = () => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dimensionScope, setDimensionScope] = useState<'2d' | '2d+3d'>('2d');
  const [selectedSkillId, setSelectedSkillId] = useState<string>('');

  const librarySkills = useMemo(() => (isOpen ? listLibrarySkills() : []), [isOpen]);
  const allSkills = useMemo(() => (isOpen ? listAllSkills() : []), [isOpen]);

  useEffect(() => {
    const open = () => {
      const projSkillId = useStudioStore.getState().activeProject?.doc.tasteSkillId ?? '';
      const projDim = useStudioStore.getState().activeProject?.doc.dimensionProfile;
      setSelectedSkillId(projSkillId);
      setDimensionScope(projDim === '2d+3d' || projDim === '3d' ? '2d+3d' : '2d');
      setIsOpen(true);
    };
    window.addEventListener(OPEN_LLM_GUIDE_EVENT, open);
    return () => window.removeEventListener(OPEN_LLM_GUIDE_EVENT, open);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const selectedSkill = useMemo(
    () => allSkills.find((s) => s.id === selectedSkillId) ?? null,
    [allSkills, selectedSkillId]
  );

  const scopedGuideHref = dimensionScope === '2d' ? '/llms-full-2d.txt' : '/llms-full.txt';
  const scopedGuideFilename = dimensionScope === '2d' ? 'llms-full-2d.txt' : 'llms-full.txt';

  const effectiveStarterPrompt = useMemo(() => {
    const basePrompt = STARTER_PROMPT.replace(
      `${SITE}/llms-full.txt`,
      `${SITE}${scopedGuideHref}`
    );
    if (!selectedSkill) {
      return dimensionScope === '2d'
        ? `${basePrompt}\n\nSCOPE LOCK: 2D Only (Lightweight) — do not emit model3d or 3D camera splines.`
        : basePrompt;
    }
    return `${basePrompt}\n\n---\n${buildSkillPromptPack(selectedSkill, dimensionScope)}`;
  }, [scopedGuideHref, selectedSkill, dimensionScope]);

  const copyPrompt = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(effectiveStarterPrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }, [effectiveStarterPrompt]);

  const downloadScopedPromptPack = useCallback(() => {
    const slug = selectedSkill ? `${selectedSkill.id}-${dimensionScope}` : `m2m-scoped-${dimensionScope}`;
    const blob = new Blob([effectiveStarterPrompt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-prompt-pack.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [effectiveStarterPrompt, selectedSkill, dimensionScope]);

  if (!isOpen) return null;
  void activeProject;

  return (
    <div
      className="m2m-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Teach any AI to build your M2M film"
      data-testid="llm-guide-modal"
      onClick={() => setIsOpen(false)}
      style={{ alignItems: 'flex-start', paddingTop: 'min(6vh, 56px)', overflowY: 'auto' }}
    >
      <div
        className="m2m-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(680px, 94vw)',
          maxHeight: 'min(88vh, 860px)',
          padding: 0,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '14px',
            padding: '20px 22px 16px',
            borderBottom: '1px solid var(--m2m-border-subtle)',
          }}
        >
          <img src="/brands/m2/logo-gradient.png" alt="M2M Studio" style={{ height: '38px', width: 'auto', flexShrink: 0 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '19px', fontWeight: 800, lineHeight: 1.2 }}>
              Teach any AI to build your film{' '}
              <span className="m2m-badge m2m-mono" title="The AI guide version matches this app version. Ask your AI: what guide version are you using?">
                Guide {M2M_ENGINE_VERSION}
              </span>
            </div>
            <p style={{ margin: '6px 0 0', fontSize: '13px', lineHeight: 1.55, color: 'var(--m2m-text-secondary)' }}>
              ChatGPT, Gemini, Claude, Kimi — any AI can design a complete M2M film for you and hand back{' '}
              <strong>one JSON file</strong>. Download the guide, paste it into your AI chat, describe your film, then
              import the JSON it returns (Projects → Import). The same guide lives at{' '}
              <a href="/llms.txt" target="_blank" rel="noreferrer" style={{ color: 'var(--m2m-text-brand)' }}>
                {SITE}/llms.txt
              </a>{' '}
              so AIs and crawlers can find it from our URL alone. Every AI guide is stamped{' '}
              <strong>Guide {M2M_ENGINE_VERSION}</strong>. Ask your AI{' '}
              <em>"what guide version are you using?"</em> and compare its answer with the badge here. The{' '}
              <a href="/version.json" target="_blank" rel="noreferrer" style={{ color: 'var(--m2m-text-brand)' }}>
                version/hash manifest
              </a>{' '}
              is optional verification only, not an AI source — the current version is printed in every text guide.
            </p>
          </div>
          <button
            type="button"
            className="m2m-btn"
            aria-label="Close"
            onClick={() => setIsOpen(false)}
            style={{ flexShrink: 0, padding: '6px 8px' }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Body */}
        <div style={{ overflowY: 'auto', padding: '18px 22px 22px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Scoped Dimension Toggle + Taste Skill Pack Builder */}
          <div
            style={{
              border: '1px solid var(--m2m-border-accent)',
              borderRadius: 'var(--m2m-radius-md)',
              padding: '14px 16px',
              background: 'var(--m2m-bg-panel)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
              <span className="m2m-label" style={{ margin: 0 }}>
                AI CONTEXT SCOPE &amp; TASTE SKILL PACK
              </span>
              <div
                role="group"
                aria-label="AI Guide Dimension Scope"
                style={{
                  display: 'inline-flex',
                  padding: '2px',
                  borderRadius: 'var(--m2m-radius-sm)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  gap: '3px',
                }}
              >
                <button
                  type="button"
                  className={`m2m-btn ${dimensionScope === '2d' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
                  style={{ height: '26px', padding: '0 10px', fontSize: 'var(--m2m-font-md)' }}
                  onClick={() => setDimensionScope('2d')}
                >
                  2D Only (Lightweight)
                </button>
                <button
                  type="button"
                  className={`m2m-btn ${dimensionScope === '2d+3d' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
                  style={{ height: '26px', padding: '0 10px', fontSize: 'var(--m2m-font-md)' }}
                  onClick={() => setDimensionScope('2d+3d')}
                >
                  2D + 3D Hybrid
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <label
                htmlFor="llm-guide-skill-select"
                style={{ fontSize: '12px', fontWeight: 700, color: 'var(--m2m-text-secondary)' }}
              >
                Taste Skill:
              </label>
              <select
                id="llm-guide-skill-select"
                className="m2m-input"
                value={selectedSkillId}
                onChange={(e) => setSelectedSkillId(e.target.value)}
                style={{ flex: '1 1 220px', height: '32px', fontSize: '12px' }}
              >
                <option value="">None (Core M2M Guide Only)</option>
                {librarySkills.length > 0 && (
                  <optgroup label={`My Library (${librarySkills.length})`}>
                    {librarySkills.map((sk) => (
                      <option key={`lib-${sk.id}`} value={sk.id}>
                        ★ {sk.name} ({sk.dimensionProfile.toUpperCase()} · {sk.components.length} components)
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Built-in Taste Skills">
                  {allSkills
                    .filter((sk) => !librarySkills.some((l) => l.id === sk.id))
                    .map((sk) => (
                      <option key={sk.id} value={sk.id}>
                        {sk.name} ({sk.dimensionProfile.toUpperCase()} · {sk.components.length} components)
                      </option>
                    ))}
                </optgroup>
              </select>

              <button
                type="button"
                className="m2m-btn"
                style={{ height: '32px', padding: '0 10px', fontSize: '12px' }}
                onClick={downloadScopedPromptPack}
              >
                <Download size={13} /> Download Prompt Pack
              </button>
            </div>
          </div>

          {/* One-click complete pack */}
          <div
            style={{
              border: '1px solid var(--m2m-border-subtle)',
              borderRadius: 'var(--m2m-radius-md)',
              padding: '16px',
              background: 'var(--m2m-bg-inset)',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 320px' }}>
              <div style={{ fontSize: '14px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {dimensionScope === '2d' ? 'Lightweight 2D M2M pack' : 'Complete 2D + 3D M2M pack'}{' '}
                <span className="m2m-badge">ONE CLICK · {scopedGuideFilename}</span>
              </div>
              <div style={{ fontSize: 'var(--m2m-font-base)', lineHeight: 1.55, color: 'var(--m2m-text-secondary)', marginTop: '4px' }}>
                {dimensionScope === '2d'
                  ? 'Lean 2D-only guide without Three.js/3D overhead — ideal for editorial, SaaS UI demos, and fast LLM turns.'
                  : 'Every guide in a single .txt — full 2D + 3D spec, design rules, recipes, import guide, sample project and capability map.'}
              </div>
            </div>
            <a
              href={scopedGuideHref}
              download={scopedGuideFilename}
              className="m2m-btn m2m-btn-primary"
              style={{ flexShrink: 0, textDecoration: 'none', padding: '10px 16px', fontSize: '13px' }}
              aria-label={`Download ${scopedGuideFilename} (one file)`}
            >
              <Download size={15} /> Download {scopedGuideFilename}
            </a>
          </div>

          {/* Steps */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
            {[
              { n: '1', t: 'Give your AI the guide', d: 'Download the complete guide below (or share the llms.txt link) and paste it into any AI chat.' },
              { n: '2', t: 'Describe your film', d: 'Use the starter prompt below — topic, length, format, voice, colours, exact numbers.' },
              { n: '3', t: 'Import the JSON', d: 'Save the AI\u2019s single JSON file, then Projects → Import. Play, edit, export MP4.' },
            ].map((s) => (
              <div
                key={s.n}
                style={{
                  border: '1px solid var(--m2m-border-subtle)',
                  borderRadius: 'var(--m2m-radius-md)',
                  padding: '12px',
                  background: 'var(--m2m-bg-panel)',
                }}
              >
                <div className="m2m-badge m2m-mono" style={{ marginBottom: '8px' }}>STEP {s.n}</div>
                <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '4px' }}>{s.t}</div>
                <div style={{ fontSize: '12px', lineHeight: 1.5, color: 'var(--m2m-text-secondary)' }}>{s.d}</div>
              </div>
            ))}
          </div>

          {/* Starter prompt */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span className="m2m-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <BookOpen size={13} /> Starter prompt — paste into your AI
              </span>
              <button type="button" className="m2m-btn m2m-btn-primary" onClick={() => void copyPrompt()} style={{ padding: '6px 12px' }}>
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy prompt'}
              </button>
            </div>
            <pre
              className="m2m-mono"
              style={{
                margin: 0,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                fontSize: 'var(--m2m-font-md)',
                lineHeight: 1.6,
                padding: '12px 14px',
                borderRadius: 'var(--m2m-radius-md)',
                border: '1px solid var(--m2m-border-subtle)',
                background: 'var(--m2m-bg-inset)',
                maxHeight: '180px',
                overflowY: 'auto',
              }}
            >
              {effectiveStarterPrompt}
            </pre>
          </div>

          {/* Downloads */}
          <div>
            <span className="m2m-label" style={{ display: 'block', marginBottom: '8px' }}>
              Individual guides — plain-text .txt files
            </span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {GUIDE_FILES.map((f) => (
                <div
                  key={f.href}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '10px 12px',
                    border: '1px solid var(--m2m-border-subtle)',
                    borderRadius: 'var(--m2m-radius-md)',
                    background: 'var(--m2m-bg-panel)',
                  }}
                >
                  <span style={{ display: 'inline-flex', flexShrink: 0 }}>{iconFor(f.icon)}</span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: '13px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      {f.title}
                      {f.recommended && <span className="m2m-badge">START HERE</span>}
                      <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-sm)', fontWeight: 400, color: 'var(--m2m-text-secondary)' }}>{f.filename}</span>
                    </div>
                    <div style={{ fontSize: '12px', lineHeight: 1.5, color: 'var(--m2m-text-secondary)' }}>{f.detail}</div>
                    <a
                      href={f.href}
                      target="_blank"
                      rel="noreferrer"
                      className="m2m-mono"
                      style={{ fontSize: '11px', color: 'var(--m2m-text-brand)' }}
                    >
                      {SITE}
                      {f.href}
                    </a>
                  </div>
                  <a href={f.href} download={f.filename} className="m2m-btn" style={{ flexShrink: 0, textDecoration: 'none' }} aria-label={`Download ${f.filename}`}>
                    <Download size={13} /> Download
                  </a>
                </div>
              ))}
            </div>
            <p style={{ margin: '12px 0 0', fontSize: '12px', lineHeight: 1.55, color: 'var(--m2m-text-secondary)' }}>
              In a hurry? Start with the <strong>Core AI guide</strong> — small enough for any AI to fetch,
              and enough to build a real film. The Complete guide adds the full spec and sample project.
              When your AI returns its JSON, import it from{' '}
              <strong>Projects → Import</strong> and press play.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
