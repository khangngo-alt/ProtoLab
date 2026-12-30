import type { Language } from "../parts/types";
import { defOf } from "../parts/registry";
import type { ProjectStore } from "../storage/types";

/** Opens a part's finished example as a new project and gives back its id. */
export async function openExample(store: ProjectStore, type: string, board: string, language?: Language): Promise<string> {
  // The code writer and the circuit checks are large and only needed now.
  const { example } = await import("./examples");
  return (await store.create(`Try it: ${defOf(type).name}`, example(type, board, language))).id;
}
