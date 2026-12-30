import { hasUnsaved, saveNow } from "../workbench/useProject";

const LAST = "protolab:refreshed", AGAIN_MS = 60_000;
/** After the site is updated, a tab left open still asks for the old version's files, which are gone. Saves the work, then loads the new version. */
async function refresh() {
  // If a file is missing for another reason, reloading over and over wouldn't help.
  if (Date.now() - Number(sessionStorage.getItem(LAST) ?? 0) < AGAIN_MS) return;
  await saveNow();
  if (hasUnsaved()) return;
  sessionStorage.setItem(LAST, String(Date.now()));
  location.reload();
}
export const refreshWhenOutdated = () => addEventListener("vite:preloadError", () => void refresh());
/** The same for a worker. One that fails to load gives an error without a message, unlike a mistake in its code. */
export function loads(worker: Worker): Worker {
  worker.addEventListener("error", (e) => { if (!e.message) void refresh(); });
  return worker;
}
