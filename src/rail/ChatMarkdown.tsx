import React from 'react';

interface ChatMarkdownProps {
  text: string;
  isUser?: boolean;
}

/**
 * Parses inline Markdown (`code`, **bold**, *italic*, ~underline~) cleanly into React nodes,
 * stripping stray/unmatched asterisks so chat bubbles NEVER display ugly raw `*` or `**` clutter.
 */
export function renderInlineChatMarkdown(raw: string): React.ReactNode[] {
  // Clean up any trailing unmatched `**` while tokens are mid-stream
  let cleaned = raw;
  const doubleCount = (cleaned.match(/\*\*/g) ?? []).length;
  if (doubleCount % 2 === 1) {
    const lastIdx = cleaned.lastIndexOf('**');
    cleaned = cleaned.slice(0, lastIdx) + cleaned.slice(lastIdx + 2);
  }

  const nodes: React.ReactNode[] = [];
  // Match inline `code`, **bold**, __bold__, *italic*, or ~underline/strike~
  const tokenRe = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|~~[^~\n]+~~)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  const pushPlain = (segment: string) => {
    if (!segment) return;
    // Strip isolated formatting asterisks while preserving multiplication like `4 * 3`
    const sanitized = segment.replace(/(^|\s)\*+(\S)/g, '$1$2').replace(/(\S)\*+(\s|$|[.,!?:;])/g, '$1$2');
    if (sanitized) {
      nodes.push(<React.Fragment key={`txt_${keyIdx++}`}>{sanitized}</React.Fragment>);
    }
  };

  while ((match = tokenRe.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      pushPlain(cleaned.slice(lastIndex, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('`') && tok.endsWith('`')) {
      nodes.push(
        <code
          key={`code_${keyIdx++}`}
          style={{
            fontFamily: 'var(--m2m-font-mono)',
            fontSize: '11.5px',
            padding: '1px 5px',
            borderRadius: 'var(--m2m-radius-xs)',
            background: 'var(--m2m-bg-inset)',
            border: '1px solid var(--m2m-border-subtle)',
            color: 'var(--m2m-text-brand)',
          }}
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if ((tok.startsWith('**') && tok.endsWith('**')) || (tok.startsWith('__') && tok.endsWith('__'))) {
      nodes.push(
        <strong
          key={`b_${keyIdx++}`}
          style={{
            fontWeight: 700,
            color: 'var(--m2m-text-primary)',
          }}
        >
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (tok.startsWith('~~') && tok.endsWith('~~')) {
      nodes.push(
        <span
          key={`s_${keyIdx++}`}
          style={{
            textDecoration: 'line-through',
            color: 'var(--m2m-text-muted)',
          }}
        >
          {tok.slice(2, -2)}
        </span>
      );
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      nodes.push(
        <em
          key={`i_${keyIdx++}`}
          style={{
            fontStyle: 'italic',
            fontWeight: 600,
            color: 'var(--m2m-text-primary)',
          }}
        >
          {tok.slice(1, -1)}
        </em>
      );
    }
    lastIndex = match.index + tok.length;
  }

  if (lastIndex < cleaned.length) {
    pushPlain(cleaned.slice(lastIndex));
  }

  return nodes;
}

/**
 * Clean Studio Markdown Renderer for AI Co-Director & User Chat Bubbles:
 *  - Headings (`#`, `##`, `###`)
 *  - Horizontal rules (`---`, `***`)
 *  - Bullet & numbered/range lists (`- `, `* `, `1. `, `1–3: `)
 *  - Stage apply receipt pills (`✓ Applied to stage ...`)
 *  - Inline `code`, **bold**, and *italic* with zero raw asterisk clutter
 */
export const ChatMarkdown: React.FC<ChatMarkdownProps> = ({ text }) => {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;

  const lines = normalized.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ bullet: string; content: string }> = [];
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    const currentItems = listItems;
    listItems = [];
    blocks.push(
      <div
        key={`list_${blockKey++}`}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
          margin: '2px 0',
        }}
      >
        {currentItems.map((item, idx) => (
          <div
            key={idx}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '7px',
              lineHeight: 1.46,
            }}
          >
            <span
              className="m2m-mono"
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--m2m-text-brand)',
                flexShrink: 0,
                marginTop: '1px',
              }}
            >
              {item.bullet}
            </span>
            <span style={{ flex: 1 }}>{renderInlineChatMarkdown(item.content)}</span>
          </div>
        ))}
      </div>
    );
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    // Horizontal rule (`---`, `***`, `___`)
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushList();
      blocks.push(
        <hr
          key={`hr_${blockKey++}`}
          style={{
            border: 'none',
            borderTop: '1px solid var(--m2m-border-subtle)',
            margin: '4px 0',
          }}
        />
      );
      continue;
    }

    // Stage commit receipt line (`✓ Applied to stage ...`)
    if (trimmed.startsWith('✓ ')) {
      flushList();
      blocks.push(
        <div
          key={`rcpt_${blockKey++}`}
          className="m2m-mono"
          style={{
            marginTop: '2px',
            padding: '4px 8px',
            borderRadius: 'var(--m2m-radius-sm)',
            background: 'var(--m2m-bg-inset)',
            border: '1px solid var(--m2m-border-subtle)',
            color: 'var(--m2m-ok)',
            fontSize: '10.5px',
            fontWeight: 600,
          }}
        >
          {trimmed}
        </div>
      );
      continue;
    }

    // Markdown Heading (`#`, `##`, `###`)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      blocks.push(
        <div
          key={`h_${blockKey++}`}
          style={{
            fontSize: level <= 2 ? '13px' : '12.5px',
            fontWeight: 700,
            color: 'var(--m2m-text-primary)',
            marginTop: blocks.length > 0 ? '4px' : 0,
          }}
        >
          {renderInlineChatMarkdown(headingMatch[2])}
        </div>
      );
      continue;
    }

    // Unordered list (`- item`, `* item`, `• item`)
    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      listItems.push({ bullet: '•', content: ulMatch[1] });
      continue;
    }

    // Ordered or range list (`1. item`, `1) item`, `1–3: item`, `14-16: item`)
    const olMatch = trimmed.match(/^(\d+(?:[–-]\d+)?[.):])\s+(.+)$/);
    if (olMatch) {
      listItems.push({ bullet: olMatch[1], content: olMatch[2] });
      continue;
    }

    flushList();
    blocks.push(
      <p
        key={`p_${blockKey++}`}
        style={{
          margin: 0,
          lineHeight: 1.48,
        }}
      >
        {renderInlineChatMarkdown(trimmed)}
      </p>
    );
  }

  flushList();

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '7px',
      }}
    >
      {blocks}
    </div>
  );
};
