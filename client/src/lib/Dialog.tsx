import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

/** A small window over the page. Escape, the cross and a click beside it close it. */
export function Dialog({ title, close, children }: { title: string; close(): void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} aria-label={title} onClose={close} onClick={(e) => { if (e.target === e.currentTarget) close(); }} className="m-auto w-[27rem] max-w-[calc(100vw-2rem)] rounded-lg border border-line bg-panel p-0 text-sm text-ink shadow-2xl backdrop:bg-black/50">
      <div className="px-5 pt-4 pb-5">
        <div className="flex items-start justify-between gap-3"><h2 className="text-lg font-semibold">{title}</h2><button className="btn btn-bare -mr-2 px-2" aria-label="Close" onClick={close}><X className="size-4" /></button></div>
        {children}
      </div>
    </dialog>
  );
}
