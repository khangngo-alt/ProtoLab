import type { ProjectDoc } from "@protolab/shared";
import type { Advice } from "../circuit/coach";
import { specOf } from "../circuit/board";
import { boardPart, defOf } from "../parts/registry";
import { describe, partsText, wiringText } from "./describe";
import { langName, limits } from "./limits";

export type Kind = "fix" | "explain" | "change" | "own";
export interface CodeError { line: number; message: string }
export interface Ask { kind: Kind; /** The student's own words. */ text: string; error?: CodeError | null; advice?: Pick<Advice, "title" | "message">[] }

const LEAD = "I'm a beginner with electronics and code, so please explain in short, simple words.";
/** A code block that survives code with ``` in it. */
const block = (code: string, language: string) => { const most = Math.max(2, ...[...code.matchAll(/`+/g)].map((m) => m[0].length)), fence = "`".repeat(Math.max(3, most + 1)); return `${fence}${language}\n${code}${code.endsWith("\n") ? "" : "\n"}${fence}`; };
const said = (text: string) => text.trim().replace(/\s*\n\s*/g, "\n");

function wish({ kind, text }: Ask): string {
  const mine = said(text);
  switch (kind) {
    case "fix": return `Something in my project doesn't work. Please find out why and help me fix it.${mine ? `\nWhat goes wrong: ${mine}` : ""}`;
    case "explain": return `Please explain how my project works: first the circuit, then the code.${mine ? `\nI especially want to know: ${mine}` : ""}`;
    case "change": return `Please change my project so that it does this:\n${mine || "(I'll describe it in my next message.)"}`;
    case "own": return mine || "(I'll ask my question in my next message.)";
  }
}
/** Everything an AI needs to help with this project. It holds nothing about who the student is, or what they called the project. */
export function question(doc: ProjectDoc, ask: Ask): string {
  const board = boardPart(doc), spec = specOf(doc), circuit = describe(doc), { content, language } = doc.files[0], cpp = language === "cpp";
  const wrong = [...(ask.error ? [`- The code stops on line ${ask.error.line}: ${ask.error.message}`] : []), ...(ask.advice ?? []).map((a) => `- ${/[.!?]$/.test(a.title) ? a.title : `${a.title}.`} ${a.message}`)];
  const rules = ask.kind === "explain" ? ["Explain it step by step. You don't need to write new code."] : [
    `If you change the code, give me the whole ${board ? langName(spec) : ""} program in one code block, so I can paste it in as it is.`.replace("  ", " "),
    "Keep the pins I already use. If a wire or part has to change, say so separately, before the code.",
    ...(board ? limits(spec) : []),
    "Then tell me in a few short sentences what you changed and why.",
  ];
  return [
    `${LEAD}\n\n${wish(ask)}`,
    `MY BOARD\n${board ? `${defOf(board.type).name}, programmed in ${langName(spec)}. Its pins work at ${spec.vcc}V.` : "I haven't added a board yet."}`,
    `MY PARTS\n${partsText(circuit)}`,
    `HOW IT'S WIRED\n${wiringText(circuit)}`,
    `MY CODE\n${content.trim() ? block(content, cpp ? "cpp" : "python") : "I have no code yet."}`,
    ...(wrong.length ? [`WHAT MY SIMULATOR SAYS\n${wrong.join("\n")}`] : []),
    `HOW TO ANSWER\n${rules.map((r) => `- ${r}`).join("\n")}`,
  ].join("\n\n") + "\n";
}

export type Trouble = { kind: "error"; line: number; message: string; code: string } | { kind: "partial" } | { kind: "language" } | { kind: "slow" } | { kind: "wiring"; warnings: Pick<Advice, "title" | "message">[] };
/** The next message in the same chat, when the code that came back doesn't work here. */
export function followUp(doc: ProjectDoc, t: Trouble): string {
  const spec = specOf(doc), whole = `Please give me the whole ${langName(spec)} program again in one code block.`;
  switch (t.kind) {
    case "error": { const line = t.code.split("\n")[t.line - 1]?.trim(); return `Your code doesn't run in my simulator. It stops on line ${t.line}${line ? `, which is:\n${line}\n\nThe message is: ` : ". The message is: "}${t.message}\n\n${whole}\n${limits(spec).map((l) => `- ${l}`).join("\n")}\n`; }
    case "partial": return `That was only part of the program, and I need all of it. ${whole}\n`;
    case "language": return `My ${defOf(boardPart(doc)!.type).name} runs ${langName(spec)}, and that was another language. ${whole}\n${limits(spec).map((l) => `- ${l}`).join("\n")}\n`;
    case "slow": return `Your code keeps my simulator so busy that it never gets anywhere. Please make sure every loop waits a little, such as ${spec.language === "cpp" ? "delay(10)" : "time.sleep(0.01)"}. ${whole}\n`;
    case "wiring": return `Your code runs, but it doesn't match my wiring:\n${t.warnings.map((w) => `- ${w.title}. ${w.message}`.replace(/([.!?])\. /, "$1 ")).join("\n")}\n\nThis is how it's wired:\n${wiringText(describe(doc))}\n\nPlease change the code to match my wiring. ${whole}\n`;
  }
}
