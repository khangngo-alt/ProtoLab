import type { ProjectDoc } from "@protolab/shared";
import type { Language } from "../parts/types";
import type { ProjectStore } from "../storage/types";
import type { Idea } from "./ideas";
import { titleOf } from "./ideas";

/** Opens a plan as a new project, empty with steps or already built, and gives back its id. */
export async function openPlan(store: ProjectStore, idea: Idea, board: string, how: "steps" | "finished", language?: Language): Promise<string> {
  // The code writer and the circuit checks are large and only needed now.
  const { finished, stepByStep } = await import("./make");
  const doc: ProjectDoc = how === "finished" ? finished(idea, board, language) : stepByStep(idea, board, language);
  return (await store.create(titleOf(idea), doc)).id;
}
