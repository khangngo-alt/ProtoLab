import { ArrowRight, ChevronRight, Play } from "lucide-react";
import { useMemo } from "react";
import { boardSpec, defOf } from "../parts/registry";
import type { Language, PinDef } from "../parts/types";
import { PartPicture } from "../workbench/PartPicture";
import { exampleBoard, PAGES } from "./pages";
import { wiringFor } from "./wiring";

interface Props {
  type: string;
  /** The student's board, and the language they write in. */
  board: string; language?: Language;
  busy: boolean;
  /** This is the project the page's example opened as. */
  here?: boolean;
  /** Their own project is open, and stays as it is. */
  leaving?: boolean;
  onTry(): void;
}
/** Everything about one part: what it's for, how to wire it here, what goes wrong, and an example to play with. */
export function PartPage({ type, board, language, busy, here, leaving, onTry }: Props) {
  const def = defOf(type), page = PAGES[type], { example } = page;
  const own = boardSpec(type) ? type : board, wiring = useMemo(() => wiringFor(type, board, language), [type, board, language]);
  const on = exampleBoard(type, board), other = on !== null && on !== own, pins = useMemo(() => grouped(def.pins), [def]);
  const notes = [other && `This one uses ${boardName(on)}. ${example.why}`, on === null && "It needs no board.", example.noCode && "There's no code to read.", leaving && "Your own project is saved and stays as it is."].filter(Boolean).join(" ");
  const see = (
    <section className="mx-4 mt-5 rounded-lg bg-raised p-3">
      <h3 className="font-semibold">{here ? "This is the finished example" : "See it working"}</h3>
      <p className="mt-1">{example.see}</p>
      {here ? <p className="mt-2 flex items-center gap-1.5 text-mute"><Play className="size-3.5 shrink-0 fill-current" />Press Run at the top to start it. Then change anything you like.</p> : (
        <>
          <button className="btn btn-main mt-3" disabled={busy} onClick={onTry}>{busy ? "Opening…" : "Try it in a new project"}<ArrowRight className="size-4" /></button>
          {notes && <p className="mt-2 text-xs text-mute">{notes}</p>}
        </>
      )}
    </section>
  );
  return (
    <article data-testid="part-page" data-part={type} className="text-sm">
      <div className="flex items-center gap-4 px-4 pt-4">
        <span className="dot-grid grid size-24 shrink-0 place-items-center rounded-lg border border-line p-2"><PartPicture type={type} className="size-full" /></span>
        <div className="min-w-0"><h2 className="text-lg font-semibold">{def.name}</h2><p className="mt-1">{page.use}</p></div>
      </div>
      {here && see}

      <section className="mt-5 px-4">
        <h3 className="font-semibold">{boardSpec(type) ? "Its pins, to start with" : `How to wire it with ${boardName(own)}`}</h3>
        <table className="mt-1.5 w-full"><tbody>
          {wiring.rows.map((r) => <tr key={r.leg} className="border-b border-line align-top last:border-0"><th scope="row" className="w-2/5 py-1.5 pr-3 text-left font-medium">{r.leg}</th><td className="py-1.5 text-mute">{r.to}</td></tr>)}
        </tbody></table>
        {wiring.note && <p className="mt-2 text-mute">{wiring.note}</p>}
      </section>

      <section className="mt-5 px-4">
        <h3 className="font-semibold">Common mistakes</h3>
        <ul className="mt-1.5 grid gap-3">
          {page.mistakes.map((m) => <li key={m.what}><p className="font-medium text-amber">{m.what}</p><p className="mt-0.5 text-mute">{m.see}</p><p className="mt-0.5">{m.fix}</p></li>)}
        </ul>
      </section>

      {!here && see}

      <div className="mt-5 border-t border-line">
        <Fold title="How it works inside"><Lines of={page.inside} /></Fold>
        {!def.isBreadboard && <Fold title="Every pin">
          <dl className="grid gap-2.5">{pins.map((p) => <div key={p.names}><dt className="font-medium">{p.names}{p.rating && <span className="ml-2 font-normal text-mute">{p.rating}</span>}</dt><dd className="text-mute">{p.about}</dd></div>)}</dl>
        </Fold>}
        <Fold title="Good to know in real life"><Lines of={page.real} /></Fold>
      </div>
    </article>
  );
}
const boardName = (type: string) => { const { name } = defOf(type); return `${/^(Arduino|ESP|[AEIO])/.test(name) ? "an" : "a"} ${name}`; };
const Lines = ({ of }: { of: string[] }) => <ul className="list-disc space-y-1.5 pl-5">{of.map((l) => <li key={l}>{l}</li>)}</ul>;
const Fold = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <details className="group border-b border-line">
    <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 font-semibold hover:bg-raised/40 [&::-webkit-details-marker]:hidden"><ChevronRight className="size-4 text-mute transition-transform group-open:rotate-90" />{title}</summary>
    <div className="px-4 pt-1 pb-4 pl-10">{children}</div>
  </details>
);
/** Pins with the same explanation are listed together. */
function grouped(pins: PinDef[]) {
  const out: { names: string; rating?: string; about: string }[] = [];
  for (const p of pins) {
    const name = p.label ?? p.name, same = out.find((o) => o.about === p.about && o.rating === p.rating);
    if (!same) out.push({ names: name, rating: p.rating, about: p.about });
    else if (!same.names.split(", ").includes(name)) same.names += `, ${name}`;
  }
  return out;
}
