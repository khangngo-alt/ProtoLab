import type { ProjectStore } from "../storage/types";
import type { Language } from "../parts/types";
import { LABS, labNumber } from "./labs";

/** Starts a lab on a fresh bench and gives back the new project's id. */
export async function startLab(store: ProjectStore, id: string, board: string, language?: Language): Promise<string> {
  // The circuit code is large and only needed now.
  const { labDoc } = await import("./start"), n = labNumber(id);
  return (await store.create(`Lab ${n}: ${LABS[n - 1].name}`, labDoc(id, board, language))).id;
}
