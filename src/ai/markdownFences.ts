export interface MarkdownFence { tag: string; code: string; start: number; end: number; closed: boolean }

/** Line-anchored CommonMark fences; a closing marker can never open a new block. */
export function readMarkdownFences(text: string): MarkdownFence[] {
  const fences: MarkdownFence[] = [];
  let open: { marker: string; tag: string; start: number; contentStart: number } | undefined;
  const marker = /^[ \t]{0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/gm;
  for (const match of text.matchAll(marker)) {
    const start = match.index!;
    const run = match[1];
    const tail = match[2].trim();
    if (open) {
      if (run[0] === open.marker[0] && run.length >= open.marker.length && !tail) {
        fences.push({ tag: open.tag, code: text.slice(open.contentStart, start), start: open.start, end: start + match[0].length, closed: true });
        open = undefined;
      }
      continue;
    }
    // F10 (v0.14.05): models emit `js,` / `js /` / `ts;` as the fence tag —
    // trailing punctuation after the language token must not drop the fence.
    if (tail && !/^[\w-]+[,;.]*\s*(?:.*)?$/.test(tail)) continue;
    if (run[0] === '`' && tail.includes('`')) continue;
    open = { marker: run, tag: tail.split(/\s+/)[0] ?? '', start, contentStart: start + match[0].length };
  }
  if (open) fences.push({ tag: open.tag, code: text.slice(open.contentStart), start: open.start, end: text.length, closed: false });
  return fences;
}

/** Keep offsets and newlines while hiding fenced content from assignment searches. */
export function maskMarkdownFences(text: string, fences = readMarkdownFences(text)): string {
  return fences.reduceRight((value, fence) => value.slice(0, fence.start) + value.slice(fence.start, fence.end).replace(/[^\r\n]/g, ' ') + value.slice(fence.end), text);
}
