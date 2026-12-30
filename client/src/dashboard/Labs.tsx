import type { LabProgress, ProjectSummary } from "@protolab/shared";
import { Check } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { LABS } from "../labs/labs";
import { TEMPLATES } from "../lib/templates";
import { BoardList } from "./NewProject";
import { Preview } from "./Preview";

/** What each lab ends up looking like. The finished circuits are close enough to these templates. */
const PICTURE: Record<string, string> = { light: "Blink", blink: "Blink", button: "Button and LED", knob: "Dimmer knob", parking: "Parking sensor" };
const pictureOf = (lab: string) => {
  const doc = TEMPLATES.find((t) => t.name === PICTURE[lab])!.doc();
  return lab !== "light" ? doc : { ...doc, wires: doc.wires.map((w) => (w.from.pin === "D13" ? { ...w, from: { ...w.from, pin: "5V" }, color: "#e5484d", bends: [{ x: 15, y: 23 }, { x: 29, y: 23 }, { x: 29, y: -3 }] } : w)) };
};
interface Props { progress: Record<string, LabProgress>; projects: ProjectSummary[]; busy: boolean; start(lab: string, board: string): void; resume(project: string): void }
/** The five Guided Labs, with how far the student got in each. */
export function Labs({ progress, projects, busy, start, resume }: Props) {
  const [picking, setPicking] = useState<string | null>(null), box = useRef<HTMLDialogElement>(null);
  const pictures = useMemo(() => LABS.map((l) => pictureOf(l.id)), []);
  useEffect(() => { if (picking) box.current?.showModal(); else box.current?.close(); }, [picking]);
  const name = LABS.find((l) => l.id === picking)?.name;
  const upNext = LABS.find((l) => !progress[l.id]?.finished)?.id;
  return (
    <section aria-label="Guided Labs" className="mt-14 border-t border-line pt-8">
      <h2 className="text-lg font-semibold">Guided Labs</h2>
      <p className="mt-1 max-w-prose text-sm text-mute">New to circuits? Start here. You build each one yourself, step by step, and every step checks what your circuit really does.</p>
      <ol className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
        {LABS.map((l, i) => {
          const p = progress[l.id], left = p && projects.some((x) => x.id === p.project), going = left && p.done > 0 && p.done < p.total;
          return (
            <li key={l.id} data-lab={l.id} className="flex flex-col">
              <span className="dot-grid block h-32 overflow-hidden rounded-lg border border-line p-2"><Preview layout={pictures[i]} /></span>
              <h3 className="mt-2 px-1 font-medium">{i + 1}. {l.name}</h3>
              <p className="mt-0.5 flex-1 px-1 text-sm text-mute">{l.about}</p>
              <p className="mt-2 flex h-5 items-center gap-1.5 px-1 text-xs text-mute">{p?.finished && <span className="flex items-center gap-1 text-live"><Check className="size-3.5" />Finished</span>}{going && `${p.done} of ${p.total} steps`}</p>
              <div className="mt-1.5 flex gap-2 px-1">
                {going ? <button className="btn btn-main" disabled={busy} aria-label={`Continue ${l.name}`} onClick={() => resume(p.project)}>Continue</button> : null}
                <button className={`btn ${!going && l.id === upNext ? "btn-main" : "btn-quiet"}`} disabled={busy} aria-label={`${going ? "Start over" : p?.finished ? "Do it again" : "Start"}: ${l.name}`} onClick={() => setPicking(l.id)}>{going ? "Start over" : p?.finished ? "Do it again" : "Start"}</button>
              </div>
            </li>
          );
        })}
      </ol>
      <dialog ref={box} aria-label="Choose a board for the lab" onClose={() => setPicking(null)} onClick={(e) => { if (e.target === e.currentTarget) setPicking(null); }} className="m-auto w-80 rounded-lg border border-line bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/50">
        {picking && <div className="p-3"><h3 className="px-2 text-sm font-semibold">{name}: which board do you have?</h3><p className="mt-0.5 px-2 text-sm text-mute">No board at home? Pick the Arduino Uno.</p><BoardList busy={busy} choose={(b) => { start(picking, b); setPicking(null); }} /></div>}
      </dialog>
    </section>
  );
}
