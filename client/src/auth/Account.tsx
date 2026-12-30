import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Dialog } from "../lib/Dialog";
import { messageOf } from "../lib/Logo";
import { useAuth } from "./useAuth";

/** Who is signed in, logging out, and deleting everything. */
export function Account({ prepare, close }: { prepare?: () => Promise<unknown>; close(): void }) {
  const { user, signOut, deleteAccount } = useAuth(), go = useNavigate(), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const act = async (job: () => Promise<void>) => { setBusy(true); setError(""); try { await prepare?.(); await job(); go("/"); } catch (e) { setError(messageOf(e)); setBusy(false); } };
  return (
    <Dialog title="Your account" close={close}>
      <p className="mt-2 break-words">Signed in as <span className="font-medium">{user?.email}</span></p>
      {!sure ? (
        <>
          <button className="btn btn-quiet mt-4 h-9" disabled={busy} onClick={() => void act(signOut)}>Log out</button>
          <p className="mt-5 flex justify-between border-t border-line pt-4 text-mute"><button className="hover:text-danger hover:underline" onClick={() => setSure(true)}>Delete my account</button><Link className="hover:text-ink hover:underline" to="/privacy">Privacy</Link></p>
        </>
      ) : (
        <div role="group" aria-label="Delete my account" className="mt-4 border-t border-line pt-4">
          <p className="font-medium">Delete your account and everything in it?</p>
          <p className="mt-1 text-mute">Every project, checkpoint and lab saved online is removed for good. To keep a copy, use Download all on the dashboard first. Projects kept only in this browser stay.</p>
          <div className="mt-4 flex gap-2"><button autoFocus className="btn btn-quiet h-9" disabled={busy} onClick={() => setSure(false)}>Keep my account</button><button className="btn h-9 text-danger hover:bg-raised" disabled={busy} onClick={() => void act(deleteAccount)}>Delete everything</button></div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </Dialog>
  );
}
