import type { User } from "@protolab/shared";
import { create } from "zustand";
import { ApiStore, authApi } from "../storage/api";
import { GuestStore } from "../storage/guest";
import type { ProjectStore } from "../storage/types";

const GUEST_FLAG = "protolab:guest";
interface AuthState {
  status: "loading" | "out" | "guest" | "user";
  user: User | null;
  store: ProjectStore;
  start(): Promise<void>;
  signIn(mode: "login" | "register", email: string, password: string): Promise<void>;
  continueAsGuest(): void;
  signOut(): Promise<void>;
}
export const guestStore = new GuestStore();
const account = new ApiStore();

export const useAuth = create<AuthState>((set) => ({
  status: "loading",
  user: null,
  store: guestStore,
  async start() {
    // If the server is down, guests can still work.
    const user = await authApi.me().catch(() => null);
    if (user) set({ status: "user", user, store: account });
    else set({ status: localStorage.getItem(GUEST_FLAG) ? "guest" : "out", user: null, store: guestStore });
  },
  async signIn(mode, email, password) {
    const user = await authApi[mode](email, password);
    localStorage.removeItem(GUEST_FLAG);
    set({ status: "user", user, store: account });
  },
  continueAsGuest() { localStorage.setItem(GUEST_FLAG, "1"); set({ status: "guest", user: null, store: guestStore }); },
  async signOut() {
    await authApi.logout();
    localStorage.removeItem(GUEST_FLAG);
    set({ status: "out", user: null, store: guestStore });
  },
}));
