import type { ProjectDoc } from "@protolab/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Advice, Move } from "../circuit/coach";
import { CoachMemory, type CoachView } from "./memory";
import { bare, dress } from "../bench3d/shapes/kinds";
import { loads } from "../lib/update";

const THINK_MS = 200;
const PAUSE_MS = 2000;

/** The same fix in newer advice, for a click that came before the coach had looked at the latest edit. */
export const sameMove = (old: Advice[], move: Move, fresh: Advice[]): Move | undefined => {
  const from = old.find((a) => a.moves.includes(move));
  return fresh.find((a) => a.goal === from?.goal && a.rule === from.rule)?.moves.find((m) => m.label === move.label);
};
/** What the coach shows, with everything it found and the project it found it in, which can be a moment behind. */
export interface CoachState extends CoachView { doc?: ProjectDoc; advice: Advice[] }
/** Runs the coach in a worker after each edit and decides when to speak up. */
export function useCoach(doc: ProjectDoc | null, running: boolean): CoachState {
  const [result, setResult] = useState<{ doc: ProjectDoc; advice: Advice[] } | null>(null);
  const [settledDoc, setSettledDoc] = useState<ProjectDoc | null>(null);
  const [memory] = useState(() => new CoachMemory());
  const worker = useRef<Worker | null>(null);
  const asked = useRef<{ n: number; doc: ProjectDoc | null }>({ n: 0, doc: null });

  useEffect(() => {
    const w = loads(new Worker(new URL("../circuit/coach.worker.ts", import.meta.url), { type: "module" }));
    w.onmessage = ({ data }: MessageEvent<{ n: number; advice: Advice[] }>) => { if (data.n !== asked.current.n || !asked.current.doc) return; const { doc } = asked.current; setResult({ doc, advice: doc.shapes ? data.advice.map((a) => ({ ...a, moves: a.moves.map((m) => ({ ...m, doc: dress(m.doc, doc) })) })) : data.advice }); };
    worker.current = w;
    return () => { w.terminate(); worker.current = null; };
  }, []);
  useEffect(() => {
    if (!doc) return;
    memory.next();
    const think = setTimeout(() => { asked.current = { n: asked.current.n + 1, doc }; worker.current?.postMessage({ n: asked.current.n, doc: bare(doc) }); }, THINK_MS);
    const pause = setTimeout(() => setSettledDoc(doc), PAUSE_MS);
    return () => { clearTimeout(think); clearTimeout(pause); };
  }, [doc, memory]);

  return useMemo(() => {
    if (!result) return { later: [], advice: [] };
    const ids = new Set(result.doc.parts.map((p) => p.id));
    const settled = running || settledDoc === result.doc;
    // Goals look like "led:<part id>" or "<rule>:<part ids>"; rules about wiring alone have no part.
    return { ...memory.view(result.advice, settled, (goal) => goal.slice(goal.indexOf(":") + 1).split(",").every((id) => !id || ids.has(id))), doc: result.doc, advice: result.advice };
  }, [result, settledDoc, running, memory]);
}
