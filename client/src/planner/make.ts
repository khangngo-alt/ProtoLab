import type { ProjectDoc } from "@protolab/shared";
import { readRig } from "../circuit/hardware";
import { kitOf } from "../labs/boards";
import { boardPart } from "../parts/registry";
import type { Language } from "../parts/types";
import { writeGadget } from "../ta/chat/gadgets";
import { firstFile, speak } from "../lib/starter";
import { breadboardFor, emptyBench, itemsOf, jobOf, planId, type Idea } from "./ideas";
import { lay } from "./recipe";

/** The program for a plan, written for the pins this bench really uses. Undefined until everything is wired. */
export function planCode(idea: Idea, doc: ProjectDoc): string | undefined {
  if (!boardPart(doc)) return undefined;
  const rig = readRig(doc), job = jobOf(idea, rig);
  return job ? writeGadget(job, rig).code.replace(/^(\/\/|#) Written by the Lab TA\.\n+/, "") : undefined;
}
/** The whole project, wired and with its code. */
export function finished(idea: Idea, board: string, language?: Language): ProjectDoc {
  const base = emptyBench(idea, board, language), k = kitOf(base), doc = lay(itemsOf(idea, k), base, breadboardFor(idea, k.plugged)), langs = k.board.languages;
  if (!doc) throw new Error(`This plan doesn't fit on ${board}: ${planId(idea)}`);
  // Boards that run both languages get both programs, so switching keeps the project the same.
  const files = [k.board.language, ...langs.filter((l) => l !== k.board.language)].map((l) => { const d = speak(doc, l), content = planCode(idea, d); if (!content) throw new Error(`No ${l} for ${planId(idea)} on ${board}`); return { ...d.files[0], content }; });
  return { ...doc, files };
}
/** An empty bench with the plan's steps beside it. */
export function stepByStep(idea: Idea, board: string, language?: Language): ProjectDoc {
  const base = emptyBench(idea, board, language), lab = { id: planId(idea), done: [] };
  return { ...base, lab, files: [firstFile({ lab }, kitOf(base).board, base.files[0].language)] };
}
