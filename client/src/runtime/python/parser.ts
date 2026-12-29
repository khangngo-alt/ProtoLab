import { CodeError } from "../errors";
import { lex, type FPart, type Token } from "./lexer";

export type Expr = { line: number } & (
  | { k: "int"; v: number | bigint } | { k: "float"; v: number } | { k: "str"; v: string } | { k: "bytes"; v: number[] } | { k: "const"; v: true | false | null }
  | { k: "fstr"; parts: (string | { expr: Expr; conv?: string; spec?: Expr; echo?: string })[] }
  | { k: "name"; id: string } | { k: "list" | "tuple" | "set"; items: Expr[] } | { k: "dict"; items: { key: Expr | null; value: Expr }[] }
  | { k: "comp"; kind: "list" | "set" | "dict" | "gen"; item: Expr; value?: Expr; loops: { target: Expr; iter: Expr; ifs: Expr[] }[] }
  | { k: "bin"; op: string; a: Expr; b: Expr } | { k: "unary"; op: string; a: Expr } | { k: "bool"; op: "and" | "or"; items: Expr[] }
  | { k: "compare"; first: Expr; rest: { op: string; e: Expr }[] } | { k: "cond"; test: Expr; yes: Expr; no: Expr }
  | { k: "call"; fn: Expr; args: Arg[] } | { k: "attr"; of: Expr; name: string } | { k: "index"; of: Expr; at: Expr }
  | { k: "slice"; from: Expr | null; to: Expr | null; step: Expr | null } | { k: "lambda"; params: Param[]; body: Expr } | { k: "star"; of: Expr } | { k: "walrus"; id: string; value: Expr });
export interface Arg { value: Expr; name?: string; /** 1 for *args, 2 for **kwargs. */ star?: 1 | 2 }
export interface Param { name: string; value?: Expr; star?: 1 | 2; /** Comes after a *, so it can only be given by name. */ named?: boolean }
export interface Except { types: Expr | null; name?: string; body: Stmt[]; line: number }
export type Stmt = { line: number } & (
  | { k: "expr"; e: Expr } | { k: "assign"; targets: Expr[]; value: Expr } | { k: "aug"; target: Expr; op: string; value: Expr }
  | { k: "del"; targets: Expr[] } | { k: "pass" | "break" | "continue" } | { k: "return"; value: Expr | null } | { k: "raise"; value: Expr | null }
  | { k: "global" | "nonlocal"; names: string[] } | { k: "import"; items: { module: string; as?: string }[] } | { k: "from"; module: string; names: { name: string; as?: string }[] }
  | { k: "if"; test: Expr; yes: Stmt[]; no: Stmt[] } | { k: "while"; test: Expr; body: Stmt[]; other: Stmt[] } | { k: "for"; target: Expr; iter: Expr; body: Stmt[]; other: Stmt[] }
  | { k: "def"; name: string; params: Param[]; body: Stmt[]; decorators: Expr[] } | { k: "class"; name: string; bases: Expr[]; body: Stmt[]; decorators: Expr[] }
  | { k: "try"; body: Stmt[]; excepts: Except[]; other: Stmt[]; last: Stmt[] } | { k: "assert"; test: Expr; message: Expr | null });

const COMPARE = new Set(["<", ">", "==", "!=", "<=", ">="]);
const LEVELS = [["|"], ["^"], ["&"], ["<<", ">>"], ["+", "-"], ["*", "/", "//", "%", "@"]];
const TARGETS = new Set(["name", "attr", "index", "tuple", "list", "star"]);

class Parser {
  private i = 0;
  constructor(private readonly t: Token[]) {}
  private get at() { return this.t[this.i]; }
  /** What comes next. A method, so that TypeScript knows it changes. */
  private kind(): Token["k"] { return this.at.k; }
  private is(v: string, ahead = 0) { const x = this.t[this.i + ahead]; return !!x && (x.k === "op" || x.k === "word") && x.v === v; }
  private take(v: string) { if (!this.is(v)) return false; this.i++; return true; }
  private fail(message: string, line = this.at.line): never { throw new CodeError(message, line); }
  private show(t = this.at): string { return t.k === "newline" || t.k === "end" ? "the end of the line" : t.k === "indent" || t.k === "dedent" ? "a change of indentation" : t.k === "str" || t.k === "fstr" ? "text in quotes" : t.k === "bytes" ? "bytes" : String((t as { v: unknown }).v); }
  private want(v: string, why: string) { if (!this.take(v)) this.fail(`${why}, but found ${this.show()}`, this.at.k === "newline" ? this.at.line : undefined); }
  private name(what: string): string {
    const t = this.at;
    if (t.k === "word") this.fail(`"${t.v}" means something special in Python, so it can't be used as ${what}`);
    if (t.k !== "name") this.fail(`Expected ${what} here, but found ${this.show()}`);
    this.i++;
    return (t as { v: string }).v;
  }

  module(): Stmt[] {
    const out: Stmt[] = [];
    while (this.at.k !== "end") {
      if (this.at.k === "indent") this.fail("This line is indented, but nothing above it opens a block. Move it to the left.");
      if (this.at.k === "newline" || this.at.k === "dedent") { this.i++; continue; }
      out.push(...this.statement());
    }
    return out;
  }
  /** For the inside of an f-string's braces. */
  only(): Expr { const e = this.tuple(); if (this.at.k !== "end") this.fail(`This part of the f-string doesn't make sense at ${this.show()}`); return e; }

  private block(after: string): Stmt[] {
    const line = this.at.line;
    if (!this.take(":")) {
      if (this.is("=")) this.fail("= stores a value. To check whether two things are equal, use ==");
      if (this.is("{")) this.fail("Python doesn't use { } for blocks. End the line with a colon and indent the lines below it.");
      this.fail(this.at.k === "newline" ? `This ${after} line needs a colon at the end` : `Expected a colon after this ${after}, but found ${this.show()}`, line);
    }
    if (this.at.k !== "newline") return this.simple();
    this.i++;
    if (this.kind() !== "indent") this.fail(`The lines that belong to the "${after}" on line ${line} have to be indented by four spaces`, this.kind() === "end" ? line : undefined);
    this.i++;
    const out: Stmt[] = [];
    while (this.kind() !== "dedent" && this.kind() !== "end") {
      if (this.at.k === "newline") { this.i++; continue; }
      if (this.at.k === "indent") this.fail("This line is indented further than the one above it, but nothing above opens a new block");
      out.push(...this.statement());
    }
    if (this.kind() === "dedent") this.i++;
    return out;
  }

  private statement(): Stmt[] {
    const { line } = this.at, t = this.at;
    if (t.k === "op" && t.v === "@") {
      const decorators: Expr[] = [];
      while (this.take("@")) { decorators.push(this.expr()); if (this.at.k === "newline") this.i++; }
      const s = this.is("def") || this.is("class") ? this.statement()[0] : this.fail("A line starting with @ has to be followed by def or class");
      return [{ ...s, decorators } as Stmt];
    }
    if (t.k !== "word") return this.simple();
    switch (t.v) {
      case "if": case "elif": {
        if (t.v === "elif") this.fail("elif has to come right after an if block, at the same indentation");
        return [this.branch("if")];
      }
      case "else": return this.fail("else has to come right after an if, for, while or try block, at the same indentation");
      case "except": case "finally": return this.fail(`${t.v} has to come after a try block, at the same indentation`);
      case "while": { this.i++; const test = this.expr(true), body = this.block("while"); return [{ k: "while", line, test, body, other: this.otherwise() }]; }
      case "for": {
        this.i++;
        const target = this.targets("in"); this.want("in", "A for line reads: for item in things:");
        const iter = this.tuple(), body = this.block("for");
        return [{ k: "for", line, target, iter, body, other: this.otherwise() }];
      }
      case "def": {
        this.i++;
        const name = this.name("a function's name"); this.want("(", "A function's name is followed by brackets: def name():");
        const params = this.params(")"); this.want(")", "Expected ) after the function's inputs");
        if (this.take("->")) this.expr();
        return [{ k: "def", line, name, params, body: this.block("def"), decorators: [] }];
      }
      case "class": {
        this.i++;
        const name = this.name("a class's name"), bases: Expr[] = [];
        if (this.take("(")) { while (!this.is(")")) { bases.push(this.expr()); if (!this.take(",")) break; } this.want(")", "Expected ) after the class it builds on"); }
        return [{ k: "class", line, name, bases, body: this.block("class"), decorators: [] }];
      }
      case "try": {
        this.i++;
        const body = this.block("try"), excepts: Except[] = [];
        while (this.is("except")) {
          const at = this.at.line; this.i++;
          const types = this.is(":") ? null : this.expr(), name = this.take("as") ? this.name("a name for the error") : undefined;
          excepts.push({ types, line: at, ...(name && { name }), body: this.block("except") });
        }
        const other = excepts.length ? this.otherwise() : [], last = this.take("finally") ? this.block("finally") : [];
        if (!excepts.length && !last.length) this.fail("A try block needs an except block after it, at the same indentation", line);
        return [{ k: "try", line, body, excepts, other, last }];
      }
      case "with": {
        this.i++;
        const items: { of: Expr; as?: Expr }[] = [];
        do { const of = this.expr(); items.push({ of, ...(this.take("as") && { as: this.expr() }) }); } while (this.take(","));
        return this.within(items, this.block("with"), line);
      }
      case "async": case "await": return this.fail("ProtoLab doesn't have async. To do several things at once, compare time.ticks_ms() with when each one last happened.");
      default: return this.simple();
    }
  }
  private withs = 0;
  /** `with x as y:` opens x first and always closes it. After a mistake, __exit__ hears about it and may answer that it is dealt with. */
  private within([first, ...more]: { of: Expr; as?: Expr }[], body: Stmt[], line: number): Stmt[] {
    const n = this.withs++, id = `%with${n}`, oops: Expr = { k: "name", id: `%oops${n}`, line }, fine: Expr = { k: "name", id: `%fine${n}`, line }, held: Expr = { k: "name", id, line }, none: Expr = { k: "const", v: null, line };
    const ask = (name: string, args: Expr[]): Expr => ({ k: "call", line, fn: { k: "attr", of: held, name, line }, args: args.map((value) => ({ value })) }), open = ask("__enter__", []);
    return [
      { k: "assign", line, targets: [held], value: first.of }, first.as ? { k: "assign", line, targets: [first.as], value: open } : { k: "expr", line, e: open },
      { k: "assign", line, targets: [fine], value: { k: "const", v: true, line } },
      {
        k: "try", line, excepts: [], other: [], last: [{ k: "if", line, test: fine, yes: [{ k: "expr", line, e: ask("__exit__", [none, none, none]) }], no: [] }],
        body: [{
          k: "try", line, body: more.length ? this.within(more, body, line) : body, other: [], last: [], excepts: [{
            types: null, name: oops.id, line, body: [
              { k: "assign", line, targets: [fine], value: { k: "const", v: false, line } },
              { k: "if", line, test: ask("__exit__", [{ k: "call", line, fn: { k: "name", id: "type", line }, args: [{ value: oops }] }, oops, none]), yes: [], no: [{ k: "raise", line, value: null }] },
            ],
          }],
        }],
      },
    ];
  }
  private branch(word: string): Stmt {
    const { line } = this.at; this.i++;
    const test = this.expr(true), yes = this.block(word);
    if (this.is("elif")) return { k: "if", line, test, yes, no: [this.branch("elif")] };
    if (this.is("else") && this.is("if", 1)) this.fail("Python writes this as one word: elif");
    return { k: "if", line, test, yes, no: this.otherwise() };
  }
  private otherwise(): Stmt[] { return this.take("else") ? this.block("else") : []; }

  /** One or more small statements on a line. */
  private simple(): Stmt[] {
    const out = [this.small()];
    while (this.take(";")) if (this.at.k !== "newline" && this.at.k !== "end") out.push(this.small());
    if (this.at.k !== "newline" && this.at.k !== "end") {
      const was = this.t[this.i - 1];
      if (was.k === "name" && was.v === "print") this.fail("print needs brackets around what it shows: print(\"hello\")");
      if (was.k === "name" && ["void", "int", "const", "float", "bool", "String", "long", "unsigned"].includes(was.v)) this.fail("This looks like Arduino code, but this board runs Python. Ask the Lab TA's terminal for a Python version.");
      if (this.is("//")) this.fail("In Python a comment starts with #");
      if (this.is(":") || this.is("{")) this.fail(`This doesn't start a block. Did you mean if, while, for or def?`);
      this.fail(`Python didn't expect ${this.show()} here. Look for a missing comma, bracket or quote just before it.`);
    }
    if (this.at.k === "newline") this.i++;
    return out;
  }
  private small(): Stmt {
    const { line } = this.at, t = this.at;
    if (t.k === "word") switch (t.v) {
      case "pass": case "break": case "continue": this.i++; return { k: t.v, line };
      case "return": this.i++; return { k: "return", line, value: this.over() ? null : this.tuple() };
      case "raise": { this.i++; const value = this.over() ? null : this.expr(); if (this.take("from")) this.expr(); return { k: "raise", line, value }; }
      case "global": case "nonlocal": { this.i++; const names = [this.name("a variable's name")]; while (this.take(",")) names.push(this.name("a variable's name")); return { k: t.v, line, names }; }
      case "del": { this.i++; const e = this.tuple(); return { k: "del", line, targets: e.k === "tuple" ? e.items : [e] }; }
      case "assert": { this.i++; const test = this.expr(); return { k: "assert", line, test, message: this.take(",") ? this.expr() : null }; }
      case "import": {
        this.i++;
        const items: { module: string; as?: string }[] = [];
        do { let module = this.name("a library's name"); while (this.take(".")) module += `.${this.name("a library's name")}`; const as = this.take("as") ? this.name("a name") : undefined; items.push({ module, ...(as && { as }) }); } while (this.take(","));
        return { k: "import", line, items };
      }
      case "from": {
        this.i++;
        let module = this.name("a library's name"); while (this.take(".")) module += `.${this.name("a library's name")}`;
        this.want("import", "This line reads: from library import name");
        if (this.take("*")) return { k: "from", line, module, names: [{ name: "*" }] };
        const names: { name: string; as?: string }[] = [], round = this.take("(");
        do { if (round && this.is(")")) break; const name = this.name("something to import"), as = this.take("as") ? this.name("a name") : undefined; names.push({ name, ...(as && { as }) }); } while (this.take(","));
        if (round) this.want(")", "Expected ) after the names to import");
        return { k: "from", line, module, names };
      }
      case "yield": this.fail("ProtoLab doesn't have yield. Return a list instead.");
    }
    if (this.is("//")) this.fail("In Python a comment starts with #");
    const first = this.tuple();
    if (this.is(":") && first.k === "name") { // a type note, which does nothing by itself
      const before = this.i; this.i++;
      if (this.kind() !== "newline") { this.expr(); if (this.take("=")) return { k: "assign", line, targets: [first], value: this.tuple() }; if (this.over()) return { k: "pass", line }; }
      this.i = before;
    }
    const op = this.at.k === "op" ? this.at.v : "";
    if (op.length > 1 && op.endsWith("=") && !COMPARE.has(op) && op !== ":=") {
      if (!["name", "attr", "index"].includes(first.k)) this.fail(`Only a variable can be changed with ${op}`);
      this.i++;
      return { k: "aug", line, target: first, op: op.slice(0, -1), value: this.tuple() };
    }
    if (op !== "=") {
      if (first.k === "unary" || (first.k === "bin" && first.b.k === "unary")) { const p = this.t[this.i - 1]; if (p.k === "op" && (p.v === "+" || p.v === "-")) this.fail(`Python has no ${p.v}${p.v}`); }
      return { k: "expr", line, e: first };
    }
    const targets = [first];
    let value = first;
    while (this.take("=")) { value = this.tuple(); targets.push(value); }
    targets.pop();
    for (const x of targets) this.canStore(x);
    return { k: "assign", line, targets, value };
  }
  private canStore(e: Expr) {
    if (e.k === "tuple" || e.k === "list") { e.items.forEach((x) => this.canStore(x)); return; }
    if (e.k === "star") { this.canStore(e.of); return; }
    if (e.k === "call") this.fail("A function call can't be on the left of =. To compare, use ==", e.line);
    if (!TARGETS.has(e.k)) this.fail("The left side of = has to be a variable. To compare, use ==", e.line);
  }
  private over() { return this.at.k === "newline" || this.at.k === "end" || this.is(";"); }

  // ---- expressions, loosest first ----
  /** One value, or several with commas, which make a tuple. */
  private tuple(): Expr {
    const { line } = this.at, one = this.starred();
    if (!this.is(",")) return one;
    const items = [one];
    while (this.take(",")) { if (this.over() || this.is(")") || this.is("=") || this.is("]") || this.is("}") || this.is(":")) break; items.push(this.starred()); }
    return { k: "tuple", line, items };
  }
  private starred(): Expr { const { line } = this.at; return this.take("*") ? { k: "star", line, of: this.level(0) } : this.expr(); }
  /** The names a loop fills in. Stops before `in`, which would otherwise read as a comparison. */
  private targets(stop: string): Expr {
    const { line } = this.at, items: Expr[] = [];
    let many = false;
    do { if (this.is(stop)) break; const s = this.at.line; const e: Expr = this.take("*") ? { k: "star", line: s, of: this.level(0) } : this.level(0); this.canStore(e); items.push(e); if (this.is(",")) many = true; } while (this.take(","));
    if (!items.length) this.fail("A for line reads: for item in things:");
    return many ? { k: "tuple", line, items } : items[0];
  }
  expr(test = false): Expr {
    const { line } = this.at;
    if (this.take("lambda")) { const params = this.params(":"); this.want(":", "A lambda reads: lambda x: x + 1"); return { k: "lambda", line, params, body: this.expr() }; }
    if (this.at.k === "name" && this.is(":=", 1)) { const id = this.name("a variable's name"); this.i++; return { k: "walrus", line, id, value: this.expr() }; }
    const e = this.or();
    if (test && this.is("=")) this.fail("= stores a value. To check whether two things are equal, use ==");
    if (!this.is("if")) return e;
    this.i++;
    const check = this.or();
    if (!this.take("else")) this.fail("An if inside a line needs an else: a if test else b");
    return { k: "cond", line, test: check, yes: e, no: this.expr() };
  }
  private or(): Expr { return this.chain("or", () => this.chain("and", () => this.not())); }
  private chain(op: "and" | "or", next: () => Expr): Expr { const { line } = this.at, items = [next()]; while (this.take(op)) items.push(next()); return items.length > 1 ? { k: "bool", line, op, items } : items[0]; }
  private not(): Expr { const { line } = this.at; return this.take("not") ? { k: "unary", line, op: "not", a: this.not() } : this.compare(); }
  private compare(): Expr {
    const { line } = this.at, first = this.level(0), rest: { op: string; e: Expr }[] = [];
    for (;;) {
      const t = this.at;
      let op = "";
      if (t.k === "op" && COMPARE.has(t.v)) op = t.v;
      else if (this.is("in")) op = "in";
      else if (this.is("not") && this.is("in", 1)) { op = "not in"; this.i++; }
      else if (this.is("is")) { op = "is"; if (this.is("not", 1)) { op = "is not"; this.i++; } }
      if (!op) break;
      this.i++;
      rest.push({ op, e: this.level(0) });
    }
    return rest.length ? { k: "compare", line, first, rest } : first;
  }
  private level(n: number): Expr {
    if (n === LEVELS.length) return this.unary();
    let a = this.level(n + 1);
    for (;;) {
      const t = this.at;
      if (t.k !== "op" || !LEVELS[n].includes(t.v)) return a;
      this.i++;
      a = { k: "bin", line: t.line, op: t.v, a, b: this.level(n + 1) };
    }
  }
  private unary(): Expr {
    const t = this.at;
    if (t.k === "op" && (t.v === "-" || t.v === "+" || t.v === "~")) { this.i++; return { k: "unary", line: t.line, op: t.v, a: this.unary() }; }
    const a = this.postfix();
    return this.is("**") ? (this.i++, { k: "bin", line: t.line, op: "**", a, b: this.unary() }) : a;
  }
  private postfix(): Expr {
    let e = this.atom();
    for (;;) {
      const { line } = this.at;
      if (this.take("(")) e = { k: "call", line, fn: e, args: this.args() };
      else if (this.take(".")) e = { k: "attr", line, of: e, name: this.at.k === "word" ? this.fail(`"${this.show()}" can't come after a dot`) : this.name("a name after the dot") };
      else if (this.take("[")) { const at = this.index(); this.want("]", "Expected ] here"); e = { k: "index", line, of: e, at }; }
      else return e;
    }
  }
  private index(): Expr {
    const { line } = this.at, part = (): Expr => {
      let from: Expr | null = null, to: Expr | null = null, step: Expr | null = null;
      if (!this.is(":")) { from = this.expr(); if (!this.is(":")) return from; }
      this.i++;
      if (!this.is(":") && !this.is("]") && !this.is(",")) to = this.expr();
      if (this.take(":") && !this.is("]") && !this.is(",")) step = this.expr();
      return { k: "slice", line, from, to, step };
    };
    if (this.is("]")) this.fail("There is nothing between these [ ]");
    const items = [part()];
    while (this.take(",")) if (!this.is("]")) items.push(part());
    return items.length > 1 ? { k: "tuple", line, items } : items[0];
  }
  private args(): Arg[] {
    const out: Arg[] = [];
    while (!this.is(")")) {
      if (this.take("**")) out.push({ value: this.expr(), star: 2 });
      else if (this.take("*")) out.push({ value: this.expr(), star: 1 });
      else if (this.at.k === "name" && this.is("=", 1)) { const name = this.name("an input's name"); this.i++; out.push({ name, value: this.expr() }); }
      else {
        const { line } = this.at, value = this.expr();
        if (this.is("for")) out.push({ value: { k: "comp", line, kind: "gen", item: value, loops: this.loops() } });
        else { if (out.some((a) => a.name)) this.fail("Inputs without a name have to come before the ones with a name", line); out.push({ value }); }
      }
      if (!this.take(",") && !this.is(")")) this.fail(`Expected a comma or ) here, but found ${this.show()}`);
    }
    this.i++;
    return out;
  }
  private loops() {
    const out: { target: Expr; iter: Expr; ifs: Expr[] }[] = [];
    while (this.take("for")) {
      const target = this.targets("in"); this.want("in", "Expected \"in\" here");
      const iter = this.or(), ifs: Expr[] = [];
      while (this.take("if")) ifs.push(this.or());
      out.push({ target, iter, ifs });
    }
    return out;
  }
  private params(end: string): Param[] {
    const out: Param[] = [];
    let named = false;
    while (!this.is(end)) {
      if (this.take("**")) out.push({ name: this.name("an input's name"), star: 2 });
      else if (this.take("*")) { named = true; if (!this.is(",")) out.push({ name: this.name("an input's name"), star: 1 }); }
      else if (this.take("/")) { /* a mark that changes nothing here */ }
      else {
        const name = this.name("an input's name");
        if (end === ")" && this.take(":")) this.expr();
        const value = this.take("=") ? this.expr() : undefined;
        if (!value && !named && out.some((p) => p.value)) this.fail(`"${name}" needs a default value too, because an input before it has one`);
        if (out.some((p) => p.name === name)) this.fail(`Two inputs are both called "${name}"`);
        out.push({ name, ...(value && { value }), ...(named && { named }) });
      }
      if (!this.take(",")) break;
    }
    return out;
  }
  private atom(): Expr {
    const t = this.at, { line } = t;
    switch (t.k) {
      case "int": this.i++; return { k: "int", line, v: t.v };
      case "float": this.i++; return { k: "float", line, v: t.v };
      case "name": this.i++; return { k: "name", line, id: t.v };
      case "bytes": { const v: number[] = []; while (this.at.k === "bytes") { v.push(...(this.at as { v: number[] }).v); this.i++; } return { k: "bytes", line, v }; }
      case "str": case "fstr": return this.text();
      case "word":
        if (t.v === "True" || t.v === "False" || t.v === "None") { this.i++; return { k: "const", line, v: t.v === "None" ? null : t.v === "True" }; }
        if (t.v === "yield") this.fail("ProtoLab doesn't have yield. Return a list instead.");
        if (t.v === "await") this.fail("ProtoLab doesn't have async");
        if (t.v === "lambda" || t.v === "not") return this.expr();
        return this.fail(`Python didn't expect "${t.v}" here`);
      case "op": break;
      case "newline": case "end": return this.fail("Something is missing at the end of this line");
      default: return this.fail(`Python didn't expect ${this.show()} here`);
    }
    if (this.take("(")) {
      if (this.take(")")) return { k: "tuple", line, items: [] };
      const e = this.tuple();
      if (this.is("for")) { const loops = this.loops(); this.want(")", "Expected ) here"); return { k: "comp", line, kind: "gen", item: e, loops }; }
      if (this.is("=")) this.fail("= stores a value. To check whether two things are equal, use ==");
      this.want(")", "Expected ) here");
      return e;
    }
    if (this.take("[")) {
      if (this.take("]")) return { k: "list", line, items: [] };
      const items = [this.starred()];
      if (this.is("for")) { const loops = this.loops(); this.want("]", "Expected ] here"); return { k: "comp", line, kind: "list", item: items[0], loops }; }
      while (this.take(",")) if (!this.is("]")) items.push(this.starred());
      this.want("]", "Expected a comma or ] here");
      return { k: "list", line, items };
    }
    if (this.take("{")) return this.braces(line);
    if (this.take("...")) return { k: "const", line, v: null };
    if (["*", "/", "=", ")", "]", "}", ",", ":", "%", "<", ">", "==", "<=", ">=", "!="].includes((t as { v: string }).v)) return this.fail(`Something is missing before this ${(t as { v: string }).v}`);
    return this.fail(`Python didn't expect ${this.show()} here`);
  }
  private braces(line: number): Expr {
    if (this.take("}")) return { k: "dict", line, items: [] };
    const items: { key: Expr | null; value: Expr }[] = [], set: Expr[] = [];
    while (!this.is("}")) {
      if (this.take("**")) items.push({ key: null, value: this.level(0) });
      else {
        const key = this.starred();
        if (this.take(":")) {
          const value = this.expr();
          if (this.is("for")) { const loops = this.loops(); this.want("}", "Expected } here"); return { k: "comp", line, kind: "dict", item: key, value, loops }; }
          items.push({ key, value });
        } else {
          if (this.is("for")) { const loops = this.loops(); this.want("}", "Expected } here"); return { k: "comp", line, kind: "set", item: key, loops }; }
          set.push(key);
        }
      }
      if (!this.take(",") && !this.is("}")) this.fail(`Expected a comma or } here, but found ${this.show()}`);
    }
    this.i++;
    if (set.length && items.length) this.fail("Every item in a dictionary needs a key and a value: {\"a\": 1}", line);
    return set.length ? { k: "set", line, items: set } : { k: "dict", line, items };
  }
  /** Pieces of text next to each other are one text. */
  private text(): Expr {
    const { line } = this.at, parts: (string | { expr: Expr; conv?: string; spec?: Expr; echo?: string })[] = [];
    let f = false;
    const read = (x: FPart): (typeof parts)[number] => (typeof x === "string" ? x : { expr: new Parser(x.expr).only(), ...(x.conv && { conv: x.conv }), ...(x.echo && { echo: x.echo }), ...(x.spec && { spec: { k: "fstr", line: x.line, parts: x.spec.map(read) } as Expr }) });
    for (;;) {
      const t = this.at;
      if (t.k === "str") parts.push(t.v); else if (t.k === "fstr") { f = true; parts.push(...t.parts.map(read)); } else break;
      this.i++;
    }
    return f ? { k: "fstr", line, parts } : { k: "str", line, v: parts.join("") };
  }
}
export const parse = (src: string): Stmt[] => new Parser(lex(src)).module();
