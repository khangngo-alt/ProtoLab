import type { ProjectDoc } from "@protolab/shared";
import type { Language } from "../parts/types";
import { bareLab, LABS, stepsOf } from "./labs";
import { show } from "./show";

/** Follows "Show me where" through the wiring steps. */
export function build(doc: ProjectDoc, upTo = Infinity): ProjectDoc {
  let d = doc;
  for (const s of stepsOf(doc).slice(0, upTo)) if ("on" in s.goal) for (let i = 0; i < 12; i++) { const next = show(s.goal, d); if (!next) break; d = next; }
  return d;
}
/** The bench a lab opens with. Lab 2 carries on from the circuit made in Lab 1. */
export function labDoc(id: string, board: string, language?: Language): ProjectDoc {
  const bare = bareLab(id, board, language);
  if (id !== "blink") return bare;
  const made = build(bareLab(LABS[0].id, board, language));
  return { ...bare, parts: made.parts, wires: made.wires };
}
