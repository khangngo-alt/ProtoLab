import type { ProjectDoc } from "@protolab/shared";
import { create } from "zustand";
import { emptyPlot, feed, type Plot } from "../editor/plot";
import type { Interaction } from "../parts/types";
import { play } from "./sound";
import type { Snapshot } from "./simulation";
import { trim, type Batch, type Entry } from "./signals";
import type { FromWorker, ToWorker } from "./worker";
import { bare } from "../bench3d/shapes/kinds";
import { loads } from "../lib/update";

const SERIAL_LIMIT = 40_000;
/** The history of every pin. The lists grow in place, and each update comes in a new wrapper so that the page notices. */
export interface Signals { pins: Record<string, Entry[]>; restarts: number[]; /** Virtual microseconds. */ now: number }
export const noSignals: Signals = { pins: {}, restarts: [], now: 0 };
function gather(was: Signals, b: Batch, now: number): Signals {
  const pins = b.whole ? b.pins : { ...was.pins };
  if (!b.whole) for (const pin in b.pins) {
    const list = (pins[pin] ??= []);
    for (const e of b.pins[pin]) list.push(e);
    trim(list, now);
  }
  return { pins, restarts: b.whole ? b.restarts : b.restarts.length ? [...was.restarts, ...b.restarts] : was.restarts, now };
}
interface SimState {
  status: "idle" | "running" | "paused";
  snapshot: Snapshot | null;
  serial: string;
  plot: Plot;
  signals: Signals;
  /** What the student is doing to each part, such as the light on a sensor. Kept between runs, never saved. */
  act: Record<string, Interaction>;
  error: { message: string; line: number } | null;
  start(doc: ProjectDoc): void;
  stop(): void;
  updateDoc(doc: ProjectDoc): void;
  interact(part: string, state: Interaction): void;
  send(text: string): void;
  clearSerial(): void;
  /** Starts or stops the flow of signals to the page. */
  watchSignals(on: boolean): void;
  clearSignals(): void;
}
let worker: Worker | null = null;
let watching = false;
const post = (m: ToWorker) => worker?.postMessage(m);

/** Runs the simulation in a worker, so no sketch can freeze the page. */
export const useSim = create<SimState>((set, get) => ({
  status: "idle", snapshot: null, serial: "", plot: emptyPlot, signals: noSignals, act: {}, error: null,
  start(doc) {
    get().stop();
    worker = loads(new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));
    const mine = worker;
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (worker !== mine) return;
      play(data.snapshot.sounds);
      set((s) => ({
        snapshot: data.snapshot, error: data.error,
        status: data.error ? "idle" : data.snapshot.halted ? "paused" : "running",
        serial: data.serial ? (s.serial + data.serial).slice(-SERIAL_LIMIT) : s.serial,
        plot: data.serial ? feed(s.plot, data.serial) : s.plot,
        ...(data.signals && { signals: gather(s.signals, data.signals, data.snapshot.timeMs * 1000) }),
      }));
    };
    worker.onerror = (e) => { if (worker === mine) { get().stop(); set({ error: { message: `The simulator stopped unexpectedly: ${e.message}`, line: 1 } }); } };
    set({ status: "running", snapshot: null, serial: "", plot: emptyPlot, signals: noSignals, error: null });
    post({ type: "start", doc: bare(doc) });
    if (watching) post({ type: "signals", on: true });
    for (const [part, state] of Object.entries(get().act)) post({ type: "interact", part, state });
  },
  stop() { worker?.terminate(); worker = null; play({}); set({ status: "idle", snapshot: null }); },
  updateDoc: (doc) => post({ type: "doc", doc: bare(doc) }),
  interact(part, state) { set((s) => ({ act: { ...s.act, [part]: { ...s.act[part], ...state } } })); post({ type: "interact", part, state }); },
  send: (text) => post({ type: "serial", text }),
  clearSerial: () => set({ serial: "", plot: emptyPlot }),
  watchSignals(on) { watching = on; post({ type: "signals", on }); },
  clearSignals() { set({ signals: noSignals }); post({ type: "signals", on: watching, clear: true }); },
}));
