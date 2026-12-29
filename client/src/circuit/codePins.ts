import type { CodeFile, ProjectDoc } from "@protolab/shared";
import type { Board } from "../parts/types";
import { compile } from "../runtime/cpp/compile";
import { targetOf } from "../runtime/cpp/target";
import type { PinUse } from "../runtime/vm";
import { specOf } from "./board";
import { pythonPins } from "./pythonPins";

const cache = new Map<string, PinUse | null>();
/** The pins a sketch uses. Null when it doesn't compile: a typo is the editor's business, not the wiring's. */
export function codePins({ language, content }: Pick<CodeFile, "language" | "content">, chip: Board["chip"] = language === "python" ? "rp2040" : "avr"): PinUse | null {
  const key = `${chip} ${language}\n${content}`;
  if (!cache.has(key)) {
    if (cache.size > 50) cache.clear();
    let pins: PinUse | null = null;
    try { pins = language === "python" ? pythonPins(content, chip) : compile(content, targetOf(chip)).pins; } catch { /* reported by the editor */ }
    cache.set(key, pins);
  }
  return cache.get(key)!;
}
/** The same for the code this project runs, on the board it runs on. */
export const pinsOf = (doc: ProjectDoc): PinUse | null => codePins(doc.files[0], specOf(doc).chip);
