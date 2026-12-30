import type { LabProgress, ProjectDoc, ProjectSummary } from "@protolab/shared";
import { Copy, Download, FileUp, Pencil, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ACCOUNTS } from "../auth/accounts";
import { guestStore, useAuth } from "../auth/useAuth";
import { AccountMenu } from "../lib/AccountMenu";
import { download, exportBackup, exportProject, fileName, parseBackup, parseProject, pickFile } from "../lib/files";
import { keepStorage } from "../lib/keep";
import { Logo, messageOf } from "../lib/Logo";
import { newProjectDoc } from "../lib/starter";
import { LEVELS, TEMPLATES } from "../lib/templates";
import { findDef } from "../parts/registry";
import { openExample } from "../explain/open";
import { startLab } from "../labs/open";
import { openPlan } from "../planner/open";
import { PlanBox } from "../planner/PlanBox";
import { Labs } from "./Labs";
import { NewProject } from "./NewProject";
import { PartsLibrary } from "./PartsLibrary";
import { mergeLabs, pack, packAll, restore, unpack } from "../storage/move";
import { Preview } from "./Preview";
import { Welcome } from "./Welcome";
import { useTitle } from "../lib/useTitle";

function ago(iso: string) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  const f = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  return min < 1 ? "just now" : min < 60 ? f.format(-min, "minute") : min < 1440 ? f.format(-Math.round(min / 60), "hour") : f.format(-Math.round(min / 1440), "day");
}

export function Dashboard() {
  const { store, status, trouble, lost } = useAuth();
  const go = useNavigate();
  useTitle();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [guest, setGuest] = useState<ProjectSummary[]>([]);
  const [labs, setLabs] = useState<Record<string, LabProgress>>({});
  const [error, setError] = useState(""), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  /** Drawing every circuit further down takes a while on a slow phone, so the top of the page shows first. */
  const [below, setBelow] = useState(false), ready = projects !== null || !!error;
  useEffect(() => { if (!ready) return; const t = setTimeout(() => setBelow(true), 50); return () => clearTimeout(t); }, [ready]);

  const load = useCallback(async () => {
    try {
      const left = store.kind === "account" ? await guestStore.list() : [];
      if (store.kind === "account" && !left.length && Object.keys(await guestStore.labs()).length) { await mergeLabs(store, await guestStore.labs(), new Map()); await guestStore.forgetLabs(); }
      setProjects(await store.list()); setLabs(await store.labs());
      setGuest(left);
    } catch (e) { setError(messageOf(e)); }
  }, [store]);
  useEffect(() => { void load(); }, [load]);

  const act = async (job: () => Promise<unknown>) => {
    setBusy(true); setError(""); setNote("");
    try { await job(); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  };
  const create = (name: string, doc: ProjectDoc) => act(async () => { const p = await store.create(name, doc); go(`/project/${p.id}${doc.shapes?.length ? "?view=3d" : ""}`); });
  const importFile = async () => {
    // The page stays usable while the file is being chosen, so that nothing is stuck if the browser never answers.
    const f = await pickFile(".json,application/json"); if (f) await act(() => bringIn(f));
  };
  const bringIn = async (f: File) => {
    const text = await f.text(), backup = parseBackup(text);
    if (backup) {
      try { await restore(store, backup); } finally { await load(); }
      const n = backup.projects.length;
      setNote(`${n === 1 ? "1 project was" : `${n} projects were`} added from your backup.${backup.damaged ? ` ${backup.damaged} saved ${backup.damaged === 1 ? "circuit" : "circuits"} in it couldn't be read.` : ""}`);
      return;
    }
    const { name, doc } = parseProject(text);
    const p = await store.create(name, doc);
    go(`/project/${p.id}`);
  };
  const importGuest = () => act(async () => {
    // Each local copy is removed only once its upload has succeeded.
    const moved = new Map<string, string>();
    for (const { id } of guest) {
      moved.set(id, await unpack(store, await pack(guestStore, id)));
      await guestStore.remove(id);
    }
    await mergeLabs(store, await guestStore.labs(), moved);
    await guestStore.forgetLabs();
    await load();
  });
  const save = (p: ProjectSummary) => act(async () => { const { name, doc } = await store.get(p.id); download(fileName(name, "json"), exportProject(name, doc)); });
  const saveAll = () => act(async () => { download(fileName(`ProtoLab backup ${new Date().toLocaleDateString("en-CA")}`, "json"), exportBackup(await packAll(store))); });
  const rename = (p: ProjectSummary, name: string) => act(async () => { await store.update(p.id, { revision: p.revision, name }); await load(); });
  const duplicate = (p: ProjectSummary) => act(async () => { const full = await store.get(p.id); await store.create(`${p.name.slice(0, 75)} copy`, full.doc); await load(); });
  const remove = (p: ProjectSummary) => { if (confirm(`Delete "${p.name}" and its checkpoints? This can't be undone.`)) void act(async () => { await store.remove(p.id); await load(); }); };
  const tryIt = (type: string, board: string) => void act(async () => { go(`/project/${await openExample(store, type, board)}`, { state: { explain: type } }); });

  const isNew = projects?.length === 0 && !guest.length, asGuest = status === "guest", some = !!projects?.length, H = isNew ? "h2" : "h1";
  useEffect(() => { if (asGuest && some) void keepStorage(); }, [asGuest, some]);

  return (
    <div className="mx-auto max-w-6xl px-6 py-6">
      <header className="flex items-center justify-between"><Logo /><AccountMenu /></header>
      <main>
      {trouble && !lost && (
        <div role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-raised px-4 py-3 text-sm">
          <p>{trouble.text}</p>{trouble.again === "retry" && <button className="btn btn-main" onClick={() => location.reload()}>Try again</button>}
        </div>
      )}
      {isNew && <Welcome busy={busy} start={() => void act(async () => { go(`/project/${await startLab(store, "light", "arduino-uno")}`); })} />}
      <PlanBox busy={busy} error={error} open={(idea, board, how) => void act(async () => { go(`/project/${await openPlan(store, idea, board, how)}`); })} tryIt={tryIt} />
      <div className="mt-10 flex flex-wrap items-end justify-between gap-4">
        <H className="text-3xl font-semibold tracking-tight">My projects</H>
        <div className="flex flex-wrap gap-2">
          {some && <button className="btn btn-quiet h-9" title="One file with every project, its checkpoints and your lab progress" onClick={saveAll} disabled={busy}><Download className="size-4" />Download all</button>}
          <button className="btn btn-quiet h-9" onClick={importFile} disabled={busy}><FileUp className="size-4" />Import project</button>
          <NewProject busy={busy} create={(board) => create("Untitled project", newProjectDoc(board))} />
        </div>
      </div>
      {asGuest && some && <p className="mt-2 max-w-prose text-sm text-mute">Your projects are kept in this browser only. Clearing your browser data deletes them, and Safari can delete them if you don't visit for about a week. Download the ones you want to keep.</p>}
      {note && <p role="status" className="mt-4 text-sm text-live">{note}</p>}
      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}{!projects && <button className="btn btn-quiet ml-3 text-ink" onClick={() => { setError(""); void load(); }}>Try again</button>}</p>}
      {guest.length > 0 && (
        <div className="mt-6 flex items-center justify-between gap-4 rounded-lg bg-raised px-4 py-3 text-sm">
          <p>{guest.length === 1 ? "One guest project is" : `${guest.length} guest projects are`} still stored only in this browser.</p>
          <button className="btn btn-main" onClick={importGuest} disabled={busy}>Move to my account</button>
        </div>
      )}
      {projects?.length === 0 && <p className="mt-6 text-mute">Nothing here yet. Start with an empty bench, or pick a finished circuit below and change it.</p>}
      <ul className="mt-6 grid gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
        {projects?.map((p) => <Tile key={p.id} p={p} busy={busy} rename={rename} duplicate={duplicate} save={save} remove={remove} />)}
      </ul>
      {below && <>
      <Labs progress={labs} projects={projects ?? []} busy={busy} start={(lab, board) => void act(async () => { go(`/project/${await startLab(store, lab, board)}`); })} resume={(p) => go(`/project/${p}`)} />
      <PartsLibrary busy={busy} tryIt={tryIt} />
        <Templates busy={busy} create={create} />
      </>}
      </main>
      {ACCOUNTS !== "local" && <footer className="border-t border-line py-6 text-sm text-mute"><Link className="hover:text-ink hover:underline" to="/privacy">Privacy</Link></footer>}
    </div>
  );
}

/** Finished circuits to start from. */
function Templates({ busy, create }: { busy: boolean; create(name: string, doc: ProjectDoc): void }) {
  const templates = useMemo(() => TEMPLATES.map((t) => ({ ...t, layout: t.doc() })), []);
  return (
    <section className="mt-14 border-t border-line pt-8 pb-12">
      <h2 className="text-lg font-semibold">Start from a template</h2>
      <p className="mt-1 max-w-prose text-sm text-mute">Each one is finished and works. The level says how hard it is to wire by yourself, so to test what you know, start with an empty bench and build one from memory.</p>
      {LEVELS.map(({ level, about }, i) => (
        <section key={level} aria-label={`${level} templates`} className="mt-8">
          <h3 className="flex items-center gap-2 font-semibold"><Bars n={i + 1} />{level}</h3>
          <p className="mt-0.5 text-sm text-mute">{about}</p>
          <ul className="mt-3 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {templates.filter((t) => t.level === level).map((t) => (
              <li key={t.name}>
                <button className="block w-full rounded-lg text-left hover:bg-panel" disabled={busy} onClick={() => create(t.name, t.doc())}>
                  <span className="dot-grid block h-36 overflow-hidden rounded-lg border border-line p-2"><Preview layout={t.layout} /></span>
                  <span className="mt-2 block px-1 font-medium">{t.name}</span><span className="mt-0.5 block px-1 text-sm text-mute">{t.about}</span>
                  <span className="mt-1.5 flex items-center gap-1.5 px-1 pb-1.5 text-xs text-mute" data-level={level}><Bars n={i + 1} />{level}, {t.layout.wires.length} wires</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

/** One to three bars, so the level doesn't depend on colour. */
const Bars = ({ n }: { n: number }) => <svg aria-hidden width="14" height="12" viewBox="0 0 14 12">{[4, 8, 12].map((h, i) => <rect key={h} x={i * 5} y={12 - h} width="3.5" height={h} rx="1" className={i < n ? "fill-amber" : "fill-line"} />)}</svg>;

interface TileProps { p: ProjectSummary; busy: boolean; rename(p: ProjectSummary, name: string): void; duplicate(p: ProjectSummary): void; save(p: ProjectSummary): void; remove(p: ProjectSummary): void }
function Tile({ p, busy, rename, duplicate, save: get, remove }: TileProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => { const n = draft?.trim(); setDraft(null); if (n && n !== p.name) rename(p, n); };
  return (
    <li>
      <Link to={`/project/${p.id}`} tabIndex={-1} aria-hidden className="block h-52 overflow-hidden rounded-lg border border-line bg-[#1b2128] p-2 hover:border-mute"><Preview layout={p.preview} /></Link>
      <div className="mt-2 flex items-center gap-1 pl-1">
        {draft === null ? <Link to={`/project/${p.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{p.name}</Link>
          : <input autoFocus aria-label="Project name" maxLength={80} className="field h-7 min-w-0 flex-1" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setDraft(null); }} />}
        {([[Pencil, "Rename", () => setDraft(p.name)], [Copy, "Duplicate", () => duplicate(p)], [Download, "Download", () => get(p)], [Trash2, "Delete", () => remove(p)]] as const).map(([Icon, label, run]) => (
          <button key={label} className="btn btn-bare h-7 px-1.5" title={label} aria-label={`${label} ${p.name}`} disabled={busy} onClick={run}><Icon className="size-3.5" /></button>
        ))}
      </div>
      <p className="flex justify-between gap-3 px-1 text-sm text-mute"><span className="truncate">{p.board ? findDef(p.board)?.name : "No board"}</span><time dateTime={p.updatedAt} className="shrink-0">{ago(p.updatedAt)}</time></p>
    </li>
  );
}
