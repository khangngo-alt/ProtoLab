import { BOARD_TYPES } from "@protolab/shared";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PartPage } from "../explain/PartPage";
import { defOf, findParts } from "../parts/registry";
import { PartPicture } from "../workbench/PartPicture";

const BOARD = "protolab:parts-board";
const saved = () => { const b = localStorage.getItem(BOARD); return b && (BOARD_TYPES as readonly string[]).includes(b) ? b : "arduino-uno"; };
/** Every part, with its page, before anything is on a bench. */
export function PartsLibrary({ busy, tryIt }: { busy: boolean; tryIt(type: string, board: string): void }) {
  const [query, setQuery] = useState(""), [board, setBoard] = useState(saved), [open, setOpen] = useState<string | null>(null);
  const box = useRef<HTMLDialogElement>(null), found = findParts(query);
  useEffect(() => { if (open) { box.current?.showModal(); box.current?.scrollTo(0, 0); } else box.current?.close(); }, [open]);
  const choose = (b: string) => { setBoard(b); localStorage.setItem(BOARD, b); };
  return (
    <section aria-label="Parts library" className="mt-14 border-t border-line pt-8">
      <h2 className="text-lg font-semibold">Parts library</h2>
      <p className="mt-1 max-w-prose text-sm text-mute">What each part does, how to wire it, and a working example to play with.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="relative w-72">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-mute" />
          <input className="field h-9 w-full pl-8" type="search" placeholder="Search parts" aria-label="Search the parts library" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm text-mute">Show wiring for
          <select className="field h-9 text-ink" value={board} onChange={(e) => choose(e.target.value)}>{BOARD_TYPES.map((b) => <option key={b} value={b}>{defOf(b).name}</option>)}</select>
        </label>
      </div>
      <div className="mt-5 flex flex-wrap gap-x-8 gap-y-5">
      {[...new Set(found.map((p) => p.category))].map((c) => (
        <section key={c} aria-label={c}>
          <h3 className="text-sm font-medium text-mute">{c}</h3>
          <ul className="mt-2 -mx-1.5 flex flex-wrap">
            {found.filter((p) => p.category === c).map((p) => (
              <li key={p.type}><button className="flex h-full w-32 flex-col items-center gap-1.5 rounded-lg p-1.5 text-center text-sm hover:bg-panel" onClick={() => setOpen(p.type)}>
                <span className="dot-grid grid h-20 w-full place-items-center rounded-lg border border-line p-2"><PartPicture type={p.type} className="size-full" /></span>{p.name}
              </button></li>
            ))}
          </ul>
        </section>
      ))}
      </div>
      {!found.length && <p className="mt-6 text-sm text-mute">No part matches "{query}".</p>}
      <dialog ref={box} aria-label={open ? defOf(open).name : "Part"} onClose={() => setOpen(null)} onClick={(e) => { if (e.target === e.currentTarget) setOpen(null); }} className="m-auto max-h-[85vh] w-[34rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-line bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/50">
        {open && <div><div className="sticky top-0 z-10 flex h-0 justify-end"><button className="btn btn-bare m-2 h-8 bg-panel px-2" aria-label="Close" onClick={() => setOpen(null)}><X className="size-4" /></button></div><PartPage key={open} type={open} board={board} busy={busy} onTry={() => tryIt(open, board)} /></div>}
      </dialog>
    </section>
  );
}
