import type { User } from "@protolab/shared";
import { create } from "zustand";
import { ApiStore, authApi } from "../storage/api";
import { GuestStore } from "../storage/guest";
import type { ProjectStore } from "../storage/types";
import { ACCOUNTS } from "./accounts";
import { maybeSignedIn } from "./session";

interface AuthState {
  /** Everyone is a guest until they sign in. */
  status: "loading" | "guest" | "user";
  user: User | null;
  store: ProjectStore;
  /** Something to tell the student about their account. `again` says what would help. */
  trouble: { text: string; again?: "retry" | "signIn" } | null;
  /** The sign-in ended while the site was open, so nothing reaches the account any more. */
  lost: boolean;
  start(): Promise<void>;
  /** For the local server's accounts. */
  signIn(mode: "login" | "register", email: string, password: string): Promise<void>;
  /** Leaves for Google and comes back to this path, bringing one guest project along. */
  signInWithGoogle(path: string, project?: string): Promise<void>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
}
export const guestStore = new GuestStore();
const account = new ApiStore(), guest = { status: "guest", user: null, store: guestStore, trouble: null, lost: false } as const;
const google = () => import("./google");
let started = false;

export const useAuth = create<AuthState>((set) => ({
  status: "loading", user: null, store: guestStore, trouble: null, lost: false,
  async start() {
    // Google's one-time code only works once.
    if (started) return;
    started = true;
    if (ACCOUNTS === "local") {
      // If the server is down, guests can still work.
      const user = await authApi.me().catch(() => null);
      set(user ? { status: "user", user, store: account } : guest);
    } else if (ACCOUNTS === "none" || !maybeSignedIn()) set(guest);
    else {
      try {
        const r = await (await google()).start(guestStore, () => set({ lost: true }));
        if (r.user) set({ status: "user", user: r.user, store: r.store, trouble: r.trouble ? { text: r.trouble } : null });
        else set({ ...guest, trouble: r.trouble ? { text: r.trouble, again: "signIn" } : null });
      } catch { set({ ...guest, trouble: { text: "Can't reach your account right now. Your projects there are safe, and you can work as a guest until it's back.", again: "retry" } }); }
    }
  },
  async signIn(mode, email, password) { set({ status: "user", user: await authApi[mode](email, password), store: account }); },
  async signInWithGoogle(path, project) {
    let g: Awaited<ReturnType<typeof google>>;
    try { g = await google(); } catch { throw new Error("Can't reach Google sign-in right now. Try again in a moment."); }
    await g.signIn(path, project);
  },
  async signOut() { if (ACCOUNTS === "local") await authApi.logout(); else await (await google()).signOut(); set(guest); },
  async deleteAccount() { await (await google()).deleteAccount(); set(guest); },
}));
