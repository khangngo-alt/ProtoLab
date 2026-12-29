import type { ProjectDoc } from "@protolab/shared";
import { create } from "zustand";
import { emptyPlot, feed, type Plot } from "../editor/plot";
import type { Interaction } from "../parts/types";
import { play } from "./sound";
import type { Snapshot } from "./simulation";
import type { FromWorker, ToWorker } from "./worker";

const SERIAL_LIMIT = 40_000;
interface SimState {
  status: "idle" | "running" | "paused";
  snapshot: Snapshot | null;
  serial: string;
  plot: Plot;
  /** What the student is doing to each part, such as the light on a sensor. Kept between runs, never saved. */
  act: Record<string, Interaction>;
  error: { message: string; line: number } | null;
  start(doc: ProjectDoc): void;
  stop(): void;
  updateDoc(doc: ProjectDoc): void;
  interact(part: string, state: Interaction): void;
  send(text: string): void;
  clearSerial(): void;
}
let worker: Worker | null = null;
const post = (m: ToWorker) => worker?.postMessage(m);

/** Runs the simulation in a worker, so no sketch can freeze the page. */
export const useSim = create<SimState>((set, get) => ({
  status: "idle", snapshot: null, serial: "", plot: emptyPlot, act: {}, error: null,
  start(doc) {
    get().stop();
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const mine = worker;
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (worker !== mine) return;
      play(data.snapshot.sounds);
      set((s) => ({
        snapshot: data.snapshot, error: data.error,
        status: data.error ? "idle" : data.snapshot.halted ? "paused" : "running",
        serial: data.serial ? (s.serial + data.serial).slice(-SERIAL_LIMIT) : s.serial,
        plot: data.serial ? feed(s.plot, data.serial) : s.plot,
      }));
    };
    worker.onerror = (e) => { if (worker === mine) { get().stop(); set({ error: { message: `The simulator stopped unexpectedly: ${e.message}`, line: 1 } }); } };
    set({ status: "running", snapshot: null, serial: "", plot: emptyPlot, error: null });
    post({ type: "start", doc });
    for (const [part, state] of Object.entries(get().act)) post({ type: "interact", part, state });
  },
  stop() { worker?.terminate(); worker = null; play({}); set({ status: "idle", snapshot: null }); },
  updateDoc: (doc) => post({ type: "doc", doc }),
  interact(part, state) { set((s) => ({ act: { ...s.act, [part]: { ...s.act[part], ...state } } })); post({ type: "interact", part, state }); },
  send: (text) => post({ type: "serial", text }),
  clearSerial: () => set({ serial: "", plot: emptyPlot }),
}));
