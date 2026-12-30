import type { Project } from "@protolab/shared";
import { lazy, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { Preview } from "../dashboard/Preview";
import { Logo, messageOf } from "../lib/Logo";
import { useTitle } from "../lib/useTitle";

// The editor is large, so it only loads when a project opens, and not on a phone until it's asked for.
const Workspace = lazy(() => import("./Workspace"));
const ROOM = "(min-width: 740px)";

/** Opens a project. A phone has no room for the bench, so it gets a page that says so. */
export default function Bench() {
  const [open, setOpen] = useState(() => matchMedia(ROOM).matches);
  useEffect(() => {
    // Turning a tablet can make room. Losing room later never closes a bench with work on it.
    const m = matchMedia(ROOM), check = () => { if (m.matches) setOpen(true); };
    m.addEventListener("change", check); return () => m.removeEventListener("change", check);
  }, []);
  return open ? <Workspace /> : <TooSmall open={() => setOpen(true)} />;
}

function TooSmall({ open }: { open(): void }) {
  const { id = "" } = useParams(), { store } = useAuth();
  const [project, setProject] = useState<Project | null>(null), [error, setError] = useState("");
  useEffect(() => { let on = true; store.get(id).then((p) => { if (on) setProject(p); }, (e) => { if (on) setError(messageOf(e)); }); return () => { on = false; }; }, [id, store]);
  useTitle(project?.name);
  return (
    <main className="mx-auto max-w-md px-6 py-6">
      <Link to="/" aria-label="ProtoLab, my projects"><Logo /></Link>
      {error ? <p role="alert" className="mt-10">{error}</p> : (
        <>
          <div className="dot-grid mt-8 h-48 rounded-lg border border-line p-2">{project && <Preview layout={project.doc} />}</div>
          <h1 className="mt-6 text-2xl font-semibold tracking-tight text-balance">The bench needs a bigger screen</h1>
          <p className="mt-2 text-mute">Wiring takes room for the parts, the circuit and the code side by side. Open ProtoLab on a computer or a tablet, or make this window wider.</p>
          <p className="mt-2 text-mute">{store.kind === "account" ? "This project is saved to your account, so it will be there when you sign in." : "This project is kept in this browser only. To use it on another device, go back to your projects and download it."}</p>
        </>
      )}
      <div className="mt-6 flex flex-wrap gap-2"><Link className="btn btn-main h-10" to="/">My projects</Link>{!error && <button className="btn btn-bare h-10" onClick={open}>Open it here anyway</button>}</div>
    </main>
  );
}
