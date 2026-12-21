/**
 * v0.14.1 (Wave 2 / spec 2.1): ParametricScript3D pipe-DSL AST.
 *
 * Line-oriented, Bob-compatible subset: assignments (`name = expr`,
 * `_name = expr` private), `def f(a, b=default) = expr`, `#` comments,
 * `|` pipe chaining, list comprehensions (multi-`for` flatten), units
 * (mm/cm/m/deg/rad), and full expression grammar (arith, power, compare,
 * boolean, `X if C else Y`).
 */

export interface Pos {
  line: number;
  col: number;
}

export type Expr =
  | NumLit
  | StrLit
  | BoolLit
  | NameLit
  | CallExpr
  | UnaryExpr
  | BinaryExpr
  | TernaryExpr
  | ListExpr
  | TupleExpr
  | Comprehension;

export interface NumLit {
  kind: 'num';
  /** Explicit unit suffixes are folded in at parse time (lengths -> metres,
   *  angles -> degrees); bare numbers keep unit=null so the evaluator can
   *  apply the active default length unit (units("mm") etc.). */
  value: number;
  /** Raw unit suffix as written ('mm' | 'cm' | 'm' | 'deg' | 'rad' | null). */
  unit: string | null;
  pos: Pos;
}
export interface StrLit {
  kind: 'str';
  value: string;
  pos: Pos;
}
export interface BoolLit {
  kind: 'bool';
  value: boolean;
  pos: Pos;
}
export interface NameLit {
  kind: 'name';
  name: string;
  pos: Pos;
}
export interface CallArg {
  /** Keyword name when `name=value`, else positional. */
  name: string | null;
  value: Expr;
}
export interface CallExpr {
  kind: 'call';
  callee: string;
  args: CallArg[];
  pos: Pos;
}
export interface UnaryExpr {
  kind: 'unary';
  op: '-' | 'not';
  operand: Expr;
  pos: Pos;
}
export type BinOp =
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '**'
  | '<'
  | '>'
  | '<='
  | '>='
  | '=='
  | '!='
  | 'and'
  | 'or';
export interface BinaryExpr {
  kind: 'binary';
  op: BinOp;
  left: Expr;
  right: Expr;
  pos: Pos;
}
export interface TernaryExpr {
  kind: 'ternary';
  cond: Expr;
  then: Expr;
  other: Expr;
  pos: Pos;
}
export interface ListExpr {
  kind: 'list';
  items: Expr[];
  pos: Pos;
}
export interface TupleExpr {
  kind: 'tuple';
  items: Expr[];
  pos: Pos;
}
export interface ComprehensionBinding {
  varName: string;
  iterable: Expr;
  filter: Expr | null;
}
export interface Comprehension {
  kind: 'comprehension';
  body: Expr;
  bindings: ComprehensionBinding[];
  pos: Pos;
}

export interface AssignStmt {
  kind: 'assign';
  /** `true` for `_name` (private helper — not exported as a part). */
  private: boolean;
  name: string;
  value: Expr;
  pos: Pos;
}
export interface ParamDef {
  name: string;
  default: Expr | null;
}
export interface DefStmt {
  kind: 'def';
  name: string;
  params: ParamDef[];
  body: Expr;
  pos: Pos;
}
export interface ExprStmt {
  kind: 'expr';
  value: Expr;
  pos: Pos;
}
export type Stmt = AssignStmt | DefStmt | ExprStmt;

export interface ParseError {
  message: string;
  line: number;
  col: number;
}

export interface ParseResult {
  ok: boolean;
  stmts: Stmt[];
  errors: ParseError[];
}
