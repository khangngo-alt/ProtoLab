import type { CodeFile } from "@protolab/shared";
import { compile } from "../runtime/cpp/compile";
import type { PinUse } from "../runtime/vm";
import { pythonPins } from "./pythonPins";

const cache = new Map<string, PinUse | null>();
/** The pins a sketch uses. Null when it doesn't compile: a typo is the editor's business, not the wiring's. */
export function codePins({ language, content }: Pick<CodeFile, "language" | "content">): PinUse | null {
  const key = `${language}\n${content}`;
  if (!cache.has(key)) {
    if (cache.size > 50) cache.clear();
    let pins: PinUse | null = null;
    try { pins = language === "python" ? pythonPins(content) : compile(content).pins; } catch { /* reported by the editor */ }
    cache.set(key, pins);
  }
  return cache.get(key)!;
}
