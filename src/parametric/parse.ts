/**
 * v0.14.1 (Wave 2 / spec 2.1): ParametricScript3D pipe-DSL parser.
 *
 * Recursive-descent over a per-logical-line token stream. Logical lines merge
 * bracket continuations and leading-`|` pipe continuations, so Bob-style
 * multi-line pipelines parse as one statement. Errors carry line + column and
 * recovery skips to the next logical line (multiple errors reported).
 *
 * Grammar (precedence low -> high):
 *   ternary   := or ('if' or 'else' ternary)?
 *   or        := and ('or' and)*
 *   and       := not ('and' not)*
 *   not       := 'not' not | cmp
 *   cmp       := add (('<'|'>'|'<='|'>='|'=='|'!=') add)?
 *   add       := mul (('+'|'-') mul)*
 *   mul       := unary (('*'|'/'|'%') unary)*
 *   unary     := '-' unary | power
 *   power     := postfix ('**' unary)?
 *   postfix   := primary ('(' args ')')*
 *   primary   := num | str | bool | name | '(' expr (',' expr)* ')' | '[' list/comprehension ']'
 *   pipe      := statement-level expr with ('|' call)+ chains folded as calls
 */

import type {
  CallArg,
  Expr,
  ParseError,
  ParseResult,
  ParamDef,
  Pos,
  Stmt,
} from './ast';

interface Token {
  type: 'num' | 'str' | 'name' | 'op';
  /** Raw text for names/ops; numeric value for nums; decoded value for strs. */
  value: string | number;
  line: number;
  col: number;
  /** Unit suffix folded into `value` for nums (else null). */
  unit: string | null;
}

const LENGTH_UNITS: Record<string, number> = { mm: 0.001, cm: 0.01, dm: 0.1, m: 1 };
const ANGLE_UNITS: Record<string, number> = { deg: 1, rad: 180 / Math.PI };

class ParseFault extends Error {
  constructor(
    message: string,
    readonly line: number,
    readonly col: number
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Logical lines: strip comments, merge bracket / leading-`|` continuations.
// ---------------------------------------------------------------------------

function stripComment(raw: string): string {
  let inStr: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === inStr) inStr = null;
    } else if (c === '"' || c === "'") {
      inStr = c;
    } else if (c === '#') {
      return raw.slice(0, i);
    }
  }
  return raw;
}

function bracketDepth(text: string): number {
  let depth = 0;
  let inStr: '"' | "'" | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === inStr) inStr = null;
    } else if (c === '"' || c === "'") {
      inStr = c;
    } else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
  }
  return depth;
}

function logicalLines(src: string): { text: string; line: number }[] {
  const raw = src.split('\n');
  const out: { text: string; line: number }[] = [];
  let i = 0;
  while (i < raw.length) {
    const startLine = i + 1;
    let text = stripComment(raw[i]);
    i++;
    let depth = bracketDepth(text);
    // Continue while brackets are open or the next non-empty line pipes.
    for (;;) {
      if (depth > 0 && i < raw.length) {
        const next = stripComment(raw[i]);
        i++;
        depth += bracketDepth(next);
        text += ' ' + next.trim();
        continue;
      }
      // leading-`|` continuation (Bob pipelines wrap after `= expr`)
      let j = i;
      while (j < raw.length && stripComment(raw[j]).trim() === '') j++;
      if (j < raw.length) {
        const peek = stripComment(raw[j]).trim();
        if (peek.startsWith('|')) {
          const next = peek;
          i = j + 1;
          text += ' ' + next;
          continue;
        }
      }
      break;
    }
    if (text.trim().length > 0) out.push({ text, line: startLine });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

function tokenize(text: string, line: number): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const col = () => i + 1;
  const fail = (msg: string): never => {
    throw new ParseFault(msg, line, col());
  };
  while (i < text.length) {
    const c = text[i];
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    // strings
    if (c === '"' || c === "'") {
      const quote = c;
      let j = i + 1;
      let out = '';
      while (j < text.length && text[j] !== quote) {
        if (text[j] === '\\' && j + 1 < text.length) {
          const esc = text[j + 1];
          out += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
          j += 2;
        } else {
          out += text[j];
          j++;
        }
      }
      if (j >= text.length) fail('unterminated string');
      tokens.push({ type: 'str', value: out, line, col: col(), unit: null });
      i = j + 1;
      continue;
    }
    // numbers (with optional exponent + unit suffix)
    if (c >= '0' && c <= '9' || (c === '.' && text[i + 1] >= '0' && text[i + 1] <= '9')) {
      let j = i;
      while (j < text.length && text[j] >= '0' && text[j] <= '9') j++;
      if (text[j] === '.') {
        j++;
        while (j < text.length && text[j] >= '0' && text[j] <= '9') j++;
      }
      if ((text[j] === 'e' || text[j] === 'E') && (text[j + 1] >= '0' && text[j + 1] <= '9' || text[j + 1] === '+' || text[j + 1] === '-')) {
        j++;
        if (text[j] === '+' || text[j] === '-') j++;
        while (j < text.length && text[j] >= '0' && text[j] <= '9') j++;
      }
      const numRaw = text.slice(i, j);
      const value = Number(numRaw);
      if (!Number.isFinite(value)) fail(`invalid number '${numRaw}'`);
      // unit suffix: known unit whose next char is not an identifier char
      let unit: string | null = null;
      const rest = text.slice(j);
      const m = /^(mm|cm|dm|deg|rad|m)(?![A-Za-z0-9_])/.exec(rest);
      if (m) {
        unit = m[1];
        j += m[1].length;
      }
      let scaled = value;
      if (unit && unit in LENGTH_UNITS) scaled = value * LENGTH_UNITS[unit];
      else if (unit && unit in ANGLE_UNITS) scaled = value * ANGLE_UNITS[unit];
      tokens.push({ type: 'num', value: scaled, line, col: col(), unit });
      i = j;
      continue;
    }
    // names / keywords
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j++;
      tokens.push({ type: 'name', value: text.slice(i, j), line, col: col(), unit: null });
      i = j;
      continue;
    }
    // operators
    const two = text.slice(i, i + 2);
    if (two === '**' || two === '<=' || two === '>=' || two === '==' || two === '!=') {
      tokens.push({ type: 'op', value: two, line, col: col(), unit: null });
      i += 2;
      continue;
    }
    if ('+-*/%<>()[],=|'.includes(c)) {
      tokens.push({ type: 'op', value: c, line, col: col(), unit: null });
      i++;
      continue;
    }
    fail(`unexpected character '${c}'`);
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

class Parser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly line: number
  ) {}

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private next(): Token {
    const t = this.tokens[this.pos];
    if (!t) throw new ParseFault('unexpected end of statement', this.line, 1);
    this.pos++;
    return t;
  }

  private atOp(op: string): boolean {
    const t = this.peek();
    return t?.type === 'op' && t.value === op;
  }

  private atName(...names: string[]): boolean {
    const t = this.peek();
    return t?.type === 'name' && names.includes(t.value as string);
  }

  private expectOp(op: string): Token {
    if (!this.atOp(op)) {
      const t = this.peek();
      throw new ParseFault(
        `expected '${op}'${t ? ` but found '${t.value}'` : ' before end of statement'}`,
        t?.line ?? this.line,
        t?.col ?? 1
      );
    }
    return this.next();
  }

  private expectName(): Token {
    const t = this.peek();
    if (t?.type !== 'name') {
      throw new ParseFault(
        `expected a name${t ? ` but found '${t.value}'` : ''}`,
        t?.line ?? this.line,
        t?.col ?? 1
      );
    }
    return this.next();
  }

  atEnd(): boolean {
    return this.pos >= this.tokens.length;
  }

  private posOf(t: Token): Pos {
    return { line: t.line, col: t.col };
  }

  // statement -------------------------------------------------------------
  parseStmt(): Stmt {
    const first = this.peek();
    if (!first) throw new ParseFault('empty statement', this.line, 1);
    // def f(a, b=default) = expr
    if (first.type === 'name' && first.value === 'def') {
      this.next();
      const nameTok = this.expectName();
      this.expectOp('(');
      const params: ParamDef[] = [];
      while (!this.atOp(')')) {
        const p = this.expectName();
        let def: Expr | null = null;
        if (this.atOp('=')) {
          this.next();
          def = this.parsePipeline();
        }
        params.push({ name: p.value as string, default: def });
        if (this.atOp(',')) this.next();
        else break;
      }
      this.expectOp(')');
      this.expectOp('=');
      const body = this.parsePipeline();
      this.expectEnd('def statement');
      return { kind: 'def', name: nameTok.value as string, params, body, pos: this.posOf(nameTok) };
    }
    // name = expr  /  _name = expr
    if (
      first.type === 'name' &&
      this.peek(1)?.type === 'op' &&
      this.peek(1)?.value === '='
    ) {
      const nameTok = this.next();
      this.next(); // '='
      const value = this.parsePipeline();
      this.expectEnd('assignment');
      const raw = nameTok.value as string;
      return {
        kind: 'assign',
        private: raw.startsWith('_'),
        name: raw.startsWith('_') ? raw.slice(1) : raw,
        value,
        pos: this.posOf(nameTok),
      };
    }
    const value = this.parsePipeline();
    this.expectEnd('expression');
    return { kind: 'expr', value, pos: this.posOf(first) };
  }

  private expectEnd(what: string): void {
    const t = this.peek();
    if (t) {
      throw new ParseFault(`unexpected '${t.value}' after ${what}`, t.line, t.col);
    }
  }

  // expressions -----------------------------------------------------------
  /** Statement/argument entry: `expr ('|' call)*` — the left side folds in as
   *  the FIRST argument of each pipe stage (`A | f(x)` == `f(A, x)`). */
  parsePipeline(): Expr {
    let left = this.parseTernary();
    while (this.atOp('|')) {
      const pipeTok = this.next();
      const stage = this.parsePostfix();
      if (stage.kind !== 'call') {
        throw new ParseFault('pipe stage must be a function call', pipeTok.line, pipeTok.col);
      }
      left = {
        kind: 'call',
        callee: stage.callee,
        args: [{ name: null, value: left }, ...stage.args],
        pos: stage.pos,
      };
    }
    return left;
  }

  parseTernary(): Expr {
    const cond = this.parseOr();
    if (this.atName('if')) {
      const ifTok = this.next();
      const then = this.parseOr();
      if (!this.atName('else')) {
        const t = this.peek();
        throw new ParseFault(
          `expected 'else' in conditional expression${t ? ` (found '${t.value}')` : ''}`,
          t?.line ?? ifTok.line,
          t?.col ?? ifTok.col
        );
      }
      this.next();
      const other = this.parseTernary();
      // `A if C else B` — cond was parsed BEFORE 'if' (it is A, the value
      // taken when true); C (parsed after 'if') is the real condition.
      return { kind: 'ternary', cond: then, then: cond, other, pos: this.posOf(ifTok) };
    }
    return cond;
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.atName('or')) {
      const op = this.next();
      const right = this.parseAnd();
      left = { kind: 'binary', op: 'or', left, right, pos: this.posOf(op) };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseNot();
    while (this.atName('and')) {
      const op = this.next();
      const right = this.parseNot();
      left = { kind: 'binary', op: 'and', left, right, pos: this.posOf(op) };
    }
    return left;
  }

  private parseNot(): Expr {
    if (this.atName('not')) {
      const op = this.next();
      return { kind: 'unary', op: 'not', operand: this.parseNot(), pos: this.posOf(op) };
    }
    return this.parseCmp();
  }

  private parseCmp(): Expr {
    const left = this.parseAdd();
    const t = this.peek();
    if (t?.type === 'op' && ['<', '>', '<=', '>=', '==', '!='].includes(t.value as string)) {
      this.next();
      const right = this.parseAdd();
      return { kind: 'binary', op: t.value as '<', left, right, pos: this.posOf(t) };
    }
    return left;
  }

  private parseAdd(): Expr {
    let left = this.parseMul();
    for (;;) {
      const t = this.peek();
      if (t?.type === 'op' && (t.value === '+' || t.value === '-')) {
        this.next();
        const right = this.parseMul();
        left = { kind: 'binary', op: t.value as '+' , left, right, pos: this.posOf(t) };
      } else return left;
    }
  }

  private parseMul(): Expr {
    let left = this.parseUnary();
    for (;;) {
      const t = this.peek();
      if (t?.type === 'op' && (t.value === '*' || t.value === '/' || t.value === '%')) {
        this.next();
        const right = this.parseUnary();
        left = { kind: 'binary', op: t.value as '*', left, right, pos: this.posOf(t) };
      } else return left;
    }
  }

  private parseUnary(): Expr {
    const t = this.peek();
    if (t?.type === 'op' && t.value === '-') {
      this.next();
      return { kind: 'unary', op: '-', operand: this.parseUnary(), pos: this.posOf(t) };
    }
    return this.parsePower();
  }

  private parsePower(): Expr {
    const base = this.parsePostfix();
    const t = this.peek();
    if (t?.type === 'op' && t.value === '**') {
      this.next();
      const exp = this.parseUnary();
      return { kind: 'binary', op: '**', left: base, right: exp, pos: this.posOf(t) };
    }
    return base;
  }

  private parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (this.atOp('(')) {
      const open = this.next();
      if (expr.kind !== 'name') {
        throw new ParseFault('only named functions can be called', open.line, open.col);
      }
      const args: CallArg[] = [];
      while (!this.atOp(')')) {
        // kwarg lookahead: name '='
        let kw: string | null = null;
        if (this.peek()?.type === 'name' && this.peek(1)?.type === 'op' && this.peek(1)?.value === '=') {
          kw = this.next().value as string;
          this.next(); // '='
        }
        const value = this.parsePipeline();
        args.push({ name: kw, value });
        if (this.atOp(',')) this.next();
        else break;
      }
      this.expectOp(')');
      expr = { kind: 'call', callee: expr.name, args, pos: this.posOf(open) };
    }
    return expr;
  }

  private parsePrimary(): Expr {
    const t = this.next();
    if (t.type === 'num') {
      return { kind: 'num', value: t.value as number, unit: t.unit, pos: this.posOf(t) };
    }
    if (t.type === 'str') {
      return { kind: 'str', value: t.value as string, pos: this.posOf(t) };
    }
    if (t.type === 'name') {
      if (t.value === 'true' || t.value === 'false') {
        return { kind: 'bool', value: t.value === 'true', pos: this.posOf(t) };
      }
      if (['and', 'or', 'not', 'if', 'else', 'for', 'in', 'def'].includes(t.value as string)) {
        throw new ParseFault(`unexpected keyword '${t.value}'`, t.line, t.col);
      }
      return { kind: 'name', name: t.value as string, pos: this.posOf(t) };
    }
    if (t.type === 'op' && t.value === '(') {
      if (this.atOp(')')) {
        throw new ParseFault('empty tuple is not valid', t.line, t.col);
      }
      const first = this.parsePipeline();
      if (this.atOp(',')) {
        const items = [first];
        while (this.atOp(',')) {
          this.next();
          if (this.atOp(')')) break; // trailing comma
          items.push(this.parsePipeline());
        }
        this.expectOp(')');
        return { kind: 'tuple', items, pos: this.posOf(t) };
      }
      this.expectOp(')');
      return first;
    }
    if (t.type === 'op' && t.value === '[') {
      if (this.atOp(']')) {
        this.next();
        return { kind: 'list', items: [], pos: this.posOf(t) };
      }
      const first = this.parsePipeline();
      // comprehension?
      if (this.atName('for')) {
        const bindings = [this.parseBinding()];
        while (this.atName('for')) bindings.push(this.parseBinding());
        this.expectOp(']');
        return { kind: 'comprehension', body: first, bindings, pos: this.posOf(t) };
      }
      const items = [first];
      while (this.atOp(',')) {
        this.next();
        if (this.atOp(']')) break;
        items.push(this.parsePipeline());
      }
      this.expectOp(']');
      return { kind: 'list', items, pos: this.posOf(t) };
    }
    throw new ParseFault(`unexpected token '${t.value}'`, t.line, t.col);
  }

  private parseBinding(): { varName: string; iterable: Expr; filter: Expr | null } {
    this.next(); // consume 'for' (call site verified atName('for'))
    const varTok = this.expectName();
    if (!this.atName('in')) {
      const t = this.peek();
      throw new ParseFault(`expected 'in' in comprehension${t ? ` (found '${t.value}')` : ''}`, t?.line ?? varTok.line, t?.col ?? varTok.col);
    }
    this.next();
    const iterable = this.parseOr();
    let filter: Expr | null = null;
    if (this.atName('if')) {
      this.next();
      filter = this.parseOr();
    }
    return { varName: varTok.value as string, iterable, filter };
  }
}

export function parseParametricScript(src: string): ParseResult {
  const errors: ParseError[] = [];
  const stmts: Stmt[] = [];
  if (typeof src !== 'string' || src.trim().length === 0) {
    return { ok: false, stmts: [], errors: [{ message: 'script is empty', line: 1, col: 1 }] };
  }
  for (const { text, line } of logicalLines(src)) {
    try {
      const tokens = tokenize(text, line);
      if (tokens.length === 0) continue;
      const parser = new Parser(tokens, line);
      stmts.push(parser.parseStmt());
    } catch (err) {
      if (err instanceof ParseFault) {
        errors.push({ message: err.message, line: err.line, col: err.col });
      } else {
        errors.push({ message: err instanceof Error ? err.message : String(err), line, col: 1 });
      }
    }
  }
  return { ok: errors.length === 0, stmts, errors };
}
