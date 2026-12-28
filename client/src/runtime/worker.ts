import type { ProjectDoc } from "@protolab/shared";
import type { Interaction } from "../parts/types";
import { Simulation, type Snapshot } from "./simulation";

export type ToWorker =
  | { type: "start"; doc: ProjectDoc } | { type: "doc"; doc: ProjectDoc }
  | { type: "interact"; part: string; state: Interaction } | { type: "serial"; text: string };
export interface FromWorker { snapshot: Snapshot; serial: string; error: { message: string; line: number } | null }

const TICK_MS = 16;
let sim: Simulation | null = null;
let last = 0;
const publish = () => { if (sim) postMessage({ snapshot: sim.snapshot(), serial: sim.takeSerial(), error: sim.error } satisfies FromWorker); };

onmessage = ({ data }: MessageEvent<ToWorker>) => {
  switch (data.type) {
    case "start":
      sim = new Simulation(data.doc);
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
    case "interact": sim?.interact(data.part, data.state); break;
    case "serial": sim?.sendSerial(data.text); break;
  }
};
