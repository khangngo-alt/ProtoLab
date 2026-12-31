import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { User } from "@protolab/shared";
import type { GuestStore } from "../storage/guest";
import { mergeLabs, pack, unpack } from "../storage/move";
import { SIGNED_OUT, SignedOutError, SupabaseStore } from "../storage/supabase";
import { SUPABASE } from "./accounts";
import { SESSION, goBackTo, takeBack } from "./session";

// Loaded only for people who sign in, so a guest's browser never asks Supabase for anything.
const PATIENCE_MS = 8000;
/**
 * Gives up on reading, and on signing in, when no answer starts in time. A slow download is left alone, and so is saving:
 * a save that did arrive would look like a change from another tab when it's tried again.
 */
const patient: typeof fetch = async (input, init) => {
  const reads = (init?.method ?? "GET") === "GET" || String(input instanceof Request ? input.url : input).includes("/auth/v1/token");
  if (!reads || init?.signal) return fetch(input, init);
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), PATIENCE_MS);
  try { return await fetch(input, { ...init, signal: stop.signal }); } finally { clearTimeout(t); }
};
let db: SupabaseClient, leaving = false, lost = () => {};
const client = () => (db ??= createClient(SUPABASE.url, SUPABASE.key, { auth: { flowType: "pkce", storageKey: SESSION, detectSessionInUrl: false }, db: { retry: false }, global: { fetch: patient } }));

export type Started = { user: User; store: SupabaseStore; trouble?: string } | { user: null; trouble?: string; signedOut?: boolean };
/** Picks up where the last visit or the trip to Google left off. `onLost` is called if the sign-in ends while the site is open. */
export async function start(guest: GuestStore, onLost: () => void): Promise<Started> {
  const q = new URLSearchParams(location.search), code = q.get("code"), refused = q.get("error"), auth = client().auth;
  lost = onLost;
  const back = code || refused ? takeBack() : null;
  // The one-time code has done its work after this, and shouldn't stay in the address or the history.
  if (code || refused) history.replaceState(null, "", back?.path ?? "/");
  if (refused) return { user: null, ...(refused !== "access_denied" && { trouble: "Google couldn't sign you in. Try again in a moment." }) };
  let session;
  if (code) {
    const { data, error } = await auth.exchangeCodeForSession(code);
    if (error) return { user: null, trouble: "Signing in didn't finish. Try again in a moment." };
    session = data.session;
  } else {
    // Without a connection, renewing an old sign-in keeps trying for a long time.
    const got = await Promise.race([auth.getSession(), new Promise<null>((r) => setTimeout(() => r(null), PATIENCE_MS))]);
    if (!got || got.error?.name === "AuthRetryableFetchError") throw new Error("unreachable");
    session = got.data.session;
    if (!session) { localStorage.removeItem(SESSION); return { user: null, trouble: SIGNED_OUT, signedOut: true }; }
  }
  auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT" && !leaving) lost(); });
  const user = { id: session.user.id, email: session.user.email ?? "your Google account" }, store = new SupabaseStore(client(), () => lost());
  if (!back?.project) return { user, store };
  // They signed in from a project to have it saved everywhere, so that one goes along. The rest is offered on the dashboard.
  try {
    const id = await unpack(store, await pack(guest, back.project)), labs = Object.entries(await guest.labs()).filter(([, p]) => p.project === back.project);
    history.replaceState(null, "", `/project/${id}`);
    await guest.remove(back.project);
    await mergeLabs(store, Object.fromEntries(labs), new Map([[back.project, id]]));
    await guest.forgetLabs(labs.map(([lab]) => lab));
    return { user, store };
  } catch (e) {
    if (location.pathname !== `/project/${back.project}`) return { user, store };
    history.replaceState(null, "", "/");
    return { user, store, trouble: `You're signed in, but your project couldn't be moved to your account yet. It's still in this browser. ${e instanceof Error ? e.message : ""}`.trim() };
  }
}
/** Goes to Google. `project` is a guest project to bring into the account. */
export async function signIn(path: string, project?: string) {
  goBackTo({ path, ...(project && { project }) });
  const { error } = await client().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${location.origin}/`, queryParams: { prompt: "select_account" } } });
  if (error) throw new Error("Can't reach Google sign-in right now. Try again in a moment.");
}
/** Signs out on this computer, even with no connection. */
export async function signOut() {
  leaving = true;
  try { await Promise.race([client().auth.signOut({ scope: "local" }), new Promise((r) => setTimeout(r, 3000))]); } catch { /* The part that matters is below. */ }
  localStorage.removeItem(SESSION);
}
export async function deleteAccount() {
  const { error, status } = await client().rpc("delete_my_account");
  if (status === 401 || error?.code === "42501") { lost(); throw new SignedOutError(); }
  if (error) throw new Error("Your account couldn't be deleted right now. Nothing was removed. Try again in a moment.");
  await signOut();
}
