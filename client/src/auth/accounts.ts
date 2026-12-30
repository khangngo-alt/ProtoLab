/**
 * Which accounts this build of the site has: the local server's, Google sign-in through Supabase, or none, when every visitor is a guest.
 * The public site gets Supabase as soon as its address and public key are set for the build.
 */
export const SUPABASE = { url: String(import.meta.env.VITE_SUPABASE_URL ?? "").trim(), key: String(import.meta.env.VITE_SUPABASE_KEY ?? "").trim() };
export const ACCOUNTS: "local" | "supabase" | "none" = import.meta.env.VITE_ACCOUNTS !== "online" ? "local" : SUPABASE.url && SUPABASE.key ? "supabase" : "none";
