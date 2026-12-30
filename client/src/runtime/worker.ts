import type { ProjectDoc } from "@protolab/shared";
import type { Interaction } from "../parts/types";
import type { Batch } from "./signals";
import { Simulation, type Snapshot } from "./simulation";

export type ToWorker =
  | { type: "start"; doc: ProjectDoc } | { type: "doc"; doc: ProjectDoc }
  | { type: "interact"; part: string; state: Interaction } | { type: "serial"; text: string }
  /** Whether anyone is looking at the signals. `clear` also forgets what was recorded. */
  | { type: "signals"; on: boolean; clear?: boolean };
export interface FromWorker { snapshot: Snapshot; serial: string; error: { message: string; line: number } | null; signals?: Batch }

const TICK_MS = 16;
let sim: Simulation | null = null;
let last = 0;
/** Signals are only sent while someone looks. The first time, that is everything so far. */
let watching: "no" | "whole" | "new" = "no";
const publish = () => {
  if (!sim) return;
  const signals = watching !== "no" ? sim.recorder?.take(watching === "whole") : undefined;
  if (watching === "whole") watching = "new";
  postMessage({ snapshot: sim.snapshot(), serial: sim.takeSerial(), error: sim.error, ...(signals && { signals }) } satisfies FromWorker);
};

/** A tap can be over before the clock moves on, and then the sketch would never see it. So every press lasts at least this long. */
const TAP_MS = 40;
const taps = new Map<string, { at: number; end?: ReturnType<typeof setTimeout> }>();
function touch(part: string, state: Interaction) {
  const tap = taps.get(part), left = tap && state.pressed === false ? tap.at + TAP_MS - performance.now() : 0;
  if (state.pressed !== undefined) clearTimeout(tap?.end);
  if (state.pressed) taps.set(part, { at: performance.now() });
  if (tap && left > 0) tap.end = setTimeout(() => sim?.interact(part, state), left); else sim?.interact(part, state);
}

onmessage = ({ data }: MessageEvent<ToWorker>) => {
  switch (data.type) {
    case "start":
      sim = new Simulation(data.doc);
      sim.record();
      last = performance.now();
      publish();
      setInterval(() => {
        const now = performance.now();
        // After a stall the clock slows down instead of racing to catch up.
        const step = Math.min(50, now - last);
        last = now;
        if (!sim || sim.halted) return;
        sim.advance(step);
        publish();
      }, TICK_MS);
      break;
    case "doc": sim?.updateDoc(data.doc); break;
    case "interact": touch(data.part, data.state); break;
    case "serial": sim?.sendSerial(data.text); break;
    case "signals":
      watching = data.on ? "whole" : "no";
      if (data.clear) sim?.forget();
      if (data.on) publish(); // a paused run sends nothing by itself
      break;
  }
};
