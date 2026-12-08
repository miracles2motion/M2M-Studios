import React from 'react';
import type { TasteSkillSpec } from './tasteSkillTypes';
import { pickReadableInk } from './wcagContrast';

export interface SkillArtworkPreviewProps {
  skill: TasteSkillSpec;
  mode?: 'light' | 'dark';
  height?: number;
}

/**
 * Distinct, unmistakable visual stage preview for each Taste Skill & OS Design System.
 * Renders authentic art-direction motifs (Swiss grid, kinetic baseline type, SaaS cursor demo,
 * editorial chart, sketch boil, Vox highlight cut-out, anime cel poster, daylight glass,
 * obsidian hardware, bioluminescent Sheet3D, keynote bento, or OS window) using the skill's
 * actual palette and typography pairing.
 */
export const SkillArtworkPreview: React.FC<SkillArtworkPreviewProps> = ({
  skill,
  mode,
  height = 132,
}) => {
  const activePalette =
    mode && skill.variableModes
      ? {
          surface: skill.variableModes[mode].surface,
          card: skill.variableModes[mode].card,
          ink: skill.variableModes[mode].ink,
          mutedInk: skill.variableModes[mode].mutedInk ?? skill.palette.mutedInk,
          border: skill.variableModes[mode].border ?? skill.palette.border,
          accent: skill.variableModes[mode].accent,
          secondary: skill.palette.secondary,
        }
      : skill.palette;

  const { surface, card, ink, mutedInk, border, accent, secondary } = activePalette;
  const inkOnAccent = pickReadableInk(accent, surface, ink);
  const displayFont = skill.fontPairing.display;
  const monoFont = skill.fontPairing.mono ?? 'JetBrains Mono, ui-monospace, monospace';

  const renderMotif = () => {
    switch (skill.id) {
      case 'swiss-brutalist-grid':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <rect width="320" height="140" fill={surface} />
            {/* Strict Swiss modular grid */}
            {[80, 160, 240].map((x) => (
              <line key={x} x1={x} y1="0" x2={x} y2="140" stroke={border} strokeWidth="1" />
            ))}
            {[46, 94].map((y) => (
              <line key={y} x1="0" y1={y} x2="320" y2={y} stroke={border} strokeWidth="1" />
            ))}
            {/* Accent geometric block */}
            <rect x="240" y="0" width="80" height="46" fill={accent} />
            <text x="252" y="31" fill={inkOnAccent} fontFamily={monoFont} fontSize="14" fontWeight="800">
              01
            </text>
            {/* Asymmetric stark Swiss headline */}
            <text x="14" y="36" fill={ink} fontFamily={displayFont} fontSize="22" fontWeight="900" letterSpacing="-1">
              GRID
            </text>
            <text x="14" y="84" fill={ink} fontFamily={displayFont} fontSize="26" fontWeight="900" letterSpacing="-1.2">
              SYSTEM
            </text>
            <rect x="160" y="54" width="144" height="32" fill={card} stroke={ink} strokeWidth="1.5" />
            <text x="170" y="74" fill={ink} fontFamily={monoFont} fontSize="10" fontWeight="700">
              HARD CUT · 0px RADIUS
            </text>
            <line x1="14" y1="116" x2="226" y2="116" stroke={ink} strokeWidth="2.5" />
          </svg>
        );

      case 'kinetic-typography-manifesto':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <rect width="320" height="140" fill={surface} />
            <text x="16" y="44" fill={mutedInk} fontFamily={displayFont} fontSize="34" fontWeight="900" letterSpacing="-1.8" opacity="0.35">
              SAY IT
            </text>
            <rect x="14" y="54" width="236" height="38" fill={accent} />
            <text x="22" y="83" fill={inkOnAccent} fontFamily={displayFont} fontSize="32" fontWeight="900" letterSpacing="-1.4">
              OUT LOUD.
            </text>
            <line x1="16" y1="100" x2="304" y2="100" stroke={border} strokeWidth="1" strokeDasharray="3 3" />
            <text x="16" y="124" fill={ink} fontFamily={monoFont} fontSize="10" fontWeight="700" letterSpacing="2">
              BASELINE MASK RISE · 60ms
            </text>
          </svg>
        );

      case 'tactile-saas-cursor-demo':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <rect width="320" height="140" fill={surface} />
            {/* Browser window mockup */}
            <rect x="22" y="16" width="276" height="108" rx="10" fill={card} stroke={border} strokeWidth="1.2" />
            <line x1="22" y1="38" x2="298" y2="38" stroke={border} strokeWidth="1" />
            <circle cx="36" cy="27" r="3.5" fill={accent} opacity="0.8" />
            <circle cx="48" cy="27" r="3.5" fill={secondary} opacity="0.6" />
            <circle cx="60" cy="27" r="3.5" fill={mutedInk} opacity="0.4" />
            <rect x="100" y="22" width="120" height="10" rx="5" fill={surface} />
            {/* UI content rows + CTA button */}
            <rect x="36" y="50" width="84" height="60" rx="6" fill={surface} stroke={border} strokeWidth="1" />
            <rect x="132" y="50" width="150" height="26" rx="6" fill={surface} />
            <rect x="132" y="84" width="96" height="24" rx="6" fill={accent} />
            <text x="150" y="100" fill={inkOnAccent} fontFamily={displayFont} fontSize="10" fontWeight="700">
              Deploy Live
            </text>
            {/* Click ripple + vector cursor */}
            <circle cx="212" cy="96" r="16" fill="none" stroke={accent} strokeWidth="1.5" opacity="0.45" />
            <circle cx="212" cy="96" r="9" fill="none" stroke={accent} strokeWidth="1.5" opacity="0.8" />
            <path d="M212 96 L212 118 L218 113 L223 122 L226 120 L221 111 L228 111 Z" fill={ink} stroke={surface} strokeWidth="1.2" />
            {/* Keystroke HUD pill */}
            <rect x="238" y="88" width="46" height="18" rx="5" fill={ink} />
            <text x="247" y="100" fill={surface} fontFamily={monoFont} fontSize="9.5" fontWeight="700">
              ⌘ K
            </text>
          </svg>
        );

      case 'editorial-data-storytelling':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <rect width="320" height="140" fill={surface} />
            <text x="18" y="34" fill={ink} fontFamily={displayFont} fontSize="20" fontWeight="700">
              +142.8%
            </text>
            <text x="18" y="49" fill={mutedInk} fontFamily={monoFont} fontSize="8.5">
              QUARTERLY VELOCITY INDEX
            </text>
            {/* Clean editorial bar chart */}
            {[24, 38, 32, 54, 72, 64, 92].map((h, i) => (
              <rect
                key={i}
                x={18 + i * 24}
                y={122 - h * 0.65}
                width="16"
                height={h * 0.65}
                rx="2"
                fill={i === 6 ? accent : border}
              />
            ))}
            {/* Trend sparkline */}
            <path
              d="M198 106 L220 92 L242 98 L266 68 L298 44"
              fill="none"
              stroke={accent}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="298" cy="44" r="4" fill={accent} />
            <line x1="18" y1="122" x2="302" y2="122" stroke={ink} strokeWidth="1" opacity="0.4" />
          </svg>
        );

      case 'hand-crafted-sketch-boil':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <rect width="320" height="140" fill={surface} />
            {/* Notebook margin rules */}
            {[28, 56, 84, 112].map((y) => (
              <line key={y} x1="0" y1={y} x2="320" y2={y} stroke={border} strokeWidth="1" strokeDasharray="2 4" />
            ))}
            {/* Hand-drawn wobbly card */}
            <path
              d="M28 24 Q140 19 238 25 Q244 65 236 106 Q134 111 26 104 Q21 64 28 24 Z"
              fill={card}
              stroke={ink}
              strokeWidth="2"
            />
            <text x="44" y="60" fill={ink} fontFamily={displayFont} fontSize="20" fontWeight="700">
              Hand-Drawn
            </text>
            {/* Wobbly ink accent underline */}
            <path d="M44 69 Q92 63 142 70 T210 67" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" />
            {/* Doodle star & arrow */}
            <path d="M276 34 L281 48 L296 48 L284 57 L289 71 L276 62 L263 71 L268 57 L256 48 L271 48 Z" fill={accent} opacity="0.85" />
            <path d="M254 96 Q272 86 288 104" fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" />
          </svg>
        );

      case 'vox-documentary-explainer':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <rect width="320" height="140" fill={surface} />
            {/* Archival paper cutout */}
            <rect x="20" y="18" width="154" height="102" fill={card} stroke={border} strokeWidth="1.5" transform="rotate(-2 97 69)" />
            {/* Iconic yellow/accent highlighter tape */}
            <rect x="30" y="42" width="128" height="22" fill={accent} transform="rotate(-1 94 53)" />
            <text x="36" y="58" fill={ink} fontFamily={displayFont} fontSize="13" fontWeight="900">
              EXPLAINED
            </text>
            <line x1="34" y1="78" x2="146" y2="78" stroke={mutedInk} strokeWidth="2.5" opacity="0.5" />
            <line x1="34" y1="90" x2="120" y2="90" stroke={mutedInk} strokeWidth="2.5" opacity="0.4" />
            {/* Callout arrow + archival badge */}
            <path d="M180 68 Q210 42 232 58" fill="none" stroke={ink} strokeWidth="2" strokeDasharray="4 3" />
            <polygon points="235,60 226,53 228,63" fill={ink} />
            <rect x="228" y="66" width="74" height="48" fill={ink} />
            <text x="239" y="88" fill={accent} fontFamily={monoFont} fontSize="11" fontWeight="800">
              FIG 04
            </text>
            <text x="239" y="103" fill={surface} fontFamily={monoFont} fontSize="8">
              ARCHIVE
            </text>
          </svg>
        );

      case 'anime-cel-motion-poster':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <rect width="320" height="140" fill={surface} />
            {/* Diagonal cel speed slashes */}
            <polygon points="0,0 120,0 70,140 0,140" fill={accent} opacity="0.18" />
            <polygon points="220,0 320,0 320,140 165,140" fill={secondary} opacity="0.22" />
            <line x1="185" y1="0" x2="125" y2="140" stroke={accent} strokeWidth="3" />
            {/* Bold poster frame */}
            <rect x="14" y="14" width="292" height="112" fill="none" stroke={ink} strokeWidth="3" />
            <rect x="28" y="42" width="186" height="44" fill={accent} stroke={ink} strokeWidth="2.5" transform="skewX(-10)" />
            <text x="36" y="72" fill={inkOnAccent} fontFamily={displayFont} fontSize="24" fontWeight="900" fontStyle="italic">
              IMPACT!
            </text>
            <circle cx="264" cy="70" r="24" fill={card} stroke={ink} strokeWidth="2.5" />
            <text x="250" y="75" fill={accent} fontFamily={monoFont} fontSize="13" fontWeight="900">
              12F
            </text>
          </svg>
        );

      case 'editorial-daylight-glass':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <defs>
              <radialGradient id="m2m-daylight-caustic" cx="72%" cy="32%" r="55%">
                <stop offset="0%" stopColor={accent} stopOpacity="0.45" />
                <stop offset="60%" stopColor={secondary} stopOpacity="0.18" />
                <stop offset="100%" stopColor={surface} stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="320" height="140" fill={surface} />
            <rect width="320" height="140" fill="url(#m2m-daylight-caustic)" />
            {/* Layered translucent daylight glass sheets */}
            <rect x="26" y="24" width="176" height="92" rx="16" fill={card} fillOpacity="0.72" stroke={border} strokeWidth="1.5" />
            <rect x="132" y="38" width="160" height="80" rx="16" fill={card} fillOpacity="0.82" stroke={accent} strokeWidth="1.2" />
            <circle cx="242" cy="74" r="24" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.5" />
            <circle cx="236" cy="68" r="10" fill={surface} fillOpacity="0.75" />
            <text x="42" y="58" fill={ink} fontFamily={displayFont} fontSize="16" fontWeight="700">
              Daylight
            </text>
            <text x="42" y="76" fill={mutedInk} fontFamily={monoFont} fontSize="9">
              FLUTED GLASS · 3D
            </text>
          </svg>
        );

      case 'obsidian-macro-hardware':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <defs>
              <linearGradient id="m2m-obs-rim" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={accent} />
                <stop offset="50%" stopColor={secondary} />
                <stop offset="100%" stopColor={card} />
              </linearGradient>
            </defs>
            <rect width="320" height="140" fill={surface} />
            {/* Isometric neon-rimmed hardware monolith */}
            <polygon points="160,18 242,50 160,82 78,50" fill={card} stroke="url(#m2m-obs-rim)" strokeWidth="2" />
            <polygon points="78,50 160,82 160,118 78,86" fill={surface} stroke={border} strokeWidth="1.2" />
            <polygon points="242,50 160,82 160,118 242,86" fill={card} stroke={accent} strokeWidth="1.5" />
            <line x1="160" y1="82" x2="160" y2="118" stroke={accent} strokeWidth="1.8" />
            {/* Precision mono telemetry */}
            <text x="18" y="28" fill={accent} fontFamily={monoFont} fontSize="9" fontWeight="700">
              TITANIUM · IBL
            </text>
            <text x="18" y="126" fill={mutedInk} fontFamily={monoFont} fontSize="8.5">
              RIM 1.8 · 120FPS
            </text>
          </svg>
        );

      case 'organic-bioluminescence-sheet3d':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <defs>
              <radialGradient id="m2m-bio-glow" cx="50%" cy="55%" r="55%">
                <stop offset="0%" stopColor={accent} stopOpacity="0.45" />
                <stop offset="65%" stopColor={secondary} stopOpacity="0.18" />
                <stop offset="100%" stopColor={surface} stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="320" height="140" fill={surface} />
            <rect width="320" height="140" fill="url(#m2m-bio-glow)" />
            {/* Organic Sheet3D curved petal & vein ribs */}
            <path d="M55 112 C95 22, 225 22, 265 112 C215 90, 105 90, 55 112 Z" fill={accent} fillOpacity="0.18" stroke={accent} strokeWidth="1.8" />
            <path d="M88 106 C118 36, 202 36, 232 106" fill="none" stroke={secondary} strokeWidth="1.5" />
            <path d="M122 102 C142 50, 178 50, 198 102" fill="none" stroke={accent} strokeWidth="1.2" opacity="0.85" />
            <circle cx="160" cy="52" r="5" fill={accent} />
            <circle cx="116" cy="76" r="3" fill={secondary} />
            <circle cx="204" cy="76" r="3" fill={secondary} />
          </svg>
        );

      case 'keynote-bento-hardware':
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <rect width="320" height="140" fill={surface} />
            {/* Modular keynote bento grid */}
            <rect x="16" y="16" width="102" height="108" rx="14" fill={card} stroke={border} strokeWidth="1.2" />
            <rect x="44" y="28" width="46" height="84" rx="10" fill={surface} stroke={ink} strokeWidth="2.5" />
            <rect x="58" y="34" width="18" height="4" rx="2" fill={ink} />
            <circle cx="67" cy="72" r="11" fill={accent} opacity="0.85" />
            {/* Top-right metric tile */}
            <rect x="128" y="16" width="176" height="50" rx="14" fill={accent} />
            <text x="144" y="46" fill={inkOnAccent} fontFamily={displayFont} fontSize="20" fontWeight="800">
              2.4× Faster
            </text>
            {/* Bottom-right split tiles */}
            <rect x="128" y="76" width="84" height="48" rx="12" fill={card} stroke={border} strokeWidth="1.2" />
            <text x="142" y="105" fill={ink} fontFamily={monoFont} fontSize="11" fontWeight="700">
              BENTO
            </text>
            <rect x="220" y="76" width="84" height="48" rx="12" fill={card} stroke={border} strokeWidth="1.2" />
            <circle cx="262" cy="100" r="12" fill={secondary} opacity="0.8" />
          </svg>
        );

      default:
        // Custom / Imported OS Design Systems (e.g. Windows 11 Fluent, iOS, Meta)
        return (
          <svg viewBox="0 0 320 140" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
            <rect width="320" height="140" fill={surface} />
            <rect x="18" y="16" width="284" height="108" rx="10" fill={card} stroke={border} strokeWidth="1.2" />
            <rect x="32" y="30" width="120" height="12" rx="4" fill={ink} opacity="0.85" />
            <rect x="32" y="48" width="180" height="7" rx="3.5" fill={mutedInk} opacity="0.45" />
            <rect x="32" y="70" width="90" height="26" rx="6" fill={accent} />
            <rect x="132" y="70" width="154" height="40" rx="6" fill={surface} stroke={border} strokeWidth="1" />
            <text x="48" y="87" fill={inkOnAccent} fontFamily={displayFont} fontSize="10" fontWeight="700">
              Primary
            </text>
          </svg>
        );
    }
  };

  return (
    <div
      data-testid={`skill-artwork-preview-${skill.id}`}
      style={{
        position: 'relative',
        width: '100%',
        height: `${height}px`,
        borderRadius: 'var(--m2m-radius-sm)',
        overflow: 'hidden',
        border: `1px solid ${border}`,
        background: surface,
      }}
    >
      {renderMotif()}
      {/* Palette swatches strip in bottom-right */}
      <div
        style={{
          position: 'absolute',
          right: '8px',
          bottom: '8px',
          display: 'flex',
          gap: '4px',
          padding: '3px 5px',
          borderRadius: '999px',
          background: surface,
          border: `1px solid ${border}`,
        }}
      >
        {[surface, card, accent, secondary, ink].map((swatch, idx) => (
          <span
            key={idx}
            style={{
              width: '9px',
              height: '9px',
              borderRadius: '999px',
              background: swatch,
              border: `1px solid ${border}`,
              display: 'inline-block',
            }}
          />
        ))}
      </div>
    </div>
  );
};
