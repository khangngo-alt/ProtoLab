import type { PinRef, ProjectDoc } from "@protolab/shared";
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { measure } from "../circuit/meter";
import type { Netlist } from "../circuit/netlist";
import { boardPart } from "../parts/registry";
import type { Interaction } from "../parts/types";
import { burnedAct } from "../runtime/simulation";
import { useSim } from "../runtime/useSim";

export type Probe = "red" | "black";
export type Probes = Record<Probe, PinRef | null>;
export const PROBE_COLOR: Record<Probe, string> = { red: "#e5484d", black: "#24282d" };

const scaled = (v: number, unit: string) => {
  const a = Math.abs(v), [k, p] = a >= 1e6 ? [1e6, "M"] : a >= 1e3 ? [1e3, "k"] : a > 0 && a < 1 && unit === "V" ? [1e-3, "m"] : [1, ""];
  return `${(v / k).toFixed(a / k >= 100 ? 1 : 2)} ${p}${unit}`;
};

interface Props { doc: ProjectDoc; net: Netlist; probes: Probes; placing: Probe | null; pressed: string | null; place(p: Probe): void; close(): void }
export function Meter({ doc, net, probes, placing, pressed, place, close }: Props) {
  const [mode, setMode] = useState<"volts" | "ohms">("volts");
  const { status, snapshot, act: doing } = useSim();
  const live = status !== "idle";
  const { red, black } = probes;
  const ready = red && black && net.pin(red.part, red.pin) && net.pin(black.part, black.pin);
  const reading = useMemo(() => {
    if (!ready || (mode === "ohms" && live)) return null;
    const board = boardPart(doc);
    const act: Record<string, Interaction> = { ...doing };
    for (const [id, a] of Object.entries(burnedAct(Object.entries(snapshot?.leds ?? {}).flatMap(([key, l]) => (l.burned ? [key] : []))))) act[id] = { ...act[id], ...a };
    for (const [id, a] of Object.entries(snapshot?.state ?? {})) act[id] = { ...act[id], ...a };
    if (pressed) act[pressed] = { ...act[pressed], pressed: true };
    return measure(doc, mode, red, black, { act, caps: snapshot?.caps ?? {}, pins: board && snapshot ? { [board.id]: snapshot.pins } : {} }, net);
  }, [ready, mode, live, doc, net, red, black, snapshot, pressed, doing]);
  const name = (r: PinRef | null) => { const p = r && net.pin(r.part, r.pin); return p ? (p.def.label ?? p.def.name) : "Not placed"; };
  const help = placing ? `Click any pin or hole for the ${placing} probe.` : mode === "ohms" && live ? "Stop the simulation first. Measuring resistance on a powered circuit gives wrong readings and can damage a real meter."
    : reading?.note ?? (mode === "ohms" ? "Measured with the power unplugged." : live ? "" : "Power is on, but your sketch isn't running.");
  return (
    <section aria-label="Multimeter" className="absolute top-3 right-3 w-60 rounded-lg border border-line bg-panel p-3 shadow-xl">
      <header className="flex items-center justify-between"><h2 className="text-sm font-semibold">Multimeter</h2><button className="btn btn-bare -mr-1 px-1.5" aria-label="Close multimeter" onClick={close}><X className="size-4" /></button></header>
      <output data-testid="meter" className="mt-2 block rounded bg-[#c4cfb4] px-3 py-1.5 text-right font-mono text-2xl font-medium text-[#1c2418]">
        {reading ? (reading.value === Infinity ? "OL" : scaled(Object.is(Number(reading.value.toFixed(4)), -0) ? 0 : reading.value, mode === "volts" ? "V" : "Ω")) : "- - -"}
      </output>
      <div className="mt-2 grid grid-cols-2 gap-1 rounded-md bg-bench p-1" role="group" aria-label="What to measure">
        {(["volts", "ohms"] as const).map((m) => <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)} className={`h-7 rounded text-sm ${mode === m ? "bg-raised font-medium" : "text-mute"}`}>{m === "volts" ? "Volts" : "Ohms"}</button>)}
      </div>
      <div className="mt-2 grid gap-1">
        {(["red", "black"] as const).map((p) => (
          <button key={p} onClick={() => place(p)} aria-pressed={placing === p} className={`flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-raised ${placing === p ? "ring-1 ring-amber" : ""}`}>
            <span className="size-3 rounded-full border border-mute" style={{ background: PROBE_COLOR[p] }} />{p === "red" ? "Red probe" : "Black probe"}<span className="ml-auto truncate font-mono text-xs text-mute">{name(probes[p])}</span>
          </button>
        ))}
      </div>
      {help && <p className="mt-2 text-xs text-mute">{help}</p>}
    </section>
  );
}
