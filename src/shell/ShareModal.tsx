import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Mail, Share2, X } from 'lucide-react';

export interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  url: string;
  modeLabel?: string;
}

export function buildShareTargetUrls(title: string, url: string) {
  const text = `Watch "${title}" made with M2M Studio`;
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(text);
  return {
    x: `https://twitter.com/intent/tweet?text=${t}&url=${u}`,
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`,
    telegram: `https://t.me/share/url?url=${u}&text=${t}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
    email: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${text}\n\n${url}`)}`,
  };
}

export const ShareModal: React.FC<ShareModalProps> = ({ isOpen, onClose, title, url, modeLabel }) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const targets = buildShareTargetUrls(title, url);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({ title, text: `Watch "${title}" on M2M Studio`, url });
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share Project"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 130,
        background: 'var(--m2m-overlay-backdrop)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        className="m2m-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(92vw, 440px)',
          padding: '18px',
          background: 'var(--m2m-bg-panel)',
          border: '1px solid var(--m2m-border-strong)',
          boxShadow: 'var(--m2m-shadow-lg)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <Share2 size={16} />
            <strong style={{ fontSize: '14px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Share &ldquo;{title}&rdquo;
            </strong>
          </div>
          <button type="button" className="m2m-btn m2m-btn-ghost" onClick={onClose} aria-label="Close Share Dialog" style={{ padding: '4px' }}>
            <X size={16} />
          </button>
        </div>

        {modeLabel && (
          <span className="m2m-badge m2m-mono" style={{ alignSelf: 'flex-start', fontSize: 'var(--m2m-font-sm)' }}>
            {modeLabel}
          </span>
        )}

        {url.length > 32000 && (
          <div style={{ fontSize: '11px', color: 'var(--m2m-warn)', lineHeight: 1.4 }}>
            This link embeds uploaded media ({Math.round(url.length / 1024)} KB). Some chat apps truncate very long URLs; use hosted HTTPS media URLs or configure Cloudflare Share in Settings for short links.
          </div>
        )}

        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            type="text"
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className="m2m-input m2m-mono"
            style={{ flex: 1, fontSize: 'var(--m2m-font-md)', padding: '7px 10px' }}
          />
          <button type="button" className="m2m-btn m2m-btn-primary" onClick={() => void handleCopy()} style={{ whiteSpace: 'nowrap' }}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied!' : 'Copy'}
          </button>
        </div>

        <div>
          <div style={{ fontSize: 'var(--m2m-font-md)', color: 'var(--m2m-text-secondary)', marginBottom: '8px', fontWeight: 600 }}>
            Share to
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
            <a className="m2m-btn" href={targets.whatsapp} target="_blank" rel="noopener noreferrer" style={{ justifyContent: 'center', textDecoration: 'none' }}>
              WhatsApp
            </a>
            <a className="m2m-btn" href={targets.telegram} target="_blank" rel="noopener noreferrer" style={{ justifyContent: 'center', textDecoration: 'none' }}>
              Telegram
            </a>
            <a className="m2m-btn" href={targets.x} target="_blank" rel="noopener noreferrer" style={{ justifyContent: 'center', textDecoration: 'none' }}>
              X / Twitter
            </a>
            <a className="m2m-btn" href={targets.linkedin} target="_blank" rel="noopener noreferrer" style={{ justifyContent: 'center', textDecoration: 'none' }}>
              LinkedIn
            </a>
            <a className="m2m-btn" href={targets.email} style={{ justifyContent: 'center', textDecoration: 'none' }}>
              <Mail size={13} /> Email
            </a>
            <a className="m2m-btn" href={url} target="_blank" rel="noopener noreferrer" style={{ justifyContent: 'center', textDecoration: 'none' }}>
              <ExternalLink size={13} /> Preview
            </a>
          </div>
        </div>

        {canNativeShare && (
          <button type="button" className="m2m-btn" onClick={() => void handleNativeShare()} style={{ width: '100%', justifyContent: 'center' }}>
            <Share2 size={14} /> Share via Device Sheet...
          </button>
        )}
      </div>
    </div>
  );
};
