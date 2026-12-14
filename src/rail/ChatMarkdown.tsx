import React from 'react';
import { readMarkdownFences } from '../ai/markdownFences';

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
            fontSize: 'var(--m2m-font-md)',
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

function parsePipeRowCells(line: string): string[] {
  let inner = line.trim();
  if (inner.startsWith('|')) inner = inner.slice(1);
  if (inner.endsWith('|')) inner = inner.slice(0, -1);
  return inner.split('|').map((c) => c.trim());
}

function isMarkdownTableSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = parsePipeRowCells(trimmed);
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function isLikelyMarkdownTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith('|') && (trimmed.match(/\|/g) ?? []).length >= 2;
}

/**
 * Clean Studio Markdown Renderer for AI Co-Director & User Chat Bubbles:
 *  - Headings (`#`, `##`, `###`)
 *  - GFM Pipe Tables (`| Col A | Col B |\n|---|---|`) -> Styled Studio UI Tables
 *  - Horizontal rules (`---`, `***`)
 *  - Bullet & numbered/range lists (`- `, `* `, `1. `, `1–3: `)
 *  - Stage apply receipt pills (`✓ Applied to stage ...`)
 *  - Inline `code`, **bold**, and *italic* with zero raw asterisk clutter
 */
export const ChatMarkdown: React.FC<ChatMarkdownProps> = ({ text }) => {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;

  const lines = normalized.split('\n');
  const fenceStarts = new Map<number, { endLine: number; tag: string; code: string }>();
  for (const fence of readMarkdownFences(normalized)) {
    const startLine = normalized.slice(0, fence.start).split('\n').length - 1;
    const endLine = normalized.slice(0, fence.end).split('\n').length - 1;
    fenceStarts.set(startLine, { endLine, tag: fence.tag, code: fence.code.replace(/^\n|\n$/g, '') });
  }
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ bullet: string; content: string }> = [];
  let tableLines: string[] = [];
  let blockKey = 0;

  const flushTable = () => {
    if (tableLines.length === 0) return;
    const rawRows = tableLines;
    tableLines = [];

    // Need at least 2 rows (or 1 header + separator) to treat as a structured table
    if (rawRows.length < 2) {
      blocks.push(
        <p key={`p_${blockKey++}`} style={{ margin: 0, lineHeight: 1.48 }}>
          {renderInlineChatMarkdown(rawRows[0])}
        </p>
      );
      return;
    }

    const sepIdx = rawRows.findIndex((r) => isMarkdownTableSeparatorRow(r));
    const headerCells = parsePipeRowCells(rawRows[0]);
    const alignments: Array<'left' | 'center' | 'right'> =
      sepIdx >= 0
        ? parsePipeRowCells(rawRows[sepIdx]).map((c) => {
            if (c.startsWith(':') && c.endsWith(':')) return 'center';
            if (c.endsWith(':')) return 'right';
            return 'left';
          })
        : headerCells.map(() => 'left');

    const bodyRawRows = rawRows.filter((_, idx) => idx !== 0 && idx !== sepIdx);
    const colCount = Math.max(
      headerCells.length,
      ...bodyRawRows.map((r) => parsePipeRowCells(r).length)
    );

    blocks.push(
      <div
        key={`tbl_${blockKey++}`}
        style={{
          width: '100%',
          overflowX: 'auto',
          margin: '4px 0',
          borderRadius: 'var(--m2m-radius-sm)',
          border: '1px solid var(--m2m-border-default)',
          background: 'var(--m2m-bg-elevated)',
        }}
      >
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: 'var(--m2m-font-md)',
            lineHeight: 1.42,
          }}
        >
          <thead>
            <tr
              style={{
                background: 'var(--m2m-bg-inset)',
                borderBottom: '1px solid var(--m2m-border-default)',
              }}
            >
              {Array.from({ length: colCount }).map((_, cIdx) => (
                <th
                  key={`th_${cIdx}`}
                  style={{
                    padding: '6px 9px',
                    textAlign: alignments[cIdx] ?? 'left',
                    fontWeight: 700,
                    fontSize: '11px',
                    color: 'var(--m2m-text-primary)',
                    borderRight:
                      cIdx < colCount - 1 ? '1px solid var(--m2m-border-subtle)' : undefined,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {renderInlineChatMarkdown(headerCells[cIdx] ?? '')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {bodyRawRows.map((rowStr, rIdx) => {
              const cells = parsePipeRowCells(rowStr);
              return (
                <tr
                  key={`tr_${rIdx}`}
                  style={{
                    background: rIdx % 2 === 1 ? 'var(--m2m-bg-inset)' : 'transparent',
                    borderTop: rIdx > 0 ? '1px solid var(--m2m-border-subtle)' : undefined,
                  }}
                >
                  {Array.from({ length: colCount }).map((_, cIdx) => (
                    <td
                      key={`td_${rIdx}_${cIdx}`}
                      style={{
                        padding: '6px 9px',
                        textAlign: alignments[cIdx] ?? 'left',
                        color: 'var(--m2m-text-secondary)',
                        verticalAlign: 'top',
                        borderRight:
                          cIdx < colCount - 1 ? '1px solid var(--m2m-border-subtle)' : undefined,
                      }}
                    >
                      {renderInlineChatMarkdown(cells[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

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

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const rawLine = lines[lineIndex];
    const trimmed = rawLine.trim();
    const fence = fenceStarts.get(lineIndex);
    if (fence) {
      flushTable(); flushList();
      blocks.push(<pre key={`fence_${blockKey++}`} style={{ margin: '4px 0', padding: '8px 10px', overflowX: 'auto', whiteSpace: 'pre-wrap', border: '1px solid var(--m2m-border-subtle)', borderRadius: 'var(--m2m-radius-sm)', background: 'var(--m2m-bg-inset)' }}><code className={fence.tag ? `language-${fence.tag}` : undefined} style={{ fontFamily: 'var(--m2m-font-mono)', fontSize: 'var(--m2m-font-md)' }}>{fence.code}</code></pre>);
      lineIndex = fence.endLine;
      continue;
    }

    if (!trimmed) {
      flushTable();
      flushList();
      continue;
    }

    // Markdown pipe table row (`| Col 1 | Col 2 |` or `| --- | --- |`)
    if (isLikelyMarkdownTableRow(trimmed) || (tableLines.length > 0 && isMarkdownTableSeparatorRow(trimmed))) {
      flushList();
      tableLines.push(trimmed);
      continue;
    }

    flushTable();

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
            fontSize: 'var(--m2m-font-sm)',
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

  flushTable();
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
