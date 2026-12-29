import { CodeError } from "../errors";

export type FPart = string | { expr: Token[]; line: number; /** `!r`, `!s` */ conv?: string; /** After the colon. May hold more expressions. */ spec?: FPart[]; /** For {x=}. */ echo?: string };
export type Token = { line: number; /** Whitespace came just before it. */ gap?: boolean } & (
  | { k: "name" | "word" | "op"; v: string } | { k: "int"; v: number | bigint } | { k: "float"; v: number }
  | { k: "str"; v: string } | { k: "bytes"; v: number[] } | { k: "fstr"; parts: FPart[] }
  | { k: "newline" | "indent" | "dedent" | "end" });

export const WORDS = new Set("False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(" "));
const OPS = ["**=", "//=", ">>=", "<<=", "...", "**", "//", ">>", "<<", "<=", ">=", "==", "!=", "->", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", ":=", "+", "-", "*", "/", "%", "&", "|", "^", "~", "<", ">", "(", ")", "[", "]", "{", "}", ",", ":", ".", ";", "@", "="];
const PAIR: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', "0": "\0", a: "\x07", b: "\b", f: "\f", v: "\v" };

/** Reads Python into tokens, turning indentation into `indent` and `dedent`. */
export function lex(src: string, first = 1, inner = false): Token[] {
  const out: Token[] = [], indents = [{ wide: 0, thin: 0 }], open: { ch: string; line: number }[] = [];
  let i = 0, line = first, fresh = !inner, gap = false;
  const fail = (message: string, at = line): never => { throw new CodeError(message, at); };
  const push = (t: Token) => { if (gap) t.gap = true; gap = false; out.push(t); };

  /** One string from its opening quote on. Returns its raw text and where it ends. */
  const quoted = (raw: boolean, bytes: boolean, f: boolean): string => {
    const q = src[i], three = src.startsWith(q.repeat(3), i), close = three ? q.repeat(3) : q, began = line;
    i += close.length;
    let text = "";
    for (;;) {
      if (i >= src.length || (!three && src[i] === "\n")) fail(`This text is missing its closing ${close === "'" ? "'" : close}`, began);
      if (src.startsWith(close, i)) { i += close.length; return text; }
      const c = src[i];
      if (c === "\n") line++;
      if (c !== "\\") { text += c; i++; continue; }
      const n = src[i + 1];
      if (raw) { text += c + (n ?? ""); i += 2; continue; }
      i += 2;
      if (n === "\n") { line++; continue; }
      if (n === "x" || (n === "u" && !bytes)) {
        const len = n === "x" ? 2 : 4, h = src.slice(i, i + len);
        if (!new RegExp(`^[0-9a-fA-F]{${len}}$`).test(h)) fail(`\\${n} needs ${len} hexadecimal digits after it`);
        i += len; text += String.fromCharCode(parseInt(h, 16));
      } else if (n in ESCAPES) text += f && n === "\\" ? "\\" : ESCAPES[n];
      else text += c + n;
    }
  };

  while (i < src.length) {
    if (fresh) {
      let wide = 0, thin = 0;
      while (src[i] === " " || src[i] === "\t") { if (src[i] === "\t") wide += 8 - (wide % 8); else wide++; thin++; i++; }
      if (src[i] === "\r") i++;
      if (i >= src.length) break;
      if (src[i] === "\n") { i++; line++; continue; }
      if (src[i] === "#") { while (i < src.length && src[i] !== "\n") i++; continue; }
      fresh = false;
      const top = indents.at(-1)!;
      if ((wide > top.wide) !== (thin > top.thin) || (wide < top.wide) !== (thin < top.thin)) fail("This line mixes tabs and spaces at its start. Use four spaces for each step in.");
      if (wide > top.wide) { indents.push({ wide, thin }); out.push({ k: "indent", line }); }
      else while (wide < indents.at(-1)!.wide) {
        indents.pop(); out.push({ k: "dedent", line });
        if (wide > indents.at(-1)!.wide) fail("This line's indentation doesn't match any line above it. Lines that belong together start at the same place.");
      }
    }
    const c = src[i];
    if (c === "\n") { i++; if (!open.length && !inner) { out.push({ k: "newline", line }); fresh = true; } line++; gap = true; continue; }
    if (c === " " || c === "\t" || c === "\r" || c === "\f") { i++; gap = true; continue; }
    if (c === "#" && !inner) { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "\\" && /^\\\r?\n/.test(src.slice(i, i + 3))) { i += src[i + 1] === "\r" ? 3 : 2; line++; continue; }
    const s = /^([rR]|[bB]|[fF]|[uU]|[rR][bBfF]|[bBfF][rR])?(?=["'])/.exec(src.slice(i, i + 3));
    if (s) {
      const p = (s[1] ?? "").toLowerCase(), at = line;
      i += p.length;
      if (p.includes("f")) push({ k: "fstr", parts: formatted(quoted(true, false, true), at, p.includes("r")), line: at });
      else { const t = quoted(p.includes("r"), p.includes("b"), false); push(p.includes("b") ? { k: "bytes", v: [...t].map((ch) => ch.charCodeAt(0) & 255), line: at } : { k: "str", v: t, line: at }); }
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:[0-9][0-9_]*)?\.?[0-9_]*(?:[eE][+-]?[0-9]+)?)/.exec(src.slice(i, i + 400))![0], after = src[i + m.length] ?? "", t = m.replace(/_/g, "");
      if (/[A-Za-z_0-9]/.test(after)) fail(/[jJ]/.test(after) ? "ProtoLab doesn't have complex numbers" : `Names can't start with a number, and "${m}${/^\w+/.exec(src.slice(i + m.length))![0]}" isn't a number either`);
      i += m.length;
      if (/^0[xXbBoO]/.test(t) || /^[0-9]+$/.test(t)) {
        if (/^0[0-9]*[1-9]/.test(t)) fail(`A number can't start with 0. Write ${t.replace(/^0+/, "")}.`);
        const big = BigInt(t); push({ k: "int", v: Number.isSafeInteger(Number(big)) ? Number(big) : big, line });
      } else push({ k: "float", v: Number(t), line });
      continue;
    }
    const word = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(src.slice(i, i + 200))?.[0];
    if (word) { i += word.length; push({ k: WORDS.has(word) ? "word" : "name", v: word, line }); continue; }
    if (src.startsWith("&&", i)) fail("Python writes this as the word: and");
    if (src.startsWith("||", i)) fail("Python writes this as the word: or");
    if (c === "!" && src[i + 1] !== "=") fail("Python writes this as the word: not");
    if ("“”‘’".includes(c)) fail("These are curly quotes, probably pasted from a document. Python needs straight ones: \" or '");
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) return fail(`Python doesn't use the character ${c}`);
    if ("([{".includes(op)) open.push({ ch: op, line });
    if (op in PAIR) {
      const was = open.pop();
      if (!was) fail(`There is a ${op} here with no ${PAIR[op]} before it`);
      else if (was.ch !== PAIR[op]) fail(`This ${op} doesn't match the ${was.ch} on line ${was.line}`);
    }
    i += op.length;
    push({ k: "op", v: op, line });
  }
  if (open.length) fail(`This ${open.at(-1)!.ch} is never closed`, open.at(-1)!.line);
  if (!inner) {
    if (out.length && out.at(-1)!.k !== "newline" && out.at(-1)!.k !== "dedent") out.push({ k: "newline", line });
    while (indents.length > 1) { indents.pop(); out.push({ k: "dedent", line }); }
  }
  out.push({ k: "end", line });
  return out;
}

/** Splits the inside of an f-string into plain text and the expressions between braces. */
function formatted(text: string, line: number, raw: boolean): FPart[] {
  const plain = (t: string) => (raw ? t : t.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|\n|.)/gs, (all, e: string) => (e.length > 1 ? String.fromCharCode(parseInt(e.slice(1), 16)) : e === "\n" ? "" : ESCAPES[e] ?? all)));
  const parts: FPart[] = [];
  let i = 0, run = "", at = line;
  const fail = (m: string): never => { throw new CodeError(m, at); };
  const flush = () => { if (run) parts.push(plain(run)); run = ""; };
  while (i < text.length) {
    const c = text[i];
    if (c === "\n") at++;
    if ((c === "{" || c === "}") && text[i + 1] === c) { run += c; i += 2; continue; }
    if (c === "}") fail("There is a } in this f-string with no { before it. To show a brace, write it twice.");
    if (c !== "{") { run += c; i++; continue; }
    flush();
    // Find where the expression ends, skipping brackets and quotes inside it.
    let depth = 0, k = i + 1, q = "";
    for (; k < text.length; k++) {
      const d = text[k];
      if (q) { if (d === q) q = ""; continue; }
      if (d === '"' || d === "'") { q = d; continue; }
      if ("([{".includes(d)) depth++;
      else if (depth && ")]}".includes(d)) depth--;
      else if (!depth && (d === "}" || d === ":" || (d === "!" && text[k + 1] !== "="))) break;
    }
    if (k >= text.length) fail("This f-string has a { that is never closed");
    let expr = text.slice(i + 1, k), echo: string | undefined;
    if (/[^=!<>]=\s*$/.test(expr)) { echo = expr; expr = expr.replace(/=\s*$/, ""); }
    if (!expr.trim()) fail("There is nothing between these { } in the f-string");
    let conv: string | undefined, spec: FPart[] | undefined;
    if (text[k] === "!") { conv = text[k + 1]; k += 2; if (!"rsa".includes(conv ?? "?")) fail("After ! an f-string takes r or s"); }
    if (text[k] === ":") {
      let e = k + 1;
      for (let d = 0; e < text.length && (d || text[e] !== "}"); e++) { if (text[e] === "{") d++; if (text[e] === "}") d--; }
      if (e >= text.length) fail("This f-string has a { that is never closed");
      spec = formatted(text.slice(k + 1, e), at, raw); k = e;
    }
    if (text[k] !== "}") fail("This f-string has a { that is never closed");
    parts.push({ expr: lex(expr.trim(), at, true), line: at, ...(conv && { conv }), ...(spec && { spec }), ...(echo && { echo }) });
    i = k + 1;
  }
  flush();
  return parts;
}
