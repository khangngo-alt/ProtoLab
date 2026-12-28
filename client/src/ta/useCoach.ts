import type { ProjectDoc } from "@protolab/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Advice } from "../circuit/coach";
import { CoachMemory, type CoachView } from "./memory";

const THINK_MS = 200;
const PAUSE_MS = 2000;

/** Runs the coach in a worker after each edit and decides when to speak up. */
export function useCoach(doc: ProjectDoc | null, running: boolean): CoachView {
  const [result, setResult] = useState<{ doc: ProjectDoc; advice: Advice[] } | null>(null);
  const [settledDoc, setSettledDoc] = useState<ProjectDoc | null>(null);
  const [memory] = useState(() => new CoachMemory());
  const worker = useRef<Worker | null>(null);
  const asked = useRef<{ n: number; doc: ProjectDoc | null }>({ n: 0, doc: null });

  useEffect(() => {
    const w = new Worker(new URL("../circuit/coach.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = ({ data }: MessageEvent<{ n: number; advice: Advice[] }>) => { if (data.n === asked.current.n && asked.current.doc) setResult({ doc: asked.current.doc, advice: data.advice }); };
    worker.current = w;
    return () => { w.terminate(); worker.current = null; };
  }, []);
  useEffect(() => {
    if (!doc) return;
    memory.next();
    const think = setTimeout(() => { asked.current = { n: asked.current.n + 1, doc }; worker.current?.postMessage({ n: asked.current.n, doc }); }, THINK_MS);
    const pause = setTimeout(() => setSettledDoc(doc), PAUSE_MS);
    return () => { clearTimeout(think); clearTimeout(pause); };
  }, [doc, memory]);

  return useMemo(() => {
    if (!result) return { later: [] };
    const ids = new Set(result.doc.parts.map((p) => p.id));
    const settled = running || settledDoc === result.doc;
    // Goals look like "led:<part id>" or "<rule>:<part ids>"; rules about wiring alone have no part.
    return memory.view(result.advice, settled, (goal) => goal.slice(goal.indexOf(":") + 1).split(",").every((id) => !id || ids.has(id)));
  }, [result, settledDoc, running, memory]);
}
