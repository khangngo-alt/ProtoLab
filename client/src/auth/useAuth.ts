import type { User } from "@protolab/shared";
import { create } from "zustand";
import { ApiStore, authApi } from "../storage/api";
import { GuestStore } from "../storage/guest";
import type { ProjectStore } from "../storage/types";
import { ACCOUNTS } from "./accounts";

interface AuthState {
  /** Everyone is a guest until they sign in. */
  status: "loading" | "guest" | "user";
  user: User | null;
  store: ProjectStore;
  start(): Promise<void>;
  signIn(mode: "login" | "register", email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
}
export const guestStore = new GuestStore();
const account = new ApiStore(), guest = { status: "guest", user: null, store: guestStore } as const;

export const useAuth = create<AuthState>((set) => ({
  status: "loading",
  user: null,
  store: guestStore,
  async start() {
    // If the server is down, guests can still work.
    const user = ACCOUNTS === "none" ? null : await authApi.me().catch(() => null);
    set(user ? { status: "user", user, store: account } : guest);
  },
  async signIn(mode, email, password) { set({ status: "user", user: await authApi[mode](email, password), store: account }); },
  async signOut() { await authApi.logout(); set(guest); },
}));
