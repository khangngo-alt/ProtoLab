import type { ProjectDoc } from "@protolab/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectStore } from "../storage/types";
import { useProject } from "../workbench/useProject";
import type { FromLab } from "./labs.worker";
import { labOf, stepsOf, type Lab, type Step } from "./labs";

const THINK_MS = 250;
/** After Run, the student gets to see it happen before the step ticks itself. */
const WATCH_MS = 1500;
export interface LabView { lab: Lab; steps: Step[]; done: Set<string>; /** What the last check saw, for a step that isn't right yet. */ saw?: { step: string; text: string }; checking: boolean }

/** Checks a Guided Lab in a worker as the student works, ticks its steps and saves the progress. */
export function useLab(doc: ProjectDoc | null, id: string | null, running: boolean, store: ProjectStore): LabView | null {
  const tick = useProject((s) => s.tick);
  const worker = useRef<Worker | null>(null), asked = useRef(0);
  const [saw, setSaw] = useState<LabView["saw"]>(), [checking, setChecking] = useState(false);
  const lab = labOf(doc?.lab?.id), on = !!lab;
  useEffect(() => {
    if (!on) return;
    const w = new Worker(new URL("./labs.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = ({ data }: MessageEvent<FromLab>) => { if (data.n !== asked.current) return; setChecking(false); setSaw(data.saw); if (data.done.length) tick(data.done); };
    worker.current = w;
    return () => { w.terminate(); worker.current = null; setSaw(undefined); setChecking(false); };
  }, [on, id, tick]);

  // The board runs the code it was started with. Code typed since then has to be run before it counts.
  const ran = useRef<string | null>(null), code = doc?.files[0].content;
  if (!running) ran.current = null; else ran.current ??= code ?? "";
  const live = running && ran.current === code, startedAt = useRef(0);
  useEffect(() => { if (running) startedAt.current = performance.now(); }, [running]);
  useEffect(() => {
    if (!doc || !on) return;
    // An answer to the bench as it was a moment ago is worth nothing.
    const n = ++asked.current; setSaw(undefined); setChecking(live);
    const wait = live ? Math.max(THINK_MS, WATCH_MS - (performance.now() - startedAt.current)) : THINK_MS;
    const t = setTimeout(() => worker.current?.postMessage({ n, doc, running: live }), wait);
    return () => clearTimeout(t);
  }, [doc, on, live]);

  // The steps' words depend on the board and the language, not on every keystroke.
  const steps = useMemo(() => (doc ? stepsOf(doc) : []), [doc?.lab?.id, doc?.parts, doc?.files[0].language]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = useMemo(() => new Set(doc?.lab?.done), [doc?.lab]);
  const count = steps.filter((s) => done.has(s.id)).length, total = steps.length, key = lab && id ? `${lab.id} ${id} ${count} ${total}` : "";
  const saved = useRef("");
  useEffect(() => {
    if (!key || key === saved.current || !lab || !id) return;
    saved.current = key;
    // Ticks are saved with the project as well, so a failure here only leaves the dashboard behind until the next tick.
    store.saveLab(lab.id, { project: id, done: count, total, finished: count === total }).catch(() => { saved.current = ""; });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return lab ? { lab, steps, done, ...(saw && { saw }), checking } : null;
}
