import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Logo, messageOf } from "../lib/Logo";
import { useAuth } from "./useAuth";

export function AuthPage() {
  const { signIn } = useAuth();
  const go = useNavigate();
  const [mode, setMode] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const registering = mode === "register";
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    try { await signIn(mode, email, password); go("/"); } catch (err) { setError(messageOf(err)); setBusy(false); }
  };
  return (
    <main className="min-h-full px-6 py-6 lg:px-12">
      <Logo />
      <div className="mx-auto mt-[8vh] max-w-sm">
        <section className="rounded-xl border border-line bg-panel p-6">
          <h1 className="text-lg font-semibold">{registering ? "Create your account" : "Log in"}</h1>
          <p className="mt-1 text-sm text-mute">Open your projects on any computer that uses this ProtoLab. Nothing else changes.</p>
          <form onSubmit={submit} className="mt-4 grid gap-3">
            <label className="grid gap-1 text-sm">Email<input className="field h-10" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label className="grid gap-1 text-sm">Password
              <input className="field h-10" type="password" autoComplete={registering ? "new-password" : "current-password"} required minLength={registering ? 8 : undefined} aria-describedby={registering ? "pw-hint" : undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {registering && <p id="pw-hint" className="-mt-1.5 text-xs text-mute">At least 8 characters</p>}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <button className="btn btn-main h-10 justify-center" disabled={busy}>{registering ? "Create account" : "Log in"}</button>
          </form>
          <button className="mt-3 text-sm text-mute underline underline-offset-4 hover:text-ink" onClick={() => { setMode(registering ? "login" : "register"); setError(""); }}>
            {registering ? "I already have an account" : "I need an account"}
          </button>
          <div className="mt-5 border-t border-line pt-5">
            <button className="btn btn-quiet h-10 w-full justify-center" onClick={() => go("/")}>Back to my projects</button>
            <p className="mt-2 text-xs text-mute">You don't need an account. Without one, your projects stay in this browser, and you can move them to an account later.</p>
          </div>
        </section>
      </div>
    </main>
  );
}
