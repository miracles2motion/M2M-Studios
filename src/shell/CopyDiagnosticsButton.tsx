import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** Clipboard fallback for insecure previews and mobile browsers without clipboard permission. */
export async function copyDiagnosticsText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return; } catch { /* fall through to selectable textarea */ }
  }
  if (typeof document === 'undefined') throw new Error('Clipboard is unavailable.');
  const field = document.createElement('textarea');
  field.value = text; field.setAttribute('readonly', ''); field.style.position = 'fixed'; field.style.opacity = '0'; field.style.left = '-9999px';
  document.body.appendChild(field); field.select(); field.setSelectionRange(0, field.value.length);
  try { if (!document.execCommand('copy')) throw new Error('Clipboard is unavailable.'); } finally { field.remove(); }
}

export const CopyDiagnosticsButton: React.FC<{ text: string; label?: string }> = ({ text, label = 'Copy diagnostics' }) => {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  return <button type="button" className="m2m-btn" aria-label={label} title="Copy the exact import error and diagnostics to send to your builder" onClick={() => { void copyDiagnosticsText(text).then(() => setStatus('copied')).catch(() => setStatus('failed')); }}>{status === 'copied' ? <Check size={13} /> : <Copy size={13} />}{status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy unavailable' : label}</button>;
};
