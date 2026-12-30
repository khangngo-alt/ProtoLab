import type { ReactNode } from "react";
import { ArrowLeft, ListChecks, X, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PartPage } from "../explain/PartPage";
import { defOf } from "../parts/registry";
import type { Language } from "../parts/types";
import { PartPicture } from "../workbench/PartPicture";
import { doesLabel, NOTICES, noticesOn, partsFor, sentence, wiresIn, wiringOf, fitTo, type Does, type Idea, type Notice } from "./ideas";

export interface Asked { start: Partial<Idea>; /** What the planner had to say about the goal. */ say?: string; others?: Idea[] }
interface Props {
  asked: Asked; board: string; language?: Language; busy: boolean;
  /** Lets the student change the board, where there's no bench that decides it. */
  boardMenu?: ReactNode;
  /** Something is open already, and stays as it is. */
  leaving?: boolean;
  error?: string;
  open(idea: Idea, how: "steps" | "finished"): void; tryIt(type: string): void; close(): void;
}
/** A window with one plan: the idea, its parts and its wiring, and two ways to go on. */
export function PlanPage(props: Props) {
  const box = useRef<HTMLDialogElement>(null), { close } = props;
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} aria-label="Project plan" onClose={close} onClick={(e) => { if (e.target === e.currentTarget) close(); }} className="m-auto max-h-[90vh] w-[44rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-line bg-panel p-0 text-sm text-ink shadow-2xl backdrop:bg-black/50">
      <Plan {...props} />
    </dialog>
  );
}
function Plan({ asked, board, language, busy, boardMenu, leaving, error, open, tryIt, close }: Props) {
  const [picked, setPicked] = useState(asked), [part, setPart] = useState<string | null>(null), scroll = useRef<HTMLDivElement>(null);
  const { start, say, others } = picked, notices = noticesOn(board), whole = start.notice && start.does ? fitTo(start as Idea, board) : null, notice = whole?.notice ?? start.notice, does = whole?.does ?? start.does;
  // Changing a menu answers the question, so what was said about the old goal no longer applies.
  const pick = (next: Partial<Idea>) => setPicked({ start: next });
  const chooseNotice = (n: Notice) => pick({ notice: n, ...(does && NOTICES[n].does.includes(does) ? { does } : NOTICES[n].does.length === 1 ? { does: NOTICES[n].does[0] } : {}) });
  const can = notice ? NOTICES[notice].does : (["light", "buzz", "both", "fan", "arm", "screen"] satisfies Does[]), groups = [...new Set(notices.map((n) => NOTICES[n].group))];
  // A plan that only knows what to do offers the things that go with it.
  const fits = (n: Notice) => !does || !!notice || NOTICES[n].does.includes(does);
  useEffect(() => { scroll.current?.scrollTo(0, 0); }, [part]);
  const name = defOf(board).name, count = whole ? wiresIn(whole, board) : 0;
  if (part) return (
    <div ref={scroll} className="max-h-[90vh] overflow-y-auto">
      <div className="sticky top-0 z-10 border-b border-line bg-panel px-2 py-1.5"><button autoFocus className="btn btn-bare h-8 px-2" onClick={() => setPart(null)}><ArrowLeft className="size-4" />Back to the plan</button></div>
      <PartPage type={part} board={board} language={language} busy={busy} leaving={leaving} onTry={() => tryIt(part)} />
    </div>
  );
  return (
    <div className="flex max-h-[90vh] flex-col" data-testid="plan" data-plan={whole ? `${whole.notice}-${whole.does}` : undefined}>
      <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-5">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-xl font-semibold text-balance" aria-live="polite">{whole ? sentence(whole) : "What should it notice, and what should it do?"}</h2>
          <button className="btn btn-bare -mt-1 -mr-2 h-8 px-2" aria-label="Close" onClick={close}><X className="size-4" /></button>
        </div>
        {say && <p data-testid="plan-says" className="mt-2 max-w-prose rounded-md bg-amber/12 px-3 py-2 text-amber">{say}</p>}
        {others && <div className="mt-3 flex flex-wrap gap-2">{others.map((o) => <button key={o.notice} className="btn btn-quiet h-auto py-1.5 text-left" aria-pressed={o.notice === notice && o.does === does} onClick={() => setPicked({ ...picked, start: o })}>{sentence(o)}</button>)}</div>}
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-mute">Notice
            <select className="field h-9 w-56 text-ink" aria-label="Notice" value={notice ?? ""} onChange={(e) => chooseNotice(e.target.value as Notice)}>
              {!notice && <option value="" disabled>Choose one</option>}
              {groups.map((g) => { const list = notices.filter((n) => NOTICES[n].group === g && fits(n)); return list.length > 0 && <optgroup key={g} label={g}>{list.map((n) => <option key={n} value={n}>{NOTICES[n].label}</option>)}</optgroup>; })}
            </select>
          </label>
          <label className="grid gap-1 text-mute">Do
            <select className="field h-9 w-56 text-ink" aria-label="Do" value={does ?? ""} onChange={(e) => pick({ ...(notice && { notice }), does: e.target.value as Does })}>
              {!does && <option value="" disabled>Choose one</option>}
              {can.map((d) => <option key={d} value={d}>{doesLabel(d, notice ?? "dark")}</option>)}
            </select>
          </label>
          {boardMenu}
        </div>
        {whole && (
          <>
            <h3 className="mt-6 font-semibold">Parts you need</h3>
            <ul className="mt-2 -mx-1.5 flex flex-wrap" aria-label="Parts you need">
              {partsFor(whole, board).map((n) => { const label = `${n.value ? `${n.value} ` : ""}${n.value ? defOf(n.type).name.toLowerCase() : defOf(n.type).name}`; return (
                <li key={`${n.type}${n.value}`}><button className="flex h-full w-28 flex-col items-center gap-1.5 rounded-lg p-1.5 text-center hover:bg-raised" onClick={() => setPart(n.type)}>
                  <span className="dot-grid relative grid h-18 w-full place-items-center rounded-lg border border-line p-1.5"><PartPicture type={n.type} className="size-full" />{n.count > 1 && <span className="absolute right-1 bottom-1 rounded bg-raised px-1.5 text-xs font-semibold">{n.count}×</span>}</span>{label}
                </button></li>
              ); })}
            </ul>
            <p className="mt-1 text-mute">Click a part to see what it does. You also need {count === 1 ? "one wire" : `about ${count} wires`}.</p>
            <h3 className="mt-6 font-semibold">How it's wired with {/^[AE]/.test(name) ? "an" : "a"} {name}</h3>
            <div className="mt-2 gap-x-8 sm:columns-2">
              {wiringOf(whole, board, language).map((r) => (
                <table key={r.type} className="mb-4 w-full break-inside-avoid"><caption className="pb-0.5 text-left font-medium">{r.name}</caption><tbody>
                  {r.rows.map((x) => <tr key={`${x.leg}${x.to}`} className="border-b border-line align-top last:border-0"><th scope="row" className="w-2/5 py-1 pr-3 text-left font-normal">{x.leg}</th><td className="py-1 text-mute first-letter:uppercase">{x.to}</td></tr>)}
                </tbody></table>
              ))}
            </div>
          </>
        )}
      </div>
      {whole && (
        <div className="border-t border-line px-5 py-3.5">
          {error && <p role="alert" className="mb-2 text-danger">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-main h-9" disabled={busy} onClick={() => open(whole, "steps")}><ListChecks className="size-4" />Build it step by step</button>
            <button className="btn btn-quiet h-9" disabled={busy} onClick={() => open(whole, "finished")}><Zap className="size-4" />Open it finished</button>
            <span className="text-xs text-mute">{busy ? "Opening…" : leaving ? "Both open a new project. This one is saved and stays as it is." : "Both open a new project, with the code included."}</span>
          </div>
        </div>
      )}
    </div>
  );
}
