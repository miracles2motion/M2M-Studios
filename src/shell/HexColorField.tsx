import React, { useEffect, useState } from 'react';

interface HexColorFieldProps {
  label?: string;
  value: string;
  onChange: (nextHex: string) => void;
}

const HASH = String.fromCharCode(35);

export function normalizeHexInput(raw: string): string | null {
  const stripped = raw.trim().replace(/^#+/, '');
  if (/^[0-9a-fA-F]{6}$/.test(stripped)) {
    return `${HASH}${stripped.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(stripped)) {
    const expanded = stripped
      .split('')
      .map((ch) => ch + ch)
      .join('')
      .toUpperCase();
    return `${HASH}${expanded}`;
  }
  return null;
}

/**
 * Dual Swatch + Live Hex Code Input:
 * Users can paste or type any 3- or 6-character hex code (with or without `#`)
 * and see the colour update live immediately—without fighting mobile colour sliders.
 */
export const HexColorField: React.FC<HexColorFieldProps> = ({ label, value, onChange }) => {
  const [draft, setDraft] = useState(value.toUpperCase());

  useEffect(() => {
    setDraft(value.toUpperCase());
  }, [value]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraft(raw);
    const clean = raw.trim().replace(/^#+/, '');
    // Update live immediately on valid 6-char hex; expand 3-char hex on blur/enter so typing 6 chars isn't cut short!
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      onChange(`${HASH}${clean.toUpperCase()}`);
    }
  };

  const commitShortHexIfValid = () => {
    const parsed = normalizeHexInput(draft);
    if (parsed) {
      setDraft(parsed);
      if (parsed.toUpperCase() !== value.toUpperCase()) {
        onChange(parsed);
      }
    } else {
      setDraft(value.toUpperCase());
    }
  };

  return (
    <div>
      {label && <label className="m2m-label">{label}</label>}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <input
          type="color"
          value={normalizeHexInput(value) ?? value}
          onChange={(e) => {
            const next = e.target.value.toUpperCase();
            setDraft(next);
            onChange(next);
          }}
          aria-label={label ? `${label} swatch` : 'Colour swatch'}
          style={{
            width: '36px',
            height: '34px',
            padding: 0,
            border: '1px solid var(--m2m-border-strong)',
            borderRadius: 'var(--m2m-radius-sm)',
            background: 'transparent',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        />
        <input
          type="text"
          className="m2m-input m2m-mono"
          value={draft}
          maxLength={7}
          spellCheck={false}
          autoCapitalize="characters"
          placeholder="HEX code"
          aria-label={label ? `${label} hex code` : 'Hex colour code'}
          onChange={handleTextChange}
          onBlur={commitShortHexIfValid}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitShortHexIfValid();
            }
          }}
          style={{
            height: '34px',
            padding: '0 8px',
            fontSize: '12px',
            textTransform: 'uppercase',
          }}
        />
      </div>
    </div>
  );
};
