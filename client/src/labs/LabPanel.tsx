import type { ProjectDoc } from "@protolab/shared";
import { ArrowRight, Check, Code, Eye, Lightbulb } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Move } from "../circuit/coach";
import { hasBoard, kitOf } from "./boards";
import { LABS, labNumber, type Step } from "./labs";
import { missing } from "./missing";
import { show } from "./show";
import type { LabView } from "./useLab";

interface Props { view: LabView; doc: ProjectDoc; running: boolean; shown: Move | null; onShow(m: Move | null): void; onNext(lab: string): void; onLeave(): void }
/** The Lab tab: one open step at a time, with help that gets clearer each time it is asked for. */
export function LabPanel({ view, doc, running, shown, onShow, onNext, onLeave }: Props) {
  const { lab, steps, done, saw, checking, reopened, finished } = view, n = labNumber(lab.id), count = steps.filter((s) => done.has(s.id)).length;
  const current = steps.find((s) => !done.has(s.id))?.id ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  /** How many times help was asked for, by step. */
  const [help, setHelp] = useState<Record<string, number>>({});
  // Whatever was opened to read again closes when the lab moves on.
  useEffect(() => setPicked(null), [current]);
  const back = current !== null && reopened.has(current), list = useRef<HTMLOListElement>(null);
  useEffect(() => { if (back) list.current?.querySelector(`[data-step="${current}"]`)?.scrollIntoView({ block: "nearest" }); }, [back, current]);
  const open = picked ?? current, end = useRef<HTMLElement>(null);
  useEffect(() => { if (finished) end.current?.scrollIntoView({ block: "nearest" }); }, [finished]);
  if (!hasBoard(doc)) return <p className="p-4 text-sm">This lab needs a board. Add one from the parts list, and its steps will show up here.</p>;
  return (
    <div className="h-full overflow-y-auto" data-testid="lab-panel">
      <header className="px-4 pt-3 pb-3">
        <div className="flex items-baseline justify-between gap-3"><h2 className="font-semibold">Lab {n}: {lab.name}</h2><span className="shrink-0 text-xs text-mute">{count} of {steps.length} steps</span></div>
        <div role="progressbar" aria-label="Lab progress" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={count} className="mt-2 h-1 overflow-hidden rounded-full bg-line"><div className="h-full bg-live transition-[width]" style={{ width: `${(count / steps.length) * 100}%` }} /></div>
        {!finished && count === 0 && <p className="mt-2.5 text-sm text-mute">{lab.intro(kitOf(doc))}</p>}
      </header>
      {finished && (
        <section ref={end} data-testid="lab-done" className="mx-4 mb-3 rounded-lg bg-live/12 p-3 text-sm">
          <h3 className="flex items-center gap-2 font-semibold text-live"><Check className="size-4.5" />You finished it</h3>
          <p className="mt-2 font-medium">What you learned</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{lab.learned.map((l) => <li key={l}>{l}</li>)}</ul>
          <p className="mt-2 font-medium">Try this next</p><p className="mt-0.5">{lab.next}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {LABS[n] && <button className="btn btn-main" onClick={() => onNext(LABS[n].id)}>Lab {n + 1}: {LABS[n].name}<ArrowRight className="size-4" /></button>}
            <button className="btn btn-quiet" onClick={onLeave}>All labs</button>
          </div>
        </section>
      )}
      <ol ref={list} className="border-t border-line" aria-live="polite">
        {steps.map((s, i) => {
          const ok = done.has(s.id), is = open === s.id;
          return (
            <li key={s.id} data-step={s.id} data-done={ok} className={`border-b border-line ${is ? "bg-raised/40" : ""}`}>
              <h3><button className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm" aria-expanded={is} onClick={() => setPicked(is ? "" : s.id)}>
                <span className={`grid size-5 shrink-0 place-items-center rounded-full text-xs ${ok ? "bg-live text-bench" : s.id === current ? "bg-amber font-semibold text-bench" : "border border-line text-mute"}`}>{ok ? <Check className="size-3.5" aria-label="Done" /> : i + 1}</span>
                <span className={ok ? "text-mute" : s.id === current ? "font-medium" : "text-mute"}>{s.title}</span>
              </button></h3>
              {is && <Open s={s} ok={ok} back={reopened.has(s.id)} doc={doc} level={help[s.id] ?? 0} more={(l) => setHelp({ ...help, [s.id]: l })} saw={saw?.step === s.id ? saw.text : undefined} checking={checking && s.id === current && "run" in s.goal} running={running} shown={shown} onShow={onShow} />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Open({ s, ok, back, doc, level, more, saw, checking, running, shown, onShow }: { s: Step; ok: boolean; back: boolean; doc: ProjectDoc; level: number; more(level: number): void; saw?: string; checking: boolean; running: boolean; shown: Move | null; onShow(m: Move | null): void }) {
  const [stuck, setStuck] = useState(false);
  useEffect(() => setStuck(false), [doc]);
  const gone = useMemo(() => (back && !ok ? missing(s.goal, doc) : ""), [back, ok, s.goal, doc]);
  const draws = "on" in s.goal || s.goal.run === "dimmer", showing = shown?.label === s.id;
  const point = () => { if (showing) return onShow(null); const next = show(s.goal, doc); if (next) onShow({ label: s.id, doc: next }); else setStuck(true); };
  return (
    <div className="px-4 pb-3.5 pl-11.5 text-sm">
      {!ok && back && !saw && !checking && <p data-testid="lab-back" className="mb-2.5 rounded-md bg-amber/12 px-3 py-2 text-amber">{"on" in s.goal ? `This step was done, but something has changed. ${gone} Put it back, or undo your last change.` : "This worked until something changed. Press Run to check it again."}</p>}
      <p>{s.how}</p>
      <p className="mt-1.5 text-mute">{s.why}</p>
      {!ok && saw && <p data-testid="lab-saw" className="mt-2.5 rounded-md bg-amber/12 px-3 py-2 text-amber">{saw}</p>}
      {!ok && checking && !saw && <p className="mt-2.5 text-mute">Watching what your code does…</p>}
      {s.hints.slice(0, level).map((h, i) => <p key={h} data-hint={i + 1} className="mt-2.5 flex gap-2"><Lightbulb className="mt-0.5 size-4 shrink-0 text-amber" /><span>{h}</span></p>)}
      {level > 2 && s.code && <><p className="mt-2.5 text-mute">Here is one finished version. Type it in yourself, a line at a time, and see what each one does.</p><pre data-testid="lab-code" className="mt-1.5 overflow-x-auto rounded-md bg-bench p-3 font-mono text-xs leading-5 select-none">{s.code}</pre></>}
      {stuck && <p className="mt-2.5 text-mute">I can't draw this one from how the bench looks now. Check the Lab TA tab, or clear some space on the breadboard and ask again.</p>}
      {!ok && (
        <div className="mt-3 flex flex-wrap gap-2">
          {level < 2 && <button className="btn btn-quiet" onClick={() => more(level + 1)}><Lightbulb className="size-4" />{level ? "Another hint" : "Hint"}</button>}
          {level >= 2 && draws && <button className="btn btn-main" aria-pressed={showing} onClick={point}><Eye className="size-4" />{showing ? "Hide" : "Show me where"}</button>}
          {level === 2 && s.code && <button className="btn btn-main" onClick={() => more(3)}><Code className="size-4" />Show me the code</button>}
          {"run" in s.goal && !running && <span className="self-center text-xs text-mute">This one is checked when you press Run.</span>}
        </div>
      )}
    </div>
  );
}
