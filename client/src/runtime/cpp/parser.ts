import { CodeError } from "../errors";
import { HEADERS, isLibraryType, libraryOf, missingInclude, type LibraryType } from "../libraries";
import { lex, type Token } from "./lexer";
import type { Target } from "./target";

export type Scalar = "void" | "bool" | "char" | "i8" | "u8" | "i16" | "u16" | "i32" | "u32" | "float" | "double" | "String" | "cstr" | LibraryType;
export type Type = Scalar | { of: Type; len: number | null };

type At = { line: number };
export type Expr = At & (
  | { k: "num"; v: number; t: Scalar } | { k: "str"; v: string } | { k: "id"; name: string }
  | { k: "bin" | "logic"; op: string; a: Expr; b: Expr } | { k: "un"; op: string; a: Expr }
  | { k: "inc"; delta: 1 | -1; post: boolean; a: Expr } | { k: "assign"; op: string; to: Expr; v: Expr }
  | { k: "cond"; c: Expr; a: Expr; b: Expr } | { k: "index"; a: Expr; i: Expr }
  | { k: "call"; name: string; args: Expr[] } | { k: "method"; obj: Expr; name: string; args: Expr[] }
  /** One value inside a library's reading, such as a.acceleration.x. */
  | { k: "member"; obj: Expr; name: string } | { k: "addr"; a: Expr }
  | { k: "cast"; t: Scalar; a: Expr } | { k: "sizeof"; a: Expr | Type } | { k: "comma"; a: Expr; b: Expr });
export type Init = Expr | { k: "list"; items: Init[]; line: number };
export type Decl = At & { name: string; base: Scalar; dims: (Expr | null)[]; init?: Init; /** What a library object is created with. */ args?: Expr[]; isConst: boolean; isStatic: boolean };
export type Stmt = At & (
  | { k: "expr"; e: Expr } | { k: "decl"; ds: Decl[] } | { k: "block"; body: Stmt[] } | { k: "if"; c: Expr; a: Stmt; b?: Stmt }
  | { k: "while"; c: Expr; body: Stmt } | { k: "do"; c: Expr; body: Stmt } | { k: "for"; init?: Stmt; c?: Expr; step?: Expr; body: Stmt }
  | { k: "switch"; v: Expr; cases: { v: Expr | null; body: Stmt[]; line: number }[] } | { k: "break" | "continue" } | { k: "return"; v?: Expr });
export type Fn = At & { name: string; ret: Scalar; params: { name: string; type: Type }[]; body: Stmt[] };
export type Program = { headers: string[]; decls: Decl[]; enums: { name: string; v?: Expr; line: number }[]; fns: Fn[]; order: ({ decl: Decl } | { enumIndex: number })[] };

const TYPES: Record<string, Scalar> = {
  void: "void", bool: "bool", boolean: "bool", char: "char", byte: "u8", int: "i16", word: "u16", short: "i16", long: "i32", float: "float", double: "float",
  String: "String", int8_t: "i8", uint8_t: "u8", int16_t: "i16", uint16_t: "u16", int32_t: "i32", uint32_t: "u32", size_t: "u16",
};
const REFUSED: Record<string, string> = {
  struct: "struct isn't supported in ProtoLab yet. Use separate variables or arrays.",
  class: "class isn't supported in ProtoLab. Use functions and variables.",
  template: "template isn't supported in ProtoLab.", typedef: "typedef isn't supported in ProtoLab.", union: "union isn't supported in ProtoLab.",
  goto: "goto isn't supported in ProtoLab. Use a loop or a function.", auto: "auto isn't supported in ProtoLab. Write the type, such as int.",
  new: "new isn't supported in ProtoLab.", namespace: "namespace isn't supported in ProtoLab.",
};
const LEVELS = [["||"], ["&&"], ["|"], ["^"], ["&"], ["==", "!="], ["<", ">", "<=", ">="], ["<<", ">>"], ["+", "-"], ["*", "/", "%"]];
const ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>="]);

export function parse(src: string, target: Target): Program {
  const { toks, headers } = lex(src, target);
  const types: Record<string, Scalar> = { ...TYPES, int: target.int, size_t: target.uint, double: target.double, ...Object.fromEntries(headers.flatMap((h) => (HEADERS[h]?.types ?? []).filter((t) => !["TwoWire", "IrReceiver"].includes(t)).map((t) => [t, t]))) };
  const enumTypes = new Set<string>();
  let p = 0;
  const cur = () => toks[p];
  const is = (t: string) => cur().text === t && (cur().kind === "op" || cur().kind === "id");
  const accept = (t: string) => (is(t) ? (p++, true) : false);
  const show = (t: Token) => (t.kind === "eof" ? t.text : t.kind === "str" ? `"${t.text}"` : t.text);
  const expect = (t: string): Token => {
    if (is(t)) return toks[p++];
    // A missing ; or ) belongs to the line where it should have been, not where the next token happens to be.
    const prev = toks[Math.max(0, p - 1)];
    throw new CodeError(p ? `Missing ${t} after ${show(prev)}` : `Expected ${t}`, prev.line);
  };
  const ident = (what: string): Token => {
    if (cur().kind !== "id") throw new CodeError(`Expected ${what} but found ${show(cur())}`, cur().line);
    return toks[p++];
  };
  const refuse = () => { if (cur().kind === "id" && Object.hasOwn(REFUSED, cur().text)) throw new CodeError(REFUSED[cur().text], cur().line);
    const need = cur().kind === "id" && !Object.hasOwn(types, cur().text) && toks[p + 1]?.kind === "id" && (target.refused[cur().text] ?? missingInclude(cur().text, target.headers));
    if (need) throw new CodeError(need, cur().line);
  };

  const isType = (t = cur()) => t.kind === "id" && (Object.hasOwn(types, t.text) || enumTypes.has(t.text) || ["const", "static", "volatile", "unsigned", "signed"].includes(t.text));

  function typeSpec() {
    let isConst = false, isStatic = false, unsigned = false, sized = false, base: Scalar | null = null;
    const line = cur().line;
    for (;;) {
      const t = cur().text;
      if (accept("const")) isConst = true;
      else if (accept("static")) isStatic = true;
      else if (accept("volatile")) continue;
      else if (accept("unsigned")) unsigned = sized = true;
      else if (accept("signed")) sized = true;
      else if (cur().kind === "id" && !base && enumTypes.has(t)) { p++; base = target.int; }
      else if (cur().kind === "id" && Object.hasOwn(types, t) && (!base || (["long", "short"].includes(toks[p - 1].text) && ["int", "long"].includes(t)))) {
        if (base && t === "long") throw new CodeError("long long isn't supported. Use long.", line);
        p++;
        base = base ?? types[t];
      } else break;
    }
    if (!base && !sized) throw new CodeError(`Expected a type but found ${show(cur())}`, line);
    base ??= target.int;
    if (unsigned) base = ({ i16: "u16", i32: "u32", char: "u8" } as Partial<Record<Scalar, Scalar>>)[base] ?? base;
    if (accept("*")) {
      if (base !== "char") throw new CodeError("Pointers aren't supported, except const char* for text.", line);
      base = "cstr";
      isConst = accept("const"); // const char* can be re-pointed; only a trailing const locks it
    }
    if (is("&")) throw new CodeError("Reference parameters (&) aren't supported. Return a value or use a global variable.", line);
    return { base, isConst, isStatic, line };
  }

  function dims(): (Expr | null)[] {
    const d: (Expr | null)[] = [];
    while (accept("[")) { d.push(is("]") ? null : expr()); expect("]"); }
    return d;
  }
  function init(): Init {
    const line = cur().line;
    if (!accept("{")) return assignment();
    const items: Init[] = [];
    while (!is("}")) { items.push(init()); if (!accept(",")) break; }
    expect("}");
    return { k: "list", items, line };
  }
  function declarators(spec: ReturnType<typeof typeSpec>, first?: Token): Decl[] {
    const ds: Decl[] = [];
    if (spec.base === "void") throw new CodeError("A variable can't have the type void", spec.line);
    do {
      const n = first ?? ident("a variable name");
      first = undefined;
      const d: Decl = { name: n.text, line: n.line, base: spec.base, dims: dims(), isConst: spec.isConst, isStatic: spec.isStatic };
      accept("PROGMEM"); // only says where the board stores it
      if (isLibraryType(spec.base)) {
        if (d.dims.length) throw new CodeError(`ProtoLab can't make an array of ${spec.base} objects yet. Give each one its own name.`, n.line);
        if (is("=")) throw new CodeError(`${spec.base} isn't a value you can set with =. Create it like this: ${libraryOf(spec.base)!.example}`, n.line);
        d.args = accept("(") ? argList() : [];
        ds.push(d);
        continue;
      }
      if (accept("=")) d.init = init();
      else if (is("{")) d.init = init();
      else if (accept("(")) { d.init = expr(); expect(")"); }
      ds.push(d);
    } while (accept(","));
    expect(";");
    return ds;
  }

  function primary(): Expr {
    refuse();
    const t = cur(), line = t.line;
    if (t.kind === "num") { p++; return { k: "num", ...number(t, target), line }; }
    if (t.kind === "chr") { p++; return { k: "num", v: t.text.charCodeAt(0), t: "char", line }; }
    if (t.kind === "str") { let v = ""; while (cur().kind === "str") v += toks[p++].text; return { k: "str", v, line }; }
    if (accept("(")) { const e = expr(); expect(")"); return e; }
    if (isType()) {
      const { base } = typeSpec();
      if (isLibraryType(base)) throw new CodeError(`Create the ${base} above setup(), with a name of its own`, line);
      expect("(");
      const args = argList();
      if (base === "String") return { k: "call", name: "String", args, line };
      if (args.length !== 1) throw new CodeError("A conversion takes exactly one value", line);
      return { k: "cast", t: base, a: args[0], line };
    }
    if (t.kind === "id") {
      p++;
      return accept("(") ? { k: "call", name: t.text, args: argList(), line } : { k: "id", name: t.text, line };
    }
    const prev = toks[Math.max(0, p - 1)];
    throw new CodeError(`Expected a value after ${show(prev)} but found ${show(t)}`, prev.line);
  }
  function argList(): Expr[] {
    const args: Expr[] = [];
    if (!is(")")) do args.push(assignment()); while (accept(","));
    expect(")");
    return args;
  }
  function postfix(): Expr {
    let e = primary();
    for (;;) {
      const line = cur().line;
      if (accept("[")) { const i = expr(); expect("]"); e = { k: "index", a: e, i, line }; }
      else if (accept(".")) { const n = ident("a function name"); e = accept("(") ? { k: "method", obj: e, name: n.text, args: argList(), line } : { k: "member", obj: e, name: n.text, line }; }
      else if (is("->") || is("::")) throw new CodeError(`${cur().text} isn't supported in ProtoLab`, line);
      else if (accept("++")) e = { k: "inc", delta: 1, post: true, a: e, line };
      else if (accept("--")) e = { k: "inc", delta: -1, post: true, a: e, line };
      else return e;
    }
  }
  function unary(): Expr {
    const line = cur().line;
    if (accept("++")) return { k: "inc", delta: 1, post: false, a: unary(), line };
    if (accept("--")) return { k: "inc", delta: -1, post: false, a: unary(), line };
    for (const op of ["!", "-", "+", "~"]) if (accept(op)) return { k: "un", op, a: unary(), line };
    if (is("&") && toks[p + 1].kind === "id") { p++; return { k: "addr", a: postfix(), line }; }
    if (is("*") || is("&")) throw new CodeError("Pointers aren't supported in ProtoLab", line);
    if (accept("sizeof")) {
      expect("(");
      const a = isType() ? typeSpec().base : expr();
      expect(")");
      return { k: "sizeof", a, line };
    }
    if (is("(") && isType(toks[p + 1])) { p++; const { base } = typeSpec(); expect(")"); return { k: "cast", t: base, a: unary(), line }; }
    return postfix();
  }
  function binary(level: number): Expr {
    if (level === LEVELS.length) return unary();
    let a = binary(level + 1);
    while (cur().kind === "op" && LEVELS[level].includes(cur().text)) {
      const { text: op, line } = toks[p++];
      a = { k: level < 2 ? "logic" : "bin", op, a, b: binary(level + 1), line };
    }
    return a;
  }
  function assignment(): Expr {
    const a = binary(0), line = cur().line;
    if (accept("?")) { const x = expr(); expect(":"); return { k: "cond", c: a, a: x, b: assignment(), line }; }
    if (cur().kind === "op" && ASSIGN.has(cur().text)) { const op = toks[p++].text.slice(0, -1); return { k: "assign", op, to: a, v: assignment(), line }; }
    return a;
  }
  function expr(): Expr {
    let a = assignment();
    while (is(",")) { const { line } = toks[p++]; a = { k: "comma", a, b: assignment(), line }; }
    return a;
  }

  function block(): Stmt[] {
    const open = expect("{");
    const body: Stmt[] = [];
    while (!is("}")) {
      if (cur().kind === "eof") throw new CodeError("This { is never closed. Add a matching }", open.line);
      body.push(statement());
    }
    p++;
    return body;
  }
  const paren = () => { expect("("); const e = expr(); expect(")"); return e; };
  function statement(): Stmt {
    refuse();
    const line = cur().line;
    if (is("{")) return { k: "block", body: block(), line };
    if (accept(";")) return { k: "block", body: [], line };
    if (accept("if")) { const c = paren(), a = statement(); return { k: "if", c, a, b: accept("else") ? statement() : undefined, line }; }
    if (accept("while")) return { k: "while", c: paren(), body: statement(), line };
    if (accept("do")) { const body = statement(); expect("while"); const c = paren(); expect(";"); return { k: "do", c, body, line }; }
    if (accept("for")) {
      expect("(");
      let first: Stmt | undefined;
      if (!accept(";")) { if (isType()) first = { k: "decl", ds: declarators(typeSpec()), line }; else { first = { k: "expr", e: expr(), line }; expect(";"); } }
      const c = is(";") ? undefined : expr(); expect(";");
      const step = is(")") ? undefined : expr(); expect(")");
      return { k: "for", init: first, c, step, body: statement(), line };
    }
    if (accept("switch")) {
      const v = paren(), cases: { v: Expr | null; body: Stmt[]; line: number }[] = [];
      expect("{");
      while (!accept("}")) {
        const at = cur().line;
        if (accept("case")) cases.push({ v: assignment(), body: [], line: at });
        else if (accept("default")) cases.push({ v: null, body: [], line: at });
        else if (cases.length && cur().kind !== "eof") { cases[cases.length - 1].body.push(statement()); continue; }
        else throw new CodeError("Expected case or default inside switch", at);
        expect(":");
      }
      return { k: "switch", v, cases, line };
    }
    if (accept("break")) { expect(";"); return { k: "break", line }; }
    if (accept("continue")) { expect(";"); return { k: "continue", line }; }
    if (accept("return")) { const v = is(";") ? undefined : expr(); expect(";"); return { k: "return", v, line }; }
    if (accept("else")) throw new CodeError("This else has no matching if. Check for a stray ; or } above it.", line);
    if (isType() && !(toks[p + 1].text === "(")) return { k: "decl", ds: declarators(typeSpec()), line };
    const e = expr();
    expect(";");
    return { k: "expr", e, line };
  }

  const prog: Program = { headers, decls: [], enums: [], fns: [], order: [] };
  while (cur().kind !== "eof") {
    refuse();
    const line = cur().line;
    if (accept(";")) continue;
    if (accept("enum")) {
      accept("class");
      if (!is("{")) enumTypes.add(ident("a name").text);
      expect("{");
      while (!is("}")) {
        const n = ident("a name");
        prog.order.push({ enumIndex: prog.enums.length });
        prog.enums.push({ name: n.text, v: accept("=") ? assignment() : undefined, line: n.line });
        if (!accept(",")) break;
      }
      expect("}"); expect(";");
      continue;
    }
    if (!isType()) throw new CodeError(is("}") ? "There is an extra } here" : `${show(cur())} can't go here. Code must be inside a function such as setup() or loop().`, line);
    const spec = typeSpec(), name = ident("a name");
    // `int x(3);` is a variable; `int f(int a)` and `int f()` are functions.
    if (is("(") && (toks[p + 1].text === ")" || isType(toks[p + 1]))) {
      p++;
      const params: Fn["params"] = [];
      if (is("void") && toks[p + 1].text === ")") p++;
      if (!is(")")) do {
        const s = typeSpec();
        if (isLibraryType(s.base)) throw new CodeError(`A ${s.base} can't be passed into a function. Use it by name instead: it is visible everywhere when you create it above setup().`, line);
        const pn = cur().kind === "id" ? toks[p++].text : `(unnamed ${params.length})`;
        const ds = dims();
        params.push({ name: pn, type: ds.reduceRight<Type>((of) => ({ of, len: null }), s.base) });
      } while (accept(","));
      expect(")");
      if (accept(";")) continue;
      prog.fns.push({ name: name.text, ret: spec.base, params, body: block(), line });
    } else for (const d of declarators(spec, name)) { prog.decls.push(d); prog.order.push({ decl: d }); }
  }
  return prog;
}

function number(t: Token, { wide, double }: Target): { v: number; t: Scalar } {
  const hex = /^0[xX]/.test(t.text);
  const m = (hex ? /^(0[xX][\da-fA-F]+)([uUlL]*)$/ : /^(.*?)([uUlLfF]*)$/).exec(t.text)!;
  const suffix = m[2].toLowerCase();
  if (!hex && !/^0[bB]/.test(m[1]) && (/[.eE]/.test(m[1]) || suffix.includes("f"))) return double === "double" && !suffix.includes("f") ? { v: Number(m[1]), t: double } : { v: Math.fround(Number(m[1])), t: "float" };
  const v = /^0\d+$/.test(m[1]) ? parseInt(m[1], 8) : Number(m[1]);
  if (!(v <= 4294967295)) throw new CodeError(`${t.text} is too large for any whole-number type`, t.line);
  if (wide) return { v, t: suffix.includes("u") || v > 2147483647 ? "u32" : "i32" };
  const based = /^0/.test(m[1]);
  if (suffix.includes("u")) return { v, t: v > 65535 || suffix.includes("l") ? "u32" : "u16" };
  if (suffix.includes("l") || v > 65535 || (v > 32767 && !based)) return { v, t: v > 2147483647 ? "u32" : "i32" };
  return { v, t: v > 32767 ? "u16" : "i16" };
}
