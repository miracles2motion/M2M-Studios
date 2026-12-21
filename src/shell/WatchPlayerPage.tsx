import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { getProject, saveProject } from '../persist/db';
import { decodeCompressedShareToken, fetchSharedDocByShortId } from '../persist/shareService';
import { LiveStageShowcasePlayer } from '../stage/LiveStageShowcasePlayer';
import { motionDocSchema, normalizeMotionDoc, projectRecordSchema, type MotionDoc } from '../types/motionDoc';
import { BrandLogo } from './LlmGuideModal';

export function encodeShareDoc(doc: MotionDoc): string {
  const json = JSON.stringify(doc);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShareDoc(token: string): MotionDoc | null {
  try {
    const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((token.length + 3) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const json = new TextDecoder().decode(bytes);
    return normalizeMotionDoc(motionDocSchema.parse(JSON.parse(json)));
  } catch {
    return null;
  }
}

export const WatchPlayerPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<MotionDoc | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing'>('loading');

  useEffect(() => {
    let cancelled = false;
    const encoded = searchParams.get('doc');
    if (encoded) {
      const parsed = decodeShareDoc(encoded);
      if (parsed) {
        setDoc(parsed);
        setStatus('ready');
        return;
      }
    }
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    if (hash.startsWith('#z=')) {
      const token = decodeURIComponent(hash.slice(3));
      void decodeCompressedShareToken(token).then((parsed) => {
        if (cancelled) return;
        if (parsed) {
          setDoc(parsed);
          setStatus('ready');
        } else {
          setStatus('missing');
        }
      });
      return () => { cancelled = true; };
    }
    if (id && id.startsWith('s-')) {
      const shortId = id.slice(2);
      void fetchSharedDocByShortId(shortId).then((parsed) => {
        if (cancelled) return;
        if (parsed) {
          setDoc(parsed);
          setStatus('ready');
        } else {
          setStatus('missing');
        }
      });
      return () => { cancelled = true; };
    }
    // v0.14.0 (G1): the template registry is an async chunk — never entry JS.
    void (async () => {
      const { STARTER_TEMPLATES } = await import('../data/starterProjects');
      if (cancelled) return;
      const tpl = STARTER_TEMPLATES.find((t) => t.id === id);
      if (tpl) {
        setDoc(tpl.doc);
        setStatus('ready');
        return;
      }
      if (!id) {
        setStatus('missing');
        return;
      }
      const proj = await getProject(id);
      if (cancelled) return;
      if (proj?.doc) {
        setDoc(proj.doc);
        setStatus('ready');
      } else {
        setStatus('missing');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, searchParams]);

  const handleOpenInStudio = async () => {
    if (!doc) return;
    const { STARTER_TEMPLATES } = await import('../data/starterProjects');
    if (id && !id.startsWith('s-') && id !== 'shared' && !STARTER_TEMPLATES.some((t) => t.id === id)) {
      const existing = await getProject(id);
      if (existing) {
        navigate(`/studio/${id}`);
        return;
      }
    }
    const newId = `remix-${Date.now().toString(36)}`;
    await saveProject(
      projectRecordSchema.parse({
        id: newId,
        doc: { ...doc, locks: {} },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    );
    navigate(`/studio/${newId}`);
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'var(--m2m-cinema-mat)',
        color: 'var(--m2m-text-primary)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <header
        style={{
          height: '52px',
          padding: '0 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          background: 'var(--m2m-bg)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <BrandLogo alt="M2M Studio" style={{ height: '20px' }} />
          <strong style={{ fontSize: '14px' }}>{doc?.title ?? 'M2M Watch Player'}</strong>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => navigate('/projects')}>
            <ArrowLeft size={14} /> Gallery
          </button>
          {doc && (
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              onClick={() => void handleOpenInStudio()}
            >
              <Sparkles size={14} /> Open in Studio
            </button>
          )}
        </div>
      </header>

      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
        {status === 'loading' && (
          <p style={{ color: 'var(--m2m-text-secondary)' }}>Loading film...</p>
        )}
        {status === 'missing' && (
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h2 style={{ margin: 0 }}>Film not found</h2>
            <p style={{ margin: 0, color: 'var(--m2m-text-secondary)' }}>
              This watch link does not include an embedded film payload or local project.
            </p>
            <div>
              <button type="button" className="m2m-btn m2m-btn-primary" onClick={() => navigate('/')}>
                Create a Film in M2M Studio
              </button>
            </div>
          </div>
        )}
        {status === 'ready' && doc && (
          <div style={{ width: '100%', maxWidth: '1040px' }}>
            <LiveStageShowcasePlayer
              doc={doc}
              enableWebGl3D
              autoPlay
              onOpenInStudio={() => void handleOpenInStudio()}
            />
          </div>
        )}
      </main>
    </div>
  );
};
