import type { ProjectDoc } from "@protolab/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectStore } from "../storage/types";
import { useProject } from "../workbench/useProject";
import type { FromLab } from "./labs.worker";
import { labOf, stepsOf, type Lab, type Step } from "./labs";
import { bare } from "../bench3d/shapes/kinds";
import { loads } from "../lib/update";

const THINK_MS = 250;
/** Going back waits longer, so moving a wire from one hole to another doesn't count as removing it. */
const SURE_MS = 550;
/** After Run, the student gets to see it happen before the step ticks itself. */
const WATCH_MS = 1500;
export interface LabView { lab: Lab; steps: Step[]; done: Set<string>; /** What the last check saw, for a step that isn't right yet. */ saw?: { step: string; text: string }; checking: boolean; /** Steps that were done until something changed. */ reopened: Set<string>; finished: boolean }

/** Checks a Guided Lab in a worker as the student works, ticks its steps and saves the progress. */
export function useLab(doc: ProjectDoc | null, id: string | null, running: boolean, store: ProjectStore): LabView | null {
  const setSteps = useProject((s) => s.setSteps);
  const worker = useRef<Worker | null>(null), asked = useRef(0);
  const [saw, setSaw] = useState<LabView["saw"]>(), [checking, setChecking] = useState(false), [reopened, setReopened] = useState<Set<string>>(new Set());
  const lab = labOf(doc?.lab?.id), on = !!lab;
  useEffect(() => {
    if (!on) return;
    const w = loads(new Worker(new URL("./labs.worker.ts", import.meta.url), { type: "module" }));
    w.onmessage = ({ data }: MessageEvent<FromLab>) => { 
      const now = useProject.getState().doc;
      if (data.n !== asked.current || !now?.lab) return;
      setChecking(false); setSaw(data.saw);
      const lost = now.lab.done.filter((x) => !data.done.includes(x)), all = stepsOf(now).length;
      const apply = () => {
        if (data.n !== asked.current) return;
        if (lost.length) setReopened((was) => new Set([...was, ...lost]));
        setSteps(data.done, data.done.length === all);
      };
      if (lost.length) setTimeout(apply, SURE_MS); else apply();
    };
    worker.current = w;
    return () => { asked.current++; w.terminate(); worker.current = null; setReopened(new Set()); setSaw(undefined); setChecking(false); };
  }, [on, id, setSteps]);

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
    const t = setTimeout(() => worker.current?.postMessage({ n, doc: bare(doc), running: live }), wait);
    return () => clearTimeout(t);
  }, [doc, on, live]);

  // The steps' words depend on the board and the language, not on every keystroke.
  const steps = useMemo(() => (doc ? stepsOf(doc) : []), [doc?.lab?.id, doc?.parts, doc?.files[0].language]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = useMemo(() => new Set(doc?.lab?.done), [doc?.lab]);
  const count = steps.filter((s) => done.has(s.id)).length, total = steps.length, finished = !!doc?.lab?.finished || (total > 0 && count === total), key = lab && id ? `${lab.id} ${id} ${count} ${total} ${finished}` : "";
  const saved = useRef("");
  useEffect(() => {
    // A plan isn't one of the labs the dashboard keeps count of.
    if (!key || key === saved.current || !lab || lab.plan || !id) return;
    saved.current = key;
    // Ticks are saved with the project as well, so a failure here only leaves the dashboard behind until the next tick.
    store.saveLab(lab.id, { project: id, done: count, total, finished }).catch(() => { saved.current = ""; });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return lab ? { lab, steps, done, ...(saw && { saw }), checking, reopened, finished } : null;
}
