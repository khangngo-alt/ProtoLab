import { BOARD_TYPES } from "@protolab/shared";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { defOf } from "../parts/registry";
import { PartArt, U } from "../workbench/Scene";

const LANGUAGE = { cpp: "Arduino C++", python: "Python" };
export function BoardList({ busy, choose }: { busy: boolean; choose(board: string): void }) {
  return (
    <div className="mt-2 grid gap-1">
      {BOARD_TYPES.map((type) => {
        const { name, box: b, board, defaults } = defOf(type), pad = 4;
        return (
          <button key={type} data-board={type} aria-label={name} disabled={busy} onClick={() => choose(type)} className="flex items-center gap-3 rounded-md p-2 text-left hover:bg-raised">
            <svg viewBox={`${b.x * U - pad} ${b.y * U - pad} ${b.w * U + pad * 2} ${b.h * U + pad * 2}`} className="h-14 w-20 shrink-0" aria-hidden><PartArt lite part={{ id: "", type, x: 0, y: 0, rotation: 0, props: defaults }} /></svg>
            <span className="text-sm"><span className="block font-medium">{name}</span><span className="block text-mute">{`${board!.languages.map((l) => LANGUAGE[l]).join(" or ").replace("Arduino C++ or", "C++ or")}, ${board!.vcc}V pins`}</span></span>
          </button>
        );
      })}
    </div>
  );
}
/** Asks which board to start with, since that decides the language too. */
export function NewProject({ busy, create }: { busy: boolean; create(board: string): void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>("[data-board]")?.focus();
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener("pointerdown", away); addEventListener("keydown", away);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", away); };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button className="btn btn-main h-9" aria-expanded={open} onClick={() => setOpen(!open)} disabled={busy}><Plus className="size-4" />New project</button>
      {open && (
        <div role="dialog" aria-label="Choose a board" className="absolute top-11 right-0 z-30 w-80 rounded-lg border border-line bg-panel p-3 shadow-2xl">
          <h2 className="px-2 text-sm font-semibold">Which board do you have?</h2>
          <p className="mt-0.5 px-2 text-sm text-mute">You can swap it later.</p>
          <BoardList busy={busy} choose={create} />
        </div>
      )}
    </div>
  );
}
