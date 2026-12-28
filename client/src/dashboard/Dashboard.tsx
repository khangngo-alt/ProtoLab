import type { ProjectSummary } from "@protolab/shared";
import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { guestStore, useAuth } from "../auth/useAuth";
import { AccountMenu } from "../lib/AccountMenu";
import { Logo, messageOf } from "../lib/Logo";
import { newProjectDoc } from "../lib/starter";
import { findDef } from "../parts/registry";

function ago(iso: string) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  const f = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  return min < 1 ? "just now" : min < 60 ? f.format(-min, "minute") : min < 1440 ? f.format(-Math.round(min / 60), "hour") : f.format(-Math.round(min / 1440), "day");
}

export function Dashboard() {
  const { store, status } = useAuth();
  const go = useNavigate();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [guest, setGuest] = useState<ProjectSummary[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setProjects(await store.list());
      setGuest(store.kind === "account" ? await guestStore.list() : []);
    } catch (e) { setError(messageOf(e)); }
  }, [store]);
  useEffect(() => { void load(); }, [load]);

  const act = async (job: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await job(); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  };
  const create = () => act(async () => { const p = await store.create("Untitled project", newProjectDoc()); go(`/project/${p.id}`); });
  const importGuest = () => act(async () => {
    // Each local copy is removed only once its upload has succeeded.
    for (const { id } of guest) { const p = await guestStore.get(id); await store.create(p.name, p.doc); await guestStore.remove(id); }
    await load();
  });
  const remove = (p: ProjectSummary) => { if (confirm(`Delete "${p.name}"? This can't be undone.`)) void act(async () => { await store.remove(p.id); await load(); }); };

  return (
    <div className="mx-auto max-w-5xl px-6 py-6">
      <header className="flex items-center justify-between"><Logo /><AccountMenu /></header>
      <div className="mt-12 flex items-end justify-between">
        <h1 className="text-3xl font-semibold tracking-tight">My projects</h1>
        <button className="btn btn-main h-9" onClick={create} disabled={busy}><Plus className="size-4" />New project</button>
      </div>
      {status === "guest" && <p className="mt-2 text-sm text-mute">You're a guest, so these projects exist only in this browser.</p>}
      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
      {guest.length > 0 && (
        <div className="mt-6 flex items-center justify-between gap-4 rounded-lg bg-raised px-4 py-3 text-sm">
          <p>{guest.length === 1 ? "One guest project is" : `${guest.length} guest projects are`} still stored only in this browser.</p>
          <button className="btn btn-main" onClick={importGuest} disabled={busy}>Move to my account</button>
        </div>
      )}
      {projects?.length === 0 && (
        <div className="mt-6 rounded-lg border border-dashed border-line px-6 py-14 text-center">
          <p className="font-medium">No projects yet</p>
          <p className="mt-1 text-sm text-mute">A new project starts with an Arduino Uno, a breadboard and the Blink sketch.</p>
        </div>
      )}
      <ul className="mt-6 divide-y divide-line">
        {projects?.map((p) => (
          <li key={p.id} className="group flex items-center gap-4 py-1">
            <Link to={`/project/${p.id}`} className="flex min-w-0 flex-1 items-baseline gap-4 rounded-md px-2 py-3 hover:bg-panel">
              <span className="truncate font-medium">{p.name}</span>
              <span className="shrink-0 text-sm text-mute">{p.board ? findDef(p.board)?.name : "No board yet"}</span>
              <time dateTime={p.updatedAt} className="ml-auto shrink-0 text-sm text-mute">{ago(p.updatedAt)}</time>
            </Link>
            <button className="btn btn-bare px-2" aria-label={`Delete ${p.name}`} disabled={busy} onClick={() => remove(p)}><Trash2 className="size-4" /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}
