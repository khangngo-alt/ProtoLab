import { CodeError } from "../errors";
import type { Target } from "./target";

export type Token = { kind: "id" | "num" | "str" | "chr" | "op" | "eof"; text: string; line: number };

const OPS = ["<<=", ">>=", "...", "++", "--", "->", "::", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "==", "!=", "<=", ">=", "&&", "||", "<<", ">>",
  ..."+-*/%=<>!&|^~?:;,.()[]{}"];
const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", "0": "\0", "\\": "\\", "'": "'", '"': '"' };

/** Tokenises a sketch and applies simple #define lines. `headers` lists what it includes. */
export function lex(src: string, target: Target): { toks: Token[]; headers: string[] } {
  const headers: string[] = [];
  const macros = new Map<string, Token[]>();
  const out: Token[] = [];
  let i = 0, line = 1, freshLine = true;

  const scan = (stopAtNewline: boolean): Token[] => {
    const toks: Token[] = [];
    while (i < src.length) {
      const c = src[i];
      if (c === "\n") { if (stopAtNewline) return toks; line++; i++; freshLine = true; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === "\\" && /^\\\r?\n/.test(src.slice(i, i + 3))) { i = src.indexOf("\n", i) + 1; line++; continue; }
      if (src.startsWith("//", i)) { while (i < src.length && src[i] !== "\n") i++; continue; }
      if (src.startsWith("/*", i)) {
        const end = src.indexOf("*/", i + 2);
        if (end < 0) throw new CodeError("This comment starts with /* but never ends. Add */", line);
        for (; i < end + 2; i++) if (src[i] === "\n") line++;
        continue;
      }
      if (c === "#") {
        if (stopAtNewline || !freshLine) throw new CodeError("Unexpected #", line);
        directive();
        continue;
      }
      freshLine = false;
      const rest = src.slice(i, i + 400);
      let m: RegExpExecArray | null;
      if ((m = /^[A-Za-z_]\w*/.exec(rest))) toks.push({ kind: "id", text: m[0], line });
      else if ((m = /^(0[xX][\da-fA-F]+|0[bB][01]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)[uUlLfF]*/.exec(rest))) toks.push({ kind: "num", text: m[0], line });
      else if (c === '"' || c === "'") { toks.push(quoted(c)); continue; }
      else {
        const op = OPS.find((o) => src.startsWith(o, i));
        if (!op) throw new CodeError(`Unexpected character ${JSON.stringify(c)}`, line);
        toks.push({ kind: "op", text: op, line });
        i += op.length;
        continue;
      }
      i += m[0].length;
    }
    return toks;
  };

  const quoted = (q: string): Token => {
    let text = "";
    for (i++; src[i] !== q; i++) {
      if (i >= src.length || src[i] === "\n") throw new CodeError(`This text is missing its closing ${q}`, line);
      if (src[i] !== "\\") { text += src[i]; continue; }
      const e = src[++i];
      if (!(e in ESCAPES)) throw new CodeError(`Unknown escape \\${e}`, line);
      text += ESCAPES[e];
    }
    i++;
    if (q === "'" && text.length !== 1) throw new CodeError("Single quotes hold exactly one character. Use double quotes for text.", line);
    return { kind: q === '"' ? "str" : "chr", text, line };
  };

  const directive = () => {
    const end = src.indexOf("\n", i) < 0 ? src.length : src.indexOf("\n", i);
    const text = src.slice(i, end);
    let m: RegExpExecArray | null;
    if ((m = /^#\s*include\s*[<"]([^>"]+)[>"]/.exec(text))) {
      if (Object.hasOwn(target.refused, m[1])) throw new CodeError(target.refused[m[1]], line);
      const main = target.headers.slice(0, -3); // the last three only support the others
      if (m[1] !== "Arduino.h" && !target.headers.includes(m[1])) throw new CodeError(`The library ${m[1]} isn't available in ProtoLab yet. It has ${main.slice(0, -1).join(", ")} and ${main.at(-1)}.`, line);
      headers.push(m[1]);
      i = end;
    } else if ((m = /^#\s*define\s+([A-Za-z_]\w*)(\(?)/.exec(text))) {
      if (m[2]) throw new CodeError("#define with parameters isn't supported. Write a function instead.", line);
      i += m[0].length;
      macros.set(m[1], scan(true));
    } else throw new CodeError(`${text.split(/\s/)[0]} isn't supported in ProtoLab`, line);
  };

  const expand = (t: Token, active: string[]): Token[] => {
    const body = t.kind === "id" && !active.includes(t.text) ? macros.get(t.text) : undefined;
    return body ? body.flatMap((b) => expand({ ...b, line: t.line }, [...active, t.text])) : [t];
  };
  for (const t of scan(false)) out.push(...expand(t, []));
  out.push({ kind: "eof", text: "the end of the sketch", line });
  return { toks: out, headers };
}
