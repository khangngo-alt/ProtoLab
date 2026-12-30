import type { ProjectDoc } from "@protolab/shared";
import { coach, type Advice } from "../circuit/coach";
import { readRig } from "../circuit/hardware";
import { watch } from "../ta/chat/prove";
import { sayings } from "../ta/chat/respond";
import { span } from "../ta/chat/write";

export interface Warning { title: string; message: string; /** The project already had it before this code. */ old: boolean }
export type Tried = { kind: "error"; line: number; message: string } | { kind: "runs"; did: string[]; seconds: number; warnings: Warning[] };

/** Runs a program on the student's own circuit and says what it did. `before` is the project as it is now. */
export function tryCode(doc: ProjectDoc, before: ProjectDoc): Tried {
  const rig = readRig(doc), seen = watch(doc, rig, span);
  if (seen.error) return { kind: "error", ...seen.error };
  const matters = (d: ProjectDoc): Advice[] => coach(d).filter((a) => a.kind !== "next"), had = new Set(matters(before).map((a) => `${a.goal} ${a.rule}`)), advice = matters(doc);
  // Some things only show while it runs, such as a library that was never started.
  const live = seen.findings.filter((f) => f.severity !== "info" && !advice.some((a) => a.rule === f.rule));
  const known = live.length ? new Set(watch(before, readRig(before), span).findings.map((f) => f.rule)) : new Set();
  return { kind: "runs", did: sayings(seen, rig), seconds: seen.seconds, warnings: [...advice.map((a) => ({ title: a.title, message: a.message, old: had.has(`${a.goal} ${a.rule}`) })), ...live.map((f) => ({ title: f.title, message: f.message, old: known.has(f.rule) }))] };
}
