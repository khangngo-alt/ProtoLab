import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

/** The address Supabase gave the project. Stops the build when something is off, before it reaches anyone. */
export function supabaseOrigin(url?: string, key?: string): string | null {
  const [u, k] = [url?.trim(), key?.trim()];
  if (!u && !k) return null;
  if (!u || !k) throw new Error(`Set both VITE_SUPABASE_URL and VITE_SUPABASE_KEY. ${u ? "VITE_SUPABASE_KEY" : "VITE_SUPABASE_URL"} is missing.`);
  let role: unknown;
  try { role = JSON.parse(Buffer.from(k.split(".")[1] ?? "", "base64url").toString()).role; } catch { /* Not one of the older keys. */ }
  // Everything in this build can be read by anyone who opens the site.
  if (k.startsWith("sb_secret_") || (role !== undefined && role !== "anon")) throw new Error("VITE_SUPABASE_KEY is a secret key. Use the publishable key, and replace the secret one in Supabase's settings, since it has now been in a build.");
  const at = URL.canParse(u) ? new URL(u) : null;
  if (!at || (at.protocol !== "https:" && at.hostname !== "localhost") || at.pathname !== "/") throw new Error("VITE_SUPABASE_URL should look like https://abcdefgh.supabase.co, with nothing after it.");
  return at.origin;
}
/** Lets the finished site talk to that one address, in the security rules Cloudflare sends with it. */
export function allowSupabase(): Plugin {
  let out = "", origin: string | null = null;
  return {
    name: "allow-supabase", apply: "build",
    configResolved(c) { out = join(c.root, c.build.outDir); if (c.build.outDir.startsWith("/")) out = c.build.outDir; origin = c.env.VITE_ACCOUNTS === "online" ? supabaseOrigin(c.env.VITE_SUPABASE_URL, c.env.VITE_SUPABASE_KEY) : null; },
    closeBundle() {
      if (!origin) return;
      const file = join(out, "_headers"), text = readFileSync(file, "utf8"), next = text.replace("connect-src 'self'", `connect-src 'self' ${origin}`);
      if (next === text) throw new Error("The security rules in public/_headers have no connect-src to extend.");
      writeFileSync(file, next);
    },
  };
}
