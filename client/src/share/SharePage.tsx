import { boardOf, type ProjectDoc } from "@protolab/shared";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { Preview } from "../dashboard/Preview";
import { Logo, messageOf } from "../lib/Logo";
import { openLink } from "../lib/share";
import { shoppingList } from "../lib/shopping";
import { useTitle } from "../lib/useTitle";
import { findDef } from "../parts/registry";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Shows the project a link holds. Nothing is saved until the visitor asks for a copy. */
export function SharePage() {
  const { hash } = useLocation(), { store } = useAuth(), go = useNavigate();
  const [project, setProject] = useState<{ name: string; doc: ProjectDoc } | null>(null), [error, setError] = useState(""), [trouble, setTrouble] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { let on = true; setProject(null); setError(""); setTrouble(""); openLink(hash).then((p) => { if (on) setProject(p); }, (e) => { if (on) setError(messageOf(e)); }); return () => { on = false; }; }, [hash]);
  useTitle(project?.name ?? "Shared project");
  const list = useMemo(() => (project ? shoppingList(project.doc).lines : []), [project]);
  const copy = async () => {
    if (!project || busy) return;
    setBusy(true); setTrouble("");
    try { const { id } = await store.create(project.name, project.doc); go(`/project/${id}${project.doc.shapes?.length ? "?view=3d" : ""}`); } catch (e) { setTrouble(messageOf(e)); setBusy(false); }
  };
  const home = <Link className="btn btn-quiet h-10" to="/">Go to ProtoLab</Link>;
  return (
    <main className="mx-auto max-w-2xl px-6 py-6">
      <Link to="/" aria-label="ProtoLab, back to the dashboard"><Logo /></Link>
      {error ? (
        <><h1 className="mt-[12vh] text-3xl font-semibold tracking-tight">This link didn't work</h1><p role="alert" className="mt-3 max-w-prose text-mute">{error}</p><div className="mt-6 flex">{home}</div></>
      ) : !project ? <p role="status" className="mt-10 text-mute">Opening the project…</p> : (
        <>
          <p className="mt-8 text-sm text-mute">Shared project</p>
          <h1 className="text-3xl font-semibold tracking-tight wrap-break-word">{project.name}</h1>
          <p className="mt-1 text-mute">{[findDef(boardOf(project.doc) ?? "")?.name ?? "No board", count(project.doc.parts.filter((p) => !findDef(p.type)?.board).length, "part"), count(project.doc.wires.length, "wire")].join(", ")}</p>
          <div role="img" aria-label="Picture of the circuit" className="dot-grid mt-5 h-72 rounded-lg border border-line p-2 sm:h-96"><Preview layout={project.doc} /></div>
          <div className="mt-5 flex flex-wrap gap-2"><button className="btn btn-main h-10" disabled={busy} onClick={() => void copy()}>Make my own copy</button>{home}</div>
          {trouble && <p role="alert" className="mt-3 text-sm text-danger">{trouble}</p>}
          <p className="mt-3 text-sm text-mute">{store.kind === "account" ? "Your copy is saved to your account." : "Your copy is kept in this browser. No account needed."} The original doesn't change.</p>
          <details className="mt-6 border-t border-line pt-4"><summary className="cursor-pointer font-semibold">Parts</summary><ul className="mt-2 grid gap-1 text-sm">{list.map((l) => <li key={l.key}>{l.count} × {l.name}</li>)}</ul></details>
          <details className="mt-4 border-t border-line pt-4 pb-10"><summary className="cursor-pointer font-semibold">Code</summary>{project.doc.files.filter((f) => f.content.trim()).map((f, i) => <pre key={i} tabIndex={0} aria-label={f.name} className="mt-2 max-h-96 overflow-auto rounded-md border border-line bg-panel p-3 font-mono text-xs">{f.content}</pre>)}</details>
        </>
      )}
    </main>
  );
}
