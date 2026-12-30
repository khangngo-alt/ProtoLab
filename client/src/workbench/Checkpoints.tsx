import type { Checkpoint, ProjectDoc } from "@protolab/shared";
import { History, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { messageOf } from "../lib/Logo";
import type { ProjectStore } from "../storage/types";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function Checkpoints({ store, id, doc, restore }: { store: ProjectStore; id: string; doc: ProjectDoc; restore(d: ProjectDoc): void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Checkpoint[]>([]);
  const [name, setName] = useState("");
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => setList(await store.listCheckpoints(id)), [store, id]);
  const act = async (job: () => Promise<string | void>) => {
    setBusy(true); setNote(null);
    try { const text = await job(); await load(); if (text) setNote({ bad: false, text }); } catch (e) { setNote({ bad: true, text: messageOf(e) }); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (!open) return;
    void act(async () => {});
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener("pointerdown", away); addEventListener("keydown", away);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", away); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = (e: FormEvent) => { e.preventDefault(); void act(async () => { await store.addCheckpoint(id, name.trim(), doc); setName(""); return "Checkpoint saved."; }); };
  const bringBack = (c: Checkpoint) => act(async () => {
    const old = await store.getCheckpoint(id, c.id);
    // Kept first, so a restore can never lose work. If this fails, nothing is restored.
    await store.addCheckpoint(id, `Before restoring ${c.name}`.slice(0, 80), doc);
    restore(old);
    return `Restored "${c.name}". Your previous version is saved here too.`;
  });
  return (
    <div ref={box} className="relative">
      <button className="btn btn-bare" aria-expanded={open} onClick={() => setOpen(!open)}><History className="size-4" /><span className="max-lg:sr-only">Checkpoints</span></button>
      {open && (
        <div role="dialog" aria-label="Checkpoints" className="absolute top-10 right-0 z-30 w-80 rounded-lg border border-line bg-panel p-3 shadow-2xl">
          <form onSubmit={save} className="flex gap-2">
            <input className="field h-8 min-w-0 flex-1" maxLength={80} required placeholder="Name, such as LED working" aria-label="Checkpoint name" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn btn-main" disabled={busy || !name.trim()}>Save</button>
          </form>
          {note && <p role={note.bad ? "alert" : "status"} className={`mt-2 text-sm ${note.bad ? "text-danger" : "text-live"}`}>{note.text}</p>}
          {!list.length && <p className="mt-3 text-sm text-mute">Save a checkpoint before you try something risky. You can come back to it any time.</p>}
          <ul className="mt-2 max-h-72 overflow-y-auto">
            {list.map((c) => (
              <li key={c.id} className="flex items-center gap-1 py-1 text-sm">
                <div className="min-w-0 flex-1"><p className="truncate">{c.name}</p><time dateTime={c.createdAt} className="text-xs text-mute">{when(c.createdAt)}</time></div>
                <button className="btn btn-quiet h-7 px-2" disabled={busy} aria-label={`Restore ${c.name}`} onClick={() => void bringBack(c)}>Restore</button>
                <button className="btn btn-bare h-7 px-1.5" disabled={busy} aria-label={`Delete checkpoint ${c.name}`} onClick={() => void act(() => store.removeCheckpoint(id, c.id))}><Trash2 className="size-3.5" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
