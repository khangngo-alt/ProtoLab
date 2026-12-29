import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Logo, messageOf } from "../lib/Logo";
import { LiveDemo } from "./LiveDemo";
import { useAuth } from "./useAuth";

export function AuthPage() {
  const { signIn, continueAsGuest, status } = useAuth();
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
      <div className="mx-auto mt-8 grid max-w-7xl items-center gap-12 lg:mt-[8vh] lg:grid-cols-[1fr_340px]">
        <section>
          <h1 className="max-w-2xl text-4xl leading-[1.1] font-semibold tracking-tight text-balance lg:text-5xl">Make your first wiring mistakes here</h1>
          <p className="mt-3 max-w-xl text-mute">Wire up an Arduino, run real code on it, and find out what's wrong before anything burns.</p>
          <div className="mt-6"><LiveDemo /></div>
        </section>
        <section className="rounded-xl border border-line bg-panel p-6">
          <h2 className="text-lg font-semibold">{registering ? "Create your account" : "Log in"}</h2>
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
            <button className="btn btn-quiet h-10 w-full justify-center" onClick={() => { continueAsGuest(); go("/"); }}>{status === "guest" ? "Back to my projects" : "Continue as guest"}</button>
            <p className="mt-2 text-xs text-mute">Guest projects stay in this browser. You can move them to an account later.</p>
          </div>
        </section>
      </div>
    </main>
  );
}
