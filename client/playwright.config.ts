import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

const db = `file:${join(tmpdir(), `protolab-e2e-${process.env.E2E_RUN ??= String(Date.now())}.db`)}`;
// Separate ports and a throwaway database, so tests never touch real projects.
export default defineConfig({
  testDir: "e2e", fullyParallel: true, workers: 3, timeout: 30_000, reporter: "list",
  use: { baseURL: "http://localhost:5199", channel: "chrome", actionTimeout: 5000, viewport: { width: 1440, height: 900 }, screenshot: "only-on-failure" },
  webServer: [
    { command: "npx prisma migrate deploy && npx tsx src/index.ts", cwd: "../server", url: "http://127.0.0.1:8799/api/auth/me", env: { DATABASE_URL: db, PORT: "8799", JWT_SECRET: "e2e-only-secret-e2e-only-secret-e2e" } },
    { command: "npx vite --port 5199", url: "http://localhost:5199", env: { API_PORT: "8799" } },
  ],
});
