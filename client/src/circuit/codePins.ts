import { compile } from "../runtime/cpp/compile";
import type { PinUse } from "../runtime/vm";

const cache = new Map<string, PinUse | null>();
/** The pins a sketch uses. Null when it doesn't compile: a typo is the editor's business, not the wiring's. */
export function codePins(code: string): PinUse | null {
  if (!cache.has(code)) {
    if (cache.size > 50) cache.clear();
    let pins: PinUse | null = null;
    try { pins = compile(code).pins; } catch { /* reported by the editor */ }
    cache.set(code, pins);
  }
  return cache.get(code)!;
}
