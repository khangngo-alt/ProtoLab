import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

const db = `file:${join(tmpdir(), `protolab-e2e-${process.env.E2E_RUN ??= String(Date.now())}.db`)}`;
const out = join(tmpdir(), "protolab-e2e-dist"), online = join(tmpdir(), "protolab-e2e-online"), signIn = join(tmpdir(), "protolab-e2e-signin");
const site = (dir: string, port: number) => `npx vite build --outDir "${dir}" --emptyOutDir && npx wrangler dev --config ../wrangler.jsonc --assets "${dir}" --port ${port} --persist-to "${dir}-state" --show-interactive-dev-session=false`;
// Tests the production build, on separate ports and a throwaway database, so it never touches real projects or a running dev server.
export default defineConfig({
  testDir: "e2e", fullyParallel: true, workers: 4, timeout: 30_000, reporter: "list",
  use: { baseURL: "http://localhost:5199", channel: "chrome", actionTimeout: 5000, viewport: { width: 1440, height: 900 }, screenshot: "only-on-failure" },
  webServer: [
    { command: "npx prisma migrate deploy && npx tsx src/index.ts", cwd: "../server", url: "http://127.0.0.1:8799/api/auth/me", env: { DATABASE_URL: db, PORT: "8799", JWT_SECRET: "e2e-only-secret-e2e-only-secret-e2e" } },
    { command: `npx vite build --outDir "${out}" --emptyOutDir && npx vite preview --outDir "${out}" --port 5199 --strictPort`, url: "http://localhost:5199", env: { API_PORT: "8799" } },
    // The public site, as Cloudflare serves it, on this computer.
    { command: site(online, 5198), url: "http://localhost:5198", timeout: 90_000, env: { VITE_ACCOUNTS: "online", VITE_SUPABASE_URL: "", VITE_SUPABASE_KEY: "", WRANGLER_SEND_METRICS: "false" } },
    // The same with accounts, and a stand-in for Supabase and Google.
    { command: "npx tsx test/supabase/serve.ts", url: "http://localhost:8798", env: { PORT: "8798" } },
    { command: site(signIn, 5197), url: "http://localhost:5197", timeout: 90_000, env: { VITE_ACCOUNTS: "online", VITE_SUPABASE_URL: "http://localhost:8798", VITE_SUPABASE_KEY: "sb_publishable_test", WRANGLER_SEND_METRICS: "false" } },
  ],
});
