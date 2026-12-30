import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Dialog } from "../lib/Dialog";
import { messageOf } from "../lib/Logo";
import { useAuth } from "./useAuth";

/** Google's own mark, as its rules for sign-in buttons ask. */
const G = () => <svg viewBox="0 0 48 48" className="size-4.5" aria-hidden><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24s.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>;

/** Says what signing in gives, then goes to Google. `prepare` saves open work first and gives back a guest project to take along. */
export function SignIn({ prepare, close }: { prepare?: () => Promise<string | undefined>; close(): void }) {
  const { signInWithGoogle } = useAuth(), { pathname } = useLocation(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const go = async () => { setBusy(true); setError(""); try { await signInWithGoogle(pathname, await prepare?.()); } catch (e) { setError(messageOf(e)); setBusy(false); } };
  return (
    <Dialog title="Save your projects everywhere" close={close}>
      <p className="mt-2">Sign in, and your projects and lab progress open on any computer.</p>
      <p className="mt-2 text-mute">It's free and optional. Without it, everything still works, and your projects stay in this browser.</p>
      <button autoFocus className="mt-5 flex h-10 w-full items-center justify-center gap-2.5 rounded-md bg-white font-medium text-[#1f1f1f] hover:bg-[#f2f2f2] disabled:opacity-60" disabled={busy} onClick={() => void go()}><G />{busy ? "Going to Google…" : "Continue with Google"}</button>
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
      <p className="mt-3 text-xs text-mute">ProtoLab sees your Google name, email and picture, and never your password. <Link className="text-amber hover:underline" to="/privacy">Privacy</Link></p>
    </Dialog>
  );
}
