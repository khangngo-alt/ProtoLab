import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { allowSupabase } from "./supabase.build";

const proxy = { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 8787}` };

/** The site's own address, for the picture shown with shared links. Set VITE_SITE_URL when you host your own copy. */
const site = (process.env.VITE_SITE_URL || "https://protolab.khang-ngo.workers.dev").replace(/\/+$/, "");

export default defineConfig({
  plugins: [react(), tailwindcss(), allowSupabase(), { name: "site-address", transformIndexHtml: (html) => html.replaceAll("__SITE__", site) }],
  server: { port: 5173, strictPort: true, proxy },
  preview: { proxy },
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 4000 },
  test: { include: ["test/**/*.test.ts"] },
});
