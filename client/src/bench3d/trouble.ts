import type { ProjectDoc } from "@protolab/shared";
import type { Snapshot } from "../runtime/simulation";

/** What smokes and what sparks right now: burned parts, ruined pins, and the wires of a short circuit. */
export function troubles(doc: Pick<ProjectDoc, "parts" | "wires">, snap: Snapshot | null | undefined): { smoke: string[]; sparks: string[] } {
  if (!snap) return { smoke: [], sparks: [] };
  const burned = new Set(Object.entries(snap.leds).filter(([, l]) => l.burned).map(([key]) => key.split(".")[0]));
  for (const f of snap.findings) if (f.rule === "pin-damaged") for (const p of f.parts) burned.add(p);
  const wires = new Set(snap.findings.filter((f) => f.rule === "short-circuit").flatMap((f) => f.wires));
  return { smoke: doc.parts.filter((p) => burned.has(p.id)).map((p) => p.id), sparks: doc.wires.filter((w) => wires.has(w.id)).map((w) => w.id) };
}
