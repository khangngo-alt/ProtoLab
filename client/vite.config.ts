import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { allowSupabase } from "./supabase.build";

const proxy = { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 8787}` };

export default defineConfig({
  plugins: [react(), tailwindcss(), allowSupabase()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { proxy },
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 4000 },
  test: { include: ["test/**/*.test.ts"] },
});
