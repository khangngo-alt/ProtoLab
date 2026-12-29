import { CodeError } from "../errors";
import { flt, type V, Bytes } from "./objects";
import { parse, type Arg, type Expr, type Param, type Stmt } from "./parser";

/** One step for the machine. What `a` and `b` mean depends on `op`. */
export interface Step { op: string; line: number; a: unknown; b: unknown }
export interface Code {
  name: string; steps: Step[];
  /** How many places the function needs for its own variables. Inputs come first. */
  slots: number;
  inputs: { name: string; named: boolean }[]; /** Slots for *args and **kwargs. */ rest: number | null; names: number | null;
  /** Slots shared with a function written inside this one. */
  shared: number[];
  /** Names of all slots, for error messages. */
  labels: string[];
  kind: "module" | "def" | "class";
}
export interface Program { main: Code; globals: string[]; tree: Stmt[] }

/** Which names belong to which function. */
class Scope {
  readonly bound = new Set<string>(); readonly globals = new Set<string>(); readonly outer = new Set<string>(); readonly uses = new Set<string>(); readonly kids: Scope[] = [];
  readonly shared = new Set<string>(); readonly free = new Map<string, number>();
  constructor(readonly kind: Code["kind"], readonly parent: Scope | null) { parent?.kids.push(this); }
  settle() {
    for (const n of [...this.uses, ...this.outer]) if (this.kind !== "module" && !this.globals.has(n) && (this.outer.has(n) || !this.bound.has(n))) this.reach(n);
    for (const k of this.kids) k.settle();
  }
  private reach(n: string) {
    const path: Scope[] = [this];
    for (let s = this.parent; s && s.kind !== "module"; s = s.parent) {
      if (s.kind === "def" && s.bound.has(n) && !s.outer.has(n) && !s.globals.has(n)) { s.shared.add(n); for (const p of path) if (!p.free.has(n)) p.free.set(n, p.free.size); return; }
      path.push(s);
    }
  }
}

let hidden = 0;
/** Gives a comprehension's own variables names nobody else can use, so they don't leak out of it. */
function hide(e: unknown, as: Map<string, string>): void {
  if (!e || typeof e !== "object") return;
  if (Array.isArray(e)) { for (const x of e) hide(x, as); return; }
  const n = e as { k: string; id: string };
  if (n.k === "name") { const to = as.get(n.id); if (to) n.id = to; return; }
  if (n.k === "comp") {
    const c = e as Extract<Expr, { k: "comp" }>, own = new Map(as);
    c.loops.forEach((l) => { hide(l.iter, own); for (const id of namesIn(l.target)) own.set(id, `${id}.${++hidden}`); hide(l.target, own); hide(l.ifs, own); });
    hide(c.item, own); hide(c.value, own);
    return;
  }
  if (n.k === "lambda") { const l = e as Extract<Expr, { k: "lambda" }>, own = new Map(as); for (const p of l.params) { hide(p.value, as); own.delete(p.name); } hide(l.body, own); return; }
  for (const v of Object.values(e)) if (v && typeof v === "object") hide(v, as);
}
export function namesIn(e: Expr): string[] { return e.k === "name" ? [e.id] : e.k === "tuple" || e.k === "list" ? e.items.flatMap(namesIn) : e.k === "star" ? namesIn(e.of) : []; }
/** The name as the student wrote it. */
export const plain = (n: string) => n.replace(/\.\d+$/, "");

type Block = { k: "loop"; breaks: Step[]; nexts: Step[]; iter: boolean } | { k: "try" } | { k: "except" } | { k: "hold" } | { k: "finally"; body: Stmt[] };

export interface Known { /** What `from library import *` brings in. */ exports(module: string): string[] }

export function compilePython(src: string, known: Known = { exports: () => [] }): Program {
  hidden = 0;
  const tree = parse(src), scopes = new Map<object, Scope>(), globals = new Map<string, number>();
  hide(tree, new Map());
  const globalSlot = (n: string) => globals.get(n) ?? (globals.set(n, globals.size), globals.size - 1);

  // ---- first pass: whose variable is whose ----
  const top = new Scope("module", null);
  const bind = (s: Scope, n: string) => { s.bound.add(n); };
  const target = (s: Scope, e: Expr) => { if (e.k === "name") bind(s, e.id); else if (e.k === "tuple" || e.k === "list") e.items.forEach((x) => target(s, x)); else if (e.k === "star") target(s, e.of); else look(s, e); };
  const params = (s: Scope, inner: Scope, ps: Param[]) => { for (const p of ps) { look(s, p.value); bind(inner, p.name); } };
  function look(s: Scope, x: unknown): void {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) { for (const y of x) look(s, y); return; }
    const n = x as { k: string; id: string };
    switch (n.k) {
      case "name": s.uses.add(n.id); return;
      case "walrus": { const w = x as Extract<Expr, { k: "walrus" }>; bind(s, w.id); look(s, w.value); return; }
      case "comp": { const c = x as Extract<Expr, { k: "comp" }>; for (const l of c.loops) { look(s, l.iter); target(s, l.target); look(s, l.ifs); } look(s, c.item); look(s, c.value); return; }
      case "lambda": { const l = x as Extract<Expr, { k: "lambda" }>, inner = new Scope("def", s); scopes.set(l, inner); params(s, inner, l.params); look(inner, l.body); return; }
      case "def": { const d = x as Extract<Stmt, { k: "def" }>, inner = new Scope("def", s); scopes.set(d, inner); bind(s, d.name); look(s, d.decorators); params(s, inner, d.params); look(inner, d.body); return; }
      case "class": { const d = x as Extract<Stmt, { k: "class" }>, inner = new Scope("class", s); scopes.set(d, inner); bind(s, d.name); look(s, d.decorators); look(s, d.bases); look(inner, d.body); return; }
      case "assign": { const a = x as Extract<Stmt, { k: "assign" }>; look(s, a.value); a.targets.forEach((t) => target(s, t)); return; }
      case "aug": { const a = x as Extract<Stmt, { k: "aug" }>; look(s, a.value); look(s, a.target); target(s, a.target); return; }
      case "for": { const f = x as Extract<Stmt, { k: "for" }>; look(s, f.iter); target(s, f.target); look(s, f.body); look(s, f.other); return; }
      case "del": for (const t of (x as Extract<Stmt, { k: "del" }>).targets) { look(s, t); if (t.k === "name") bind(s, t.id); } return;
      case "global": for (const g of (x as { names: string[] }).names) s.globals.add(g); return;
      case "nonlocal": for (const g of (x as { names: string[] }).names) s.outer.add(g); return;
      case "import": for (const i of (x as Extract<Stmt, { k: "import" }>).items) bind(s, i.as ?? i.module.split(".")[0]); return;
      case "from": { const f = x as Extract<Stmt, { k: "from" }>; for (const i of f.names) if (i.name === "*") known.exports(f.module).forEach((e) => bind(s, e)); else bind(s, i.as ?? i.name); return; }
      case "try": { const t = x as Extract<Stmt, { k: "try" }>; look(s, t.body); for (const e of t.excepts) { look(s, e.types); if (e.name) bind(s, e.name); look(s, e.body); } look(s, t.other); look(s, t.last); return; }
    }
    for (const v of Object.values(x)) if (v && typeof v === "object") look(s, v);
  }
  look(top, tree);
  top.settle();

  // ---- second pass: the steps ----
  function build(name: string, scope: Scope, kind: Code["kind"], ps: Param[], body: Stmt[] | Expr, line: number): Code {
    const slots = new Map<string, number>(), steps: Step[] = [], blocks: Block[] = [];
    for (const p of [...ps.filter((x) => !x.star), ...ps.filter((x) => x.star)]) slots.set(p.name, slots.size);
    if (kind === "def") for (const n of scope.bound) if (!slots.has(n) && !scope.globals.has(n) && !scope.outer.has(n)) slots.set(n, slots.size);
    let at = line;
    const emit = (op: string, a?: unknown, b?: unknown): Step => { const s: Step = { op, line: at, a, b }; steps.push(s); return s; };
    const jump = (op: string, to?: number) => emit(op, to);
    const land = (...js: Step[]) => { for (const j of js) j.a = steps.length; };
    const where = (n: string): { get: string; set: string; i: unknown } => {
      if (scope.free.has(n) && (scope.outer.has(n) || !scope.bound.has(n) || kind === "class")) return { get: "free", set: "setfree", i: scope.free.get(n)! };
      if (kind === "def" && slots.has(n)) return scope.shared.has(n) ? { get: "cell", set: "setcell", i: slots.get(n)! } : { get: "local", set: "setlocal", i: slots.get(n)! };
      if (kind === "class" && !scope.globals.has(n)) return { get: "own", set: "setown", i: globalSlot(n) };
      return { get: "global", set: "setglobal", i: globalSlot(n) };
    };
    const load = (n: string) => { const w = where(n); emit(w.get, w.i, n); };
    const store = (n: string) => { const w = kind === "class" && !scope.globals.has(n) && !scope.outer.has(n) ? { set: "setown", i: 0 } : where(n); emit(w.set, w.i, n); };
    const captures = (inner: Scope) => [...inner.free.keys()].map((n) => (scope.free.has(n) && !scope.shared.has(n) ? { free: true, i: scope.free.get(n)! } : { free: false, i: slots.get(n)! }));
    const make = (what: Expr | Stmt, title: string, list: Param[], inside: Stmt[] | Expr, k: Code["kind"]) => {
      const inner = scopes.get(what)!, code = build(title, inner, k, list, inside, what.line), given = list.filter((p) => !p.star);
      for (const p of given) if (p.value) expr(p.value);
      emit("function", code, { defaults: given.map((p) => !!p.value), captures: captures(inner) });
    };
    const call = (args: Arg[], simple: (n: number, names: string[] | null) => void) => {
      if (args.some((a) => a.star)) {
        emit("list", 0);
        for (const a of args) if (!a.name && a.star !== 2) { expr(a.value); emit(a.star ? "extend" : "append"); }
        emit("dict", 0);
        for (const a of args) if (a.name || a.star === 2) { expr(a.value); emit(a.star ? "merge" : "put", a.name); }
        emit("callx");
        return;
      }
      const flat = args.filter((a) => !a.name), named = args.filter((a) => a.name);
      for (const a of [...flat, ...named]) expr(a.value);
      simple(flat.length, named.length ? named.map((a) => a.name!) : null);
    };

    function expr(e: Expr): void {
      at = e.line;
      switch (e.k) {
        case "int": case "str": case "const": emit("const", e.v); return;
        case "float": emit("const", flt(e.v)); return;
        case "bytes": emit("const", new Bytes(e.v, true)); return;
        case "name": load(e.id); return;
        case "fstr":
          for (const p of e.parts) {
            if (typeof p === "string") { emit("const", p); continue; }
            if (p.echo) emit("const", p.echo);
            expr(p.expr);
            if (p.spec) expr(p.spec);
            emit("format", p.conv ?? (p.echo && !p.spec ? "r" : undefined), !!p.spec);
          }
          emit("join", e.parts.reduce((n, p) => n + (typeof p !== "string" && p.echo ? 2 : 1), 0));
          return;
        case "list": case "tuple": case "set":
          if (e.items.some((x) => x.k === "star")) { emit("list", 0); for (const x of e.items) { expr(x.k === "star" ? x.of : x); emit(x.k === "star" ? "extend" : "append"); } if (e.k !== "list") emit(e.k === "tuple" ? "totuple" : "toset"); }
          else { e.items.forEach(expr); emit(e.k, e.items.length); }
          return;
        case "dict":
          if (e.items.some((i) => !i.key)) { emit("dict", 0); for (const i of e.items) if (i.key) { expr(i.key); expr(i.value); emit("add2", 3); } else { expr(i.value); emit("merge"); } }
          else { for (const i of e.items) { expr(i.key!); expr(i.value); } emit("dict", e.items.length); }
          return;
        case "comp": {
          const line = e.line;
          emit(e.kind === "dict" ? "dict" : e.kind === "set" ? "set" : "list", 0);
          const level = (n: number) => {
            if (n === e.loops.length) { expr(e.item); if (e.value) { expr(e.value); emit("add2", 2 + n + 1); } else emit("add", 1 + n + 1); return; }
            const l = e.loops[n];
            expr(l.iter); emit("iter");
            const start = steps.length, next = jump("next");
            assign(l.target);
            const skips = l.ifs.map((x) => { expr(x); return jump("jf"); });
            level(n + 1);
            land(...skips); at = line; jump("jmp", start); land(next);
          };
          level(0);
          if (e.kind === "gen") emit("iter");
          return;
        }
        case "bin": expr(e.a); expr(e.b); at = e.line; emit("bin", e.op, false); return;
        case "unary": {
          // -5 is a number, not something to work out each time.
          if (e.op === "-" && (e.a.k === "int" || e.a.k === "float")) { emit("const", e.a.k === "int" ? (e.a.v === 0 ? 0 : -e.a.v) : flt(-e.a.v)); return; }
          expr(e.a); at = e.line; emit(e.op === "not" ? "not" : "unary", e.op); return;
        }
        case "bool": { const outs: Step[] = []; e.items.forEach((x, i) => { expr(x); if (i < e.items.length - 1) outs.push(jump(e.op === "and" ? "jfkeep" : "jtkeep")); }); land(...outs); return; }
        case "compare": {
          const outs: Step[] = [];
          expr(e.first);
          e.rest.forEach((r, i) => {
            expr(r.e); at = e.line;
            if (i === e.rest.length - 1) { emit("cmp", r.op); return; }
            emit("dup"); emit("roll3"); emit("cmp", r.op); outs.push(jump("jfkeep"));
          });
          if (outs.length) { const done = jump("jmp"); land(...outs); emit("swap"); emit("pop"); land(done); }
          return;
        }
        case "cond": { expr(e.test); const no = jump("jf"); expr(e.yes); const done = jump("jmp"); land(no); expr(e.no); land(done); return; }
        case "call": {
          if (e.fn.k === "attr" && !e.args.some((a) => a.star)) { const { of, name: method, line } = e.fn; expr(of); call(e.args, (n, names) => { at = line; emit("callm", { name: method, names }, n + (names?.length ?? 0)); }); return; }
          expr(e.fn); call(e.args, (n, names) => { at = e.line; emit("call", names, n + (names?.length ?? 0)); });
          return;
        }
        case "attr": expr(e.of); at = e.line; emit("attr", e.name); return;
        case "index": expr(e.of); expr(e.at); at = e.line; emit("item"); return;
        case "slice": for (const x of [e.from, e.to, e.step]) if (x) expr(x); else emit("const", null); emit("slice"); return;
        case "lambda": make(e, "lambda", e.params, e.body, "def"); return;
        case "walrus": expr(e.value); emit("dup"); store(e.id); return;
        case "star": throw new CodeError("A * only works inside a list or a function call", e.line);
      }
    }
    function assign(e: Expr): void {
      const line = at;
      switch (e.k) {
        case "name": store(e.id); return;
        case "attr": expr(e.of); emit("setattr", e.name); return;
        case "index": expr(e.of); expr(e.at); at = line; emit("setitem"); return;
        case "tuple": case "list": {
          const star = e.items.findIndex((x) => x.k === "star");
          if (e.items.filter((x) => x.k === "star").length > 1) throw new CodeError("Only one name can have a * in front of it", e.line);
          emit("unpack", e.items.length, star);
          for (const x of e.items) assign(x.k === "star" ? x.of : x);
          return;
        }
        default: throw new CodeError("The left side of = has to be a variable", e.line);
      }
    }
    /** Undoes what the blocks around a break, continue or return have set up, from the inside out. */
    const leave = (until: number) => {
      const all = blocks.slice();
      for (let i = all.length - 1; i > until; i--) {
        const b = all[i];
        blocks.length = i;
        if (b.k === "try") emit("endtry"); else if (b.k === "except") emit("handled"); else if (b.k === "hold") emit("pop"); else if (b.k === "finally") { emit("endtry"); run(b.body); }
        else if (b.k === "loop" && b.iter && until >= 0) emit("pop");
      }
      blocks.length = 0; blocks.push(...all);
    };
    const loop = (word: string, line: number) => { for (let i = blocks.length - 1; i >= 0; i--) if (blocks[i].k === "loop") return i; throw new CodeError(`${word} only works inside a loop`, line); };
    const looped = (iter: boolean, body: Stmt[], start: number) => {
      const b: Block = { k: "loop", breaks: [], nexts: [], iter };
      blocks.push(b); run(body); blocks.pop();
      for (const n of b.nexts) n.a = start;
      jump("jmp", start);
      return b.breaks;
    };
    const run = (list: Stmt[]) => list.forEach(stmt);
    function stmt(s: Stmt): void {
      at = s.line;
      switch (s.k) {
        case "pass": case "global": case "nonlocal":
          if (s.k === "nonlocal") for (const n of s.names) if (!scope.free.has(n)) throw new CodeError(`nonlocal is for a variable of a surrounding function, and there is no "${n}" there. For one outside every function, use global.`, s.line);
          return;
        case "expr": expr(s.e); emit("pop"); return;
        case "assign": expr(s.value); at = s.line; s.targets.forEach((t, i) => { if (i < s.targets.length - 1) emit("dup"); assign(t); }); return;
        case "aug": {
          const t = s.target;
          if (t.k === "name") { load(t.id); expr(s.value); at = s.line; emit("bin", s.op, true); store(t.id); }
          else if (t.k === "attr") { expr(t.of); emit("dup"); emit("attr", t.name); expr(s.value); at = s.line; emit("bin", s.op, true); emit("swap"); emit("setattr", t.name); }
          else if (t.k === "index") { expr(t.of); expr(t.at); emit("dup2"); emit("item"); expr(s.value); at = s.line; emit("bin", s.op, true); emit("roll3"); emit("setitem"); }
          return;
        }
        case "del": for (const t of s.targets) { if (t.k === "name") { const w = where(t.id); emit("del", w.set, w.i); steps.at(-1)!.b = { i: w.i, name: t.id }; } else if (t.k === "index") { expr(t.of); expr(t.at); emit("delitem"); } else if (t.k === "attr") { expr(t.of); emit("delattr", t.name); } else throw new CodeError("del removes a variable or an item", s.line); } return;
        case "return":
          if (kind !== "def") throw new CodeError("return only works inside a function", s.line);
          if (s.value) expr(s.value); else emit("const", null);
          leave(-1); emit("return"); return;
        case "break": { const i = loop("break", s.line), b = blocks[i] as Extract<Block, { k: "loop" }>; leave(i); if (b.iter) emit("pop"); b.breaks.push(jump("jmp")); return; }
        case "continue": { const i = loop("continue", s.line); leave(i); (blocks[i] as Extract<Block, { k: "loop" }>).nexts.push(jump("jmp")); return; }
        case "raise": if (s.value) { expr(s.value); at = s.line; emit("raise"); } else emit("again"); return;
        case "assert": { expr(s.test); const ok = jump("jt"); if (s.message) expr(s.message); at = s.line; emit("failed", !!s.message); land(ok); return; }
        case "import": for (const i of s.items) { emit("import", i.module, !i.as); store(i.as ?? i.module.split(".")[0]); } return;
        case "from":
          for (const i of s.names) {
            if (i.name === "*") { for (const n of known.exports(s.module)) { emit("from", s.module, n); store(n); } if (!known.exports(s.module).length) { emit("import", s.module); emit("pop"); } }
            else { emit("from", s.module, i.name); store(i.as ?? i.name); }
          }
          return;
        case "if": { expr(s.test); const no = jump("jf"); run(s.yes); if (!s.no.length) { land(no); return; } const done = jump("jmp"); land(no); run(s.no); land(done); return; }
        case "while": {
          const start = steps.length, forever = s.test.k === "const" && s.test.v === true;
          let out: Step | null = null;
          if (!forever) { expr(s.test); out = jump("jf"); }
          const breaks = looped(false, s.body, start);
          if (out) land(out);
          run(s.other); land(...breaks);
          return;
        }
        case "for": {
          expr(s.iter); at = s.line; emit("iter");
          const start = steps.length, next = jump("next");
          assign(s.target);
          const breaks = looped(true, s.body, start);
          land(next); run(s.other); land(...breaks);
          return;
        }
        case "def": s.decorators.forEach(expr); make(s, s.name, s.params, s.body, "def"); s.decorators.forEach(() => emit("call", null, 1)); store(s.name); return;
        case "class": s.decorators.forEach(expr); s.bases.forEach(expr); make(s, s.name, [], s.body, "class"); emit("class", s.name, s.bases.length); s.decorators.forEach(() => emit("call", null, 1)); store(s.name); return;
        case "try": {
          const guard = s.last.length ? jump("try") : null;
          if (guard) blocks.push({ k: "finally", body: s.last });
          if (s.excepts.length) {
            const t = jump("try"), ends: Step[] = [];
            blocks.push({ k: "try" }); run(s.body); blocks.pop();
            emit("endtry"); run(s.other); ends.push(jump("jmp"));
            land(t);
            s.excepts.forEach((x, i) => {
              at = x.line;
              if (!x.types && i < s.excepts.length - 1) throw new CodeError("An except with nothing after it catches everything, so it has to be the last one", x.line);
              let no: Step | null = null;
              if (x.types) { emit("dup"); expr(x.types); emit("matches"); no = jump("jf"); }
              emit("handling");
              if (x.name) store(x.name); else emit("pop");
              blocks.push({ k: "except" }); run(x.body); blocks.pop();
              emit("handled"); ends.push(jump("jmp"));
              if (no) land(no);
            });
            emit("reraise"); land(...ends);
          } else run(s.body);
          if (guard) {
            blocks.pop(); emit("endtry"); run(s.last);
            const done = jump("jmp");
            land(guard); blocks.push({ k: "hold" }); run(s.last); blocks.pop(); emit("reraise"); land(done);
          }
          return;
        }
      }
    }
    if (Array.isArray(body)) { run(body); emit("const", null); } else expr(body);
    emit("return");
    const given = ps.filter((p) => !p.star), rest = ps.find((p) => p.star === 1), names = ps.find((p) => p.star === 2);
    return {
      name, steps, slots: slots.size, kind, inputs: given.map((p) => ({ name: p.name, named: !!p.named })), rest: rest ? slots.get(rest.name)! : null, names: names ? slots.get(names.name)! : null,
      shared: [...scope.shared].map((n) => slots.get(n)!).filter((n) => n !== undefined), labels: [...slots.keys()],
    };
  }
  const main = build("<module>", top, "module", [], tree, 1);
  return { main, globals: [...globals.keys()], tree };
}
/** A constant as the machine holds it. */
export type Const = V;
