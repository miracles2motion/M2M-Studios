export interface PartialJsonResult<T = unknown> {
  ok: boolean;
  value?: T;
  isComplete: boolean;
}

function extractJsonCandidate(raw: string): string {
  let text = raw.trim();
  if (!text) return '';

  // Handle fenced code blocks (closed or unclosed ```json ... ```)
  const fenceStart = text.match(/```(?:json|jsonc)?\s*\r?\n?/i);
  if (fenceStart && fenceStart.index !== undefined) {
    const afterFence = text.slice(fenceStart.index + fenceStart[0].length);
    const fenceEnd = afterFence.lastIndexOf('```');
    text = (fenceEnd >= 0 ? afterFence.slice(0, fenceEnd) : afterFence).trim();
  }

  // Strip leading prose before the first `{` or `[`
  const objIdx = text.indexOf('{');
  const arrIdx = text.indexOf('[');
  let startIdx = -1;
  if (objIdx >= 0 && arrIdx >= 0) {
    startIdx = Math.min(objIdx, arrIdx);
  } else if (objIdx >= 0) {
    startIdx = objIdx;
  } else if (arrIdx >= 0) {
    startIdx = arrIdx;
  }

  if (startIdx < 0) return '';
  return text.slice(startIdx);
}

function repairTruncatedJson(input: string): string {
  const stack: Array<'{' | '['> = [];
  let inString = false;
  let escaped = false;
  let out = '';

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
        out += ch;
      } else if (ch === '\\') {
        escaped = true;
        out += ch;
      } else if (ch === '"') {
        inString = false;
        out += ch;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
      out += ch;
    } else if (ch === '}') {
      if (stack.length > 0 && stack[stack.length - 1] === '{') {
        stack.pop();
        out += ch;
      }
    } else if (ch === ']') {
      if (stack.length > 0 && stack[stack.length - 1] === '[') {
        stack.pop();
        out += ch;
      }
    } else {
      out += ch;
    }
  }

  // Close an unterminated string safely (stripping trailing dangling backslash or partial \uXXXX)
  if (inString) {
    if (escaped) {
      out = out.slice(0, -1);
    } else {
      out = out.replace(/\\u[0-9a-fA-F]{0,3}$/, '');
    }
    out += '"';
  }

  // Iteratively strip trailing incomplete tokens outside strings
  let trimmed = out.trimEnd();
  for (let pass = 0; pass < 6; pass++) {
    const before = trimmed;

    // Remove trailing comma
    trimmed = trimmed.replace(/,\s*$/, '');

    // Remove dangling `"key":` with no value after colon
    trimmed = trimmed.replace(/,?\s*"(?:[^"\\]|\\.)*"\s*:\s*$/, '');

    // Remove dangling standalone `"key"` inside an object with no colon
    if (stack.length > 0 && stack[stack.length - 1] === '{') {
      trimmed = trimmed.replace(/([{,]\s*)"(?:[^"\\]|\\.)*"\s*$/, '$1');
      trimmed = trimmed.replace(/,\s*$/, '');
    }

    // Complete or remove partial primitives / numbers at the tail
    if (/(?:[:[,]\s*)(?:tru|tr|t)$/.test(trimmed)) {
      trimmed = trimmed.replace(/(tru|tr|t)$/, 'true');
    } else if (/(?:[:[,]\s*)(?:fals|fal|fa|f)$/.test(trimmed)) {
      trimmed = trimmed.replace(/(fals|fal|fa|f)$/, 'false');
    } else if (/(?:[:[,]\s*)(?:nul|nu|n)$/.test(trimmed)) {
      trimmed = trimmed.replace(/(nul|nu|n)$/, 'null');
    } else if (/(?:[:[,]\s*)-?\d*(?:\.|[eE][+-]?)$/.test(trimmed)) {
      trimmed = trimmed.replace(/(?:\.|[eE][+-]?)$/, '');
      if (/(?:[:[,]\s*)-$/.test(trimmed)) {
        trimmed = trimmed.replace(/-$/, '0');
      }
    } else if (/(?:[:[,]\s*)-$/.test(trimmed)) {
      trimmed = trimmed.replace(/-$/, '0');
    }

    trimmed = trimmed.trimEnd();
    if (trimmed === before) break;
  }

  // Close remaining open containers in LIFO order
  for (let i = stack.length - 1; i >= 0; i--) {
    trimmed += stack[i] === '{' ? '}' : ']';
  }

  return trimmed;
}

/**
 * Progressive partial JSON parser for live streamed responses.
 * Safely handles fenced markdown blocks, leading prose, unterminated strings,
 * dangling commas/colons/property keys, and unclosed braces/brackets without throwing.
 */
export function parsePartialJson<T = unknown>(raw: string): PartialJsonResult<T> {
  const candidate = extractJsonCandidate(raw);
  if (!candidate) {
    return { ok: false, isComplete: false };
  }

  try {
    const value = JSON.parse(candidate) as T;
    return { ok: true, value, isComplete: true };
  } catch {
    // Fall through to progressive repair
  }

  try {
    const repaired = repairTruncatedJson(candidate);
    const value = JSON.parse(repaired) as T;
    return { ok: true, value, isComplete: false };
  } catch {
    return { ok: false, isComplete: false };
  }
}
