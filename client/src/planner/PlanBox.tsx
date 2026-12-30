import { BOARD_TYPES } from "@protolab/shared";
import { ArrowRight } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useMyBoard } from "../dashboard/myBoard";
import { defOf } from "../parts/registry";
import type { Idea } from "./ideas";
import type { Asked } from "./PlanPage";

// Both load with the first question, not with the dashboard.
const PlanPage = lazy(() => import("./PlanPage").then((m) => ({ default: m.PlanPage })));
const EXAMPLES = ["A night light", "A burglar alarm", "Tell me when my plant is thirsty, with a light", "A fan that starts when it's hot", "A thermometer"];
/** The first question on the dashboard. The answer opens as a plan. */
export function PlanBox({ busy, error, open, tryIt }: { busy: boolean; error?: string; open(idea: Idea, board: string, how: "steps" | "finished"): void; tryIt(type: string, board: string): void }) {
  const { board, choose } = useMyBoard(), [text, setText] = useState(""), [asked, setAsked] = useState<Asked | null>(null);
  const ask = async (goal: string) => { setText(goal); const { understandGoal } = await import("./understand"), { start, say, others } = understandGoal(goal, board); setAsked({ start, ...(say && { say }), ...(others && { others }) }); };
  const menu = (label: string) => <select className="field h-9 text-ink" aria-label={label} value={board} onChange={(e) => choose(e.target.value)}>{BOARD_TYPES.map((b) => <option key={b} value={b}>{defOf(b).name}</option>)}</select>;
  return (
    <section aria-label="Project planner" className="mt-10 rounded-lg bg-panel px-5 py-5">
      <h2 className="text-lg font-semibold">What do you want to make?</h2>
      <p className="mt-0.5 text-sm text-mute">Say it in your own words. You get the parts, the wiring and the code for your board.</p>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void ask(text); else setAsked({ start: {} }); }}>
        <input className="field h-9 min-w-60 flex-1" aria-label="What do you want to make?" placeholder="A light that comes on when it gets dark" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} />
        {menu("Your board")}
        <button className="btn btn-main h-9" disabled={busy}>Plan it<ArrowRight className="size-4" /></button>
      </form>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"><span className="text-mute">Try one:</span>{EXAMPLES.map((e) => <button key={e} className="text-amber hover:underline" onClick={() => void ask(e)}>{e}</button>)}</p>
      {asked && <Suspense fallback={null}><PlanPage asked={asked} board={board} busy={busy} error={error} boardMenu={<label className="grid gap-1 text-sm text-mute">Your board{menu("Board for this plan")}</label>} open={(idea, how) => open(idea, board, how)} tryIt={(type) => tryIt(type, board)} close={() => setAsked(null)} /></Suspense>}
    </section>
  );
}
