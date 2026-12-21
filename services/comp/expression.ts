/**
 * Expressions, as After Effects has them (`wiggle(2, 30)`, `loopOut()`,
 * `value + [0, 10*Math.sin(time*4)]`), run by a small interpreter of their own:
 * js: bodies instead run in a separate, bounded QuickJS VM. The default interpreter knows numbers,
 * strings, arrays (added, subtracted and scaled element by element, as in
 * After Effects), variables, if/else, the ternary, calls to the functions it
 * is given and reading their own fields. No loops, so every expression ends.
 */

import { runSandbox } from './sandbox.ts';

export type EValue = number | string | boolean | null | undefined | EValue[] | EFunc | EObject;
export type EFunc = (...args: EValue[]) => EValue;
export interface EObject {
  [k: string]: EValue;
}
export type Env = Record<string, EValue>;

// ---- Tokens ----------------------------------------------------------------

type Tok = { k: 'num'; v: number } | { k: 'str'; v: string } | { k: 'id'; v: string } | { k: 'op'; v: string } | { k: 'end' };

const OPS = ['===', '!==', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '+', '-', '*', '/', '%', '<', '>', '!', '=', '?', ':', '(', ')', '[', ']', '{', '}', ',', '.', ';'];

export class ExprError extends Error {}

const tokenize = (src: string): Tok[] => {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? src.length : e + 2;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ k: 'num', v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let s = '';
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\' && i + 1 < src.length) {
          const n = src[i + 1];
          s += n === 'n' ? '\n' : n === 't' ? '\t' : n;
          i += 2;
        } else s += src[i++];
      }
      i++;
      out.push({ k: 'str', v: s });
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))!;
      out.push({ k: 'id', v: m[0] });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new ExprError(`Unexpected "${c}"`);
    out.push({ k: 'op', v: op });
    i += op.length;
  }
  out.push({ k: 'end' });
  return out;
};

// ---- Syntax ----------------------------------------------------------------

type Node =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string }
  | { t: 'arr'; items: Node[] }
  | { t: 'obj'; items: [string, Node][] }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'cond'; c: Node; a: Node; b: Node }
  | { t: 'call'; f: Node; args: Node[] }
  | { t: 'mem'; o: Node; p: Node };
type Stmt =
  | { t: 'expr'; e: Node }
  | { t: 'let'; name: string; e: Node | null }
  | { t: 'set'; target: Node; op: string; e: Node }
  | { t: 'if'; c: Node; a: Stmt[]; b: Stmt[] }
  | { t: 'ret'; e: Node | null };

const PREC: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '===': 3, '!==': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
const KEYWORDS = new Set(['var', 'let', 'const', 'if', 'else', 'return', 'true', 'false', 'null', 'undefined', 'function', 'for', 'while', 'do', 'new', 'this', 'class', 'import', 'eval']);

const parse = (src: string): Stmt[] => {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => toks[p].k === 'op' && (toks[p] as { v: string }).v === v;
  const isId = (v: string) => toks[p].k === 'id' && (toks[p] as { v: string }).v === v;
  const eat = (v: string) => {
    if (!isOp(v)) throw new ExprError(`Expected "${v}"`);
    p++;
  };

  const primary = (): Node => {
    const t = peek();
    if (t.k === 'num') {
      p++;
      return { t: 'num', v: t.v };
    }
    if (t.k === 'str') {
      p++;
      return { t: 'str', v: t.v };
    }
    if (t.k === 'id') {
      if (['function', 'for', 'while', 'do', 'new', 'class', 'import', 'eval'].includes(t.v)) throw new ExprError(`"${t.v}" is not allowed`);
      p++;
      return { t: 'id', v: t.v };
    }
    if (isOp('(')) {
      p++;
      const e = expr();
      eat(')');
      return e;
    }
    if (isOp('[')) {
      p++;
      const items: Node[] = [];
      while (!isOp(']')) {
        items.push(expr());
        if (!isOp(']')) eat(',');
      }
      p++;
      return { t: 'arr', items };
    }
    if (isOp('{')) {
      p++;
      const items: [string, Node][] = [];
      while (!isOp('}')) {
        const k = peek();
        if (k.k !== 'id' && k.k !== 'str') throw new ExprError('Expected a name');
        p++;
        eat(':');
        items.push([k.v, expr()]);
        if (!isOp('}')) eat(',');
      }
      p++;
      return { t: 'obj', items };
    }
    throw new ExprError('Unexpected end');
  };

  const postfix = (): Node => {
    let n = primary();
    for (;;) {
      if (isOp('(')) {
        p++;
        const args: Node[] = [];
        while (!isOp(')')) {
          args.push(expr());
          if (!isOp(')')) eat(',');
        }
        p++;
        n = { t: 'call', f: n, args };
      } else if (isOp('.')) {
        p++;
        const id = peek();
        if (id.k !== 'id') throw new ExprError('Expected a name after "."');
        p++;
        n = { t: 'mem', o: n, p: { t: 'str', v: id.v } };
      } else if (isOp('[')) {
        p++;
        const ix = expr();
        eat(']');
        n = { t: 'mem', o: n, p: ix };
      } else return n;
    }
  };

  const unary = (): Node => {
    if (isOp('-') || isOp('+') || isOp('!')) {
      const op = (peek() as { v: string }).v;
      p++;
      return { t: 'un', op, a: unary() };
    }
    return postfix();
  };

  const binary = (min: number): Node => {
    let a = unary();
    for (;;) {
      const t = peek();
      const prec = t.k === 'op' ? PREC[t.v] : undefined;
      if (prec === undefined || prec < min) return a;
      p++;
      const b = binary(prec + 1);
      a = { t: 'bin', op: (t as { v: string }).v, a, b };
    }
  };

  const expr = (): Node => {
    const c = binary(1);
    if (isOp('?')) {
      p++;
      const a = expr();
      eat(':');
      const b = expr();
      return { t: 'cond', c, a, b };
    }
    return c;
  };

  const block = (): Stmt[] => {
    if (isOp('{')) {
      p++;
      const out: Stmt[] = [];
      while (!isOp('}')) {
        if (peek().k === 'end') throw new ExprError('Expected "}"');
        const s = stmt();
        if (s) out.push(s);
      }
      p++;
      return out;
    }
    const s = stmt();
    return s ? [s] : [];
  };

  const stmt = (): Stmt | null => {
    if (isOp(';')) {
      p++;
      return null;
    }
    if (isId('var') || isId('let') || isId('const')) {
      p++;
      const n = peek();
      if (n.k !== 'id' || KEYWORDS.has(n.v)) throw new ExprError('Expected a variable name');
      p++;
      let e: Node | null = null;
      if (isOp('=')) {
        p++;
        e = expr();
      }
      if (isOp(';')) p++;
      return { t: 'let', name: n.v, e };
    }
    if (isId('if')) {
      p++;
      eat('(');
      const c = expr();
      eat(')');
      const a = block();
      let b: Stmt[] = [];
      if (isId('else')) {
        p++;
        b = block();
      }
      return { t: 'if', c, a, b };
    }
    if (isId('return')) {
      p++;
      const e = isOp(';') || isOp('}') || peek().k === 'end' ? null : expr();
      if (isOp(';')) p++;
      return { t: 'ret', e };
    }
    const e = expr();
    if (isOp('=') || isOp('+=') || isOp('-=') || isOp('*=') || isOp('/=')) {
      const op = (peek() as { v: string }).v;
      p++;
      if (e.t !== 'id' && e.t !== 'mem') throw new ExprError('Cannot set that');
      const v = expr();
      if (isOp(';')) p++;
      return { t: 'set', target: e, op, e: v };
    }
    if (isOp(';')) p++;
    return { t: 'expr', e };
  };

  const out: Stmt[] = [];
  while (peek().k !== 'end') {
    const s = stmt();
    if (s) out.push(s);
  }
  return out;
};

// ---- Values ----------------------------------------------------------------

const isArr = Array.isArray as (v: unknown) => v is EValue[];
const n0 = (v: EValue) => (typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : typeof v === 'string' ? Number(v) || 0 : 0);

const elementwise = (a: EValue, b: EValue, f: (x: number, y: number) => number): EValue => {
  if (isArr(a) && isArr(b)) {
    const n = Math.max(a.length, b.length);
    return Array.from({ length: n }, (_, i) => f(n0(a[i] ?? 0), n0(b[i] ?? 0)));
  }
  if (isArr(a)) return a.map((x) => f(n0(x), n0(b)));
  if (isArr(b)) return b.map((y) => f(n0(a), n0(y)));
  return f(n0(a), n0(b));
};

const truthy = (v: EValue) => (isArr(v) ? v.length > 0 : Boolean(v));
const same = (a: EValue, b: EValue): boolean => (isArr(a) && isArr(b) ? a.length === b.length && a.every((x, i) => same(x, b[i])) : a === b);

const binop = (op: string, a: EValue, b: EValue): EValue => {
  switch (op) {
    case '+':
      if (typeof a === 'string' || typeof b === 'string') return `${isArr(a) ? a.join(',') : a ?? ''}${isArr(b) ? b.join(',') : b ?? ''}`;
      return elementwise(a, b, (x, y) => x + y);
    case '-':
      return elementwise(a, b, (x, y) => x - y);
    case '*':
      // Two arrays: element by element (After Effects would refuse; this is kinder).
      return elementwise(a, b, (x, y) => x * y);
    case '/':
      return elementwise(a, b, (x, y) => (y === 0 ? 0 : x / y));
    case '%':
      return elementwise(a, b, (x, y) => (y === 0 ? 0 : x % y));
    case '<':
      return n0(a) < n0(b);
    case '>':
      return n0(a) > n0(b);
    case '<=':
      return n0(a) <= n0(b);
    case '>=':
      return n0(a) >= n0(b);
    case '==':
    case '===':
      return same(a, b);
    case '!=':
    case '!==':
      return !same(a, b);
  }
  throw new ExprError(`Unknown "${op}"`);
};

const indexOf = (key: EValue) => {
  const i = typeof key === 'number' ? key : typeof key === 'string' && /^\d+$/.test(key) ? Number(key) : NaN;
  return Number.isInteger(i) && i >= 0 ? i : null;
};
const member = (o: EValue, key: EValue): EValue => {
  if (isArr(o) || typeof o === 'string') {
    if (key === 'length') return o.length;
    const i = indexOf(key);
    return i === null ? undefined : o[i];
  }
  if (o && typeof o === 'object') {
    const k = String(key);
    return Object.prototype.hasOwnProperty.call(o, k) ? (o as EObject)[k] : undefined;
  }
  return undefined;
};

class Return {
  v: EValue;
  constructor(v: EValue) {
    this.v = v;
  }
}

const MAX_STEPS = 200_000;

const run = (prog: Stmt[], env: Env): EValue => {
  const scopes: Map<string, EValue>[] = [new Map()];
  let steps = 0;
  let last: EValue = undefined;
  const look = (name: string): EValue => {
    for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].has(name)) return scopes[i].get(name);
    if (Object.prototype.hasOwnProperty.call(env, name)) return env[name];
    if (name === 'true') return true;
    if (name === 'false') return false;
    if (name === 'null') return null;
    if (name === 'undefined') return undefined;
    throw new ExprError(`"${name}" is not known`);
  };
  const ev = (n: Node): EValue => {
    if (++steps > MAX_STEPS) throw new ExprError('Too much work');
    switch (n.t) {
      case 'num':
      case 'str':
        return n.v;
      case 'id':
        return look(n.v);
      case 'arr':
        return n.items.map(ev);
      case 'obj': {
        const o: EObject = Object.create(null);
        for (const [k, v] of n.items) if (k !== '__proto__') o[k] = ev(v);
        return o;
      }
      case 'un': {
        const a = ev(n.a);
        if (n.op === '!') return !truthy(a);
        if (n.op === '-') return isArr(a) ? a.map((x) => -n0(x)) : -n0(a);
        return isArr(a) ? a.map(n0) : n0(a);
      }
      case 'bin':
        if (n.op === '&&') {
          const a = ev(n.a);
          return truthy(a) ? ev(n.b) : a;
        }
        if (n.op === '||') {
          const a = ev(n.a);
          return truthy(a) ? a : ev(n.b);
        }
        return binop(n.op, ev(n.a), ev(n.b));
      case 'cond':
        return truthy(ev(n.c)) ? ev(n.a) : ev(n.b);
      case 'mem':
        return member(ev(n.o), ev(n.p));
      case 'call': {
        const f = ev(n.f);
        if (typeof f !== 'function') throw new ExprError('Not a function');
        return f(...n.args.map(ev));
      }
    }
  };
  const set = (target: Node, v: EValue) => {
    if (target.t === 'id') {
      for (let i = scopes.length - 1; i >= 0; i--)
        if (scopes[i].has(target.v)) {
          scopes[i].set(target.v, v);
          return;
        }
      scopes[0].set(target.v, v);
      return;
    }
    if (target.t === 'mem') {
      const o = ev(target.o);
      const k = ev(target.p);
      if (isArr(o) && Number.isInteger(n0(k)) && n0(k) >= 0 && n0(k) < 10_000) o[n0(k)] = v;
      else if (o && typeof o === 'object' && !isArr(o) && typeof k === 'string' && k !== '__proto__' && Object.getPrototypeOf(o) === null) (o as EObject)[k] = v;
      else throw new ExprError('Cannot set that');
    }
  };
  const exec = (list: Stmt[]) => {
    for (const s of list) {
      if (++steps > MAX_STEPS) throw new ExprError('Too much work');
      if (s.t === 'expr') last = ev(s.e);
      else if (s.t === 'let') scopes[scopes.length - 1].set(s.name, s.e ? ev(s.e) : undefined);
      else if (s.t === 'set') {
        const v = ev(s.e);
        const cur = s.op === '=' ? undefined : ev(s.target);
        const next = s.op === '=' ? v : binop(s.op[0], cur, v);
        set(s.target, next);
        last = next;
      } else if (s.t === 'if') {
        scopes.push(new Map());
        try {
          exec(truthy(ev(s.c)) ? s.a : s.b);
        } finally {
          scopes.pop();
        }
      } else if (s.t === 'ret') throw new Return(s.e ? ev(s.e) : undefined);
    }
  };
  try {
    exec(prog);
  } catch (e) {
    if (e instanceof Return) return e.v;
    throw e;
  }
  return last;
};

const cache = new Map<string, Stmt[] | ExprError>();

/** Checks an expression; returns its error message, or null when it reads. */
export const checkExpression = (src: string): string | null => {
  if (src.startsWith('js:')) return src.length > 12000 ? 'JavaScript expression too long.' : null;
  try {
    parse(src);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

/** Runs `src` with the names in `env`; throws ExprError when it cannot. */
export const evaluate = (src: string, env: Env): EValue => {
  if (src.startsWith('js:')) return runSandbox(src, env);
  let prog = cache.get(src);
  if (!prog) {
    try {
      prog = parse(src);
    } catch (e) {
      prog = e instanceof ExprError ? e : new ExprError(String(e));
    }
    if (cache.size > 2000) cache.clear();
    cache.set(src, prog);
  }
  if (prog instanceof ExprError) throw prog;
  return run(prog, env);
};

// ---- The library every expression sees --------------------------------------

/** A smooth, repeatable noise in -1..1 (1D gradient noise). */
export const noise1 = (x: number, seed = 0): number => {
  const hash = (i: number) => {
    let h = (i * 374761393 + seed * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const i = Math.floor(x);
  const f = x - i;
  const g0 = hash(i) * 2 - 1;
  const g1 = hash(i + 1) * 2 - 1;
  const u = f * f * (3 - 2 * f);
  return (g0 * f * (1 - u) + g1 * (f - 1) * u) * 2;
};

/** A repeatable random number generator. */
export const seeded = (seed: number) => {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
};

const clampN = (v: number, a: number, b: number) => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));
const mixV = (a: EValue, b: EValue, p: number) => elementwise(a, b, (x, y) => x + (y - x) * p);
const interp = (curve: (p: number) => number) => (...args: EValue[]): EValue => {
  // (t, v1, v2) over 0-1, or (t, tMin, tMax, v1, v2).
  if (args.length <= 3) return mixV(args[1] ?? 0, args[2] ?? 1, curve(clampN(n0(args[0]), 0, 1)));
  const [t, a, b, v1, v2] = args;
  const lo = n0(a);
  const hi = n0(b);
  const p = hi === lo ? (n0(t) >= hi ? 1 : 0) : clampN((n0(t) - lo) / (hi - lo), 0, 1);
  return mixV(v1, v2, curve(p));
};
const smooth = (p: number) => p * p * (3 - 2 * p);

const vlen = (v: EValue) => (isArr(v) ? Math.sqrt(v.reduce<number>((s, x) => s + n0(x) ** 2, 0)) : Math.abs(n0(v)));

const MATH: EObject = Object.assign(Object.create(null), {
  PI: Math.PI,
  E: Math.E,
  sin: (x: EValue) => Math.sin(n0(x)),
  cos: (x: EValue) => Math.cos(n0(x)),
  tan: (x: EValue) => Math.tan(n0(x)),
  asin: (x: EValue) => Math.asin(n0(x)),
  acos: (x: EValue) => Math.acos(n0(x)),
  atan: (x: EValue) => Math.atan(n0(x)),
  atan2: (y: EValue, x: EValue) => Math.atan2(n0(y), n0(x)),
  abs: (x: EValue) => Math.abs(n0(x)),
  floor: (x: EValue) => Math.floor(n0(x)),
  ceil: (x: EValue) => Math.ceil(n0(x)),
  round: (x: EValue) => Math.round(n0(x)),
  sqrt: (x: EValue) => Math.sqrt(n0(x)),
  pow: (x: EValue, y: EValue) => Math.pow(n0(x), n0(y)),
  exp: (x: EValue) => Math.exp(n0(x)),
  log: (x: EValue) => Math.log(n0(x)),
  min: (...a: EValue[]) => Math.min(...a.map(n0)),
  max: (...a: EValue[]) => Math.max(...a.map(n0)),
  sign: (x: EValue) => Math.sign(n0(x)),
  random: () => Math.random(),
});

/**
 * The names every expression knows, apart from those of its property
 * (time, value, wiggle, loopOut...: added by services/comp/value.ts).
 */
export const baseLibrary = (): Env => ({
  Math: MATH,
  linear: interp((p) => p),
  ease: interp(smooth),
  easeIn: interp((p) => p * p),
  easeOut: interp((p) => 1 - (1 - p) * (1 - p)),
  clamp: (v, a, b) => (isArr(v) ? v.map((x) => clampN(n0(x), n0(a), n0(b))) : clampN(n0(v), n0(a), n0(b))),
  degreesToRadians: (d) => (n0(d) * Math.PI) / 180,
  radiansToDegrees: (r) => (n0(r) * 180) / Math.PI,
  length: (a, b) => (b === undefined ? vlen(a) : vlen(binop('-', a, b))),
  normalize: (v) => {
    const l = vlen(v);
    return l ? binop('/', v, l) : v;
  },
  add: (a, b) => binop('+', a, b),
  sub: (a, b) => binop('-', a, b),
  mul: (a, b) => binop('*', a, b),
  div: (a, b) => binop('/', a, b),
  dot: (a, b) => (isArr(a) && isArr(b) ? a.reduce<number>((s, x, i) => s + n0(x) * n0(b[i] ?? 0), 0) : n0(a) * n0(b)),
  cross: (a, b) => {
    const [ax, ay, az] = isArr(a) ? a.map(n0) : [0, 0, 0];
    const [bx, by, bz] = isArr(b) ? b.map(n0) : [0, 0, 0];
    return [ay * (bz ?? 0) - (az ?? 0) * by, (az ?? 0) * bx - ax * (bz ?? 0), ax * by - ay * bx];
  },
  noise: (x) => (isArr(x) ? noise1(n0(x[0]) + 31.7 * n0(x[1] ?? 0), 7) : noise1(n0(x), 7)),
  parseInt: (s) => parseInt(String(s), 10) || 0,
  parseFloat: (s) => parseFloat(String(s)) || 0,
  String: (s) => (isArr(s) ? s.join(',') : String(s ?? '')),
  Number: (s) => n0(s),
});

export const toNumber = n0;
export const isArray = isArr;
