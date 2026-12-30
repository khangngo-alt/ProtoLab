import type { Language } from "../parts/types";

export type Found = { kind: "code"; code: string; language: Language; /** Other whole programs in the same reply. */ more: number } | { kind: "none" } | { kind: "partial" } | { kind: "language"; language: Language };

const TAG: Record<string, Language> = { cpp: "cpp", "c++": "cpp", c: "cpp", arduino: "cpp", ino: "cpp", python: "python", py: "python", micropython: "python", python3: "python" };
/** Copying from a web page swaps some characters for lookalikes. */
const clean = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[\u00a0\u2007\u202f]/g, " ").replace(/[\u200b-\u200d\ufeff]/g, "");
const quotes = (code: string) => (/["']/.test(code) ? code : code.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'"));

const isCpp = (s: string) => /\bvoid\s+(?:setup|loop)\s*\(/.test(s) || /^\s*#\s*(?:include|define)\b/m.test(s) || /\b(?:digitalWrite|pinMode|analogRead|analogWrite|Serial\.\w+)\s*\([^\n]*\)\s*;/.test(s);
const isPython = (s: string) => /^\s*(?:from\s+[\w.]+\s+import\b|import\s+[\w.]+)/m.test(s) || /^\s*(?:while|if|for|def|elif|else|try|with|class)\b[^\n;{]*:\s*(?:#.*)?$/m.test(s);
const languageOf = (code: string, tag?: string): Language | null => (isCpp(code) ? "cpp" : isPython(code) ? "python" : TAG[tag?.toLowerCase() ?? ""] ?? null);
/** A C++ program needs setup and loop. In Python, a piece that never imports anything can't reach a pin. */
const isWhole = (code: string, l: Language) => (l === "cpp" ? /\bvoid\s+setup\s*\(/.test(code) && /\bvoid\s+loop\s*\(/.test(code) : /^\s*(?:from|import)\s+\w/m.test(code) || /^\s*print\s*\(/m.test(code));

function fenced(text: string): { tag: string; code: string }[] {
  const out: { tag: string; code: string }[] = [], lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const open = /^([ \t>]*)(`{3,}|~{3,})\s*([\w+#-]*)[^`]*$/.exec(lines[i]);
    if (!open) continue;
    const body: string[] = [], [, pad, mark, tag] = open;
    // A reply that was cut off has no closing mark.
    for (i++; i < lines.length && !new RegExp(`^[ \\t>]*${mark[0]}{${mark.length},}\\s*$`).test(lines[i]); i++) body.push(lines[i].startsWith(pad) ? lines[i].slice(pad.length) : lines[i]);
    out.push({ tag, code: body.join("\n") });
  }
  return out;
}
const CPP_LINE = /^\s*(?:#\s*(?:include|define)\b|\/\/|\/\*|\*|[{}]|(?:static |volatile |unsigned |const )*(?:void|int|long|float|double|bool|boolean|byte|char|String|u?int\d+_t|word|size_t|unsigned)\b[^.?]*[;{(,=]|[A-Z]\w+\s+\w+\s*(?:\([^)]*\))?\s*;)/;
const PY_LINE = /^(?:\s+\S|#|@|[\])}]|"""|'''|(?:from\s+[\w.]+\s+import|import)\s+\w|(?:def|class|if|elif|else|while|for|try|except|finally|with)\b.*:\s*(?:#.*)?$|(?:return|pass|break|continue|global|raise|del)\b[\w ,()]*$|[\w.[\], ]+\s*(?:[-+*/%|&]|\/\/|\*\*)?=(?!=)|[\w.]+\(.*\)?\s*(?:#.*)?$)/;
/** Copying with the mouse loses the marks around code, so look for where the code itself starts and stops. */
function bare(text: string): { tag: string; code: string }[] {
  const lines = text.split("\n");
  const setup = lines.findIndex((l) => /^\s*void\s+(?:setup|loop)\s*\(/.test(l));
  if (setup >= 0) {
    let from = setup, depth = 0, to = setup;
    // Upwards through the lines before setup, including whatever sits inside brackets there.
    for (let i = setup - 1, inside = 0; i >= 0; i--) { const l = lines[i]; inside += (l.match(/[})]/g)?.length ?? 0) - (l.match(/[{(]/g)?.length ?? 0); if (!l.trim()) continue; if (!CPP_LINE.test(l) && inside <= 0 && !/;\s*(?:\/\/.*)?$/.test(l)) break; from = i; }
    for (let i = from; i < lines.length; i++) {
      const l = lines[i].replace(/\/\/.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, "");
      if (depth <= 0 && l.trim() && !CPP_LINE.test(lines[i]) && !/;\s*$/.test(l) && i > setup) break;
      depth += (l.match(/{/g)?.length ?? 0) - (l.match(/}/g)?.length ?? 0);
      if (lines[i].trim()) to = i;
    }
    return [{ tag: "cpp", code: lines.slice(from, to + 1).join("\n") }];
  }
  const start = lines.findIndex((l) => /^(?:from\s+[\w.]+\s+import\s+[\w*]|import\s+\w[\w., ]*$)/.test(l));
  if (start >= 0) {
    let from = start, to = start, text3 = false;
    while (from > 0 && /^#/.test(lines[from - 1])) from--;
    for (let i = start; i < lines.length; i++) { const l = lines[i]; if (l.trim() && !text3 && !PY_LINE.test(l)) break; if ((l.match(/"""|'''/g)?.length ?? 0) % 2) text3 = !text3; if (l.trim()) to = i; }
    return [{ tag: "python", code: lines.slice(from, to + 1).join("\n") }];
  }
  return isCpp(text) || isPython(text) ? [{ tag: "", code: text }] : [];
}
/** Finds the program in a pasted reply. The longest whole one wins, because a reply often repeats parts of it further down. */
export function findCode(reply: string, languages: Language[], showing: Language): Found {
  const text = clean(reply), marked = fenced(text), blocks = (marked.length ? marked : bare(text)).map((b) => ({ code: quotes(b.code).replace(/^\n+|\s+$/g, "") + "\n", language: languageOf(b.code, b.tag) })).filter((b): b is { code: string; language: Language } => b.language !== null);
  if (!blocks.length) return { kind: "none" };
  const whole = blocks.filter((b) => isWhole(b.code, b.language)), fits = whole.filter((b) => languages.includes(b.language));
  if (!fits.length) { const other = [...whole, ...blocks].find((b) => !languages.includes(b.language)); return whole.length || (other && !blocks.some((b) => languages.includes(b.language))) ? { kind: "language", language: other!.language } : { kind: "partial" }; }
  const mine = fits.filter((b) => b.language === showing), best = (mine.length ? mine : fits).reduce((a, b) => (b.code.length > a.code.length ? b : a));
  return { kind: "code", ...best, more: fits.length - 1 };
}
