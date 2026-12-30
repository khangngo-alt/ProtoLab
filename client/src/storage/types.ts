import type { Checkpoint, LabProgress, Project, ProjectDoc, ProjectSummary } from "@protolab/shared";

export interface ProjectChange { revision: number; name?: string; doc?: ProjectDoc }
/** Where projects live. Guests, the local server and (later) Supabase all look the same to the app. */
export interface ProjectStore {
  readonly kind: "guest" | "account";
  list(): Promise<ProjectSummary[]>;
  get(id: string): Promise<Project>;
  create(name: string, doc: ProjectDoc): Promise<Project>;
  update(id: string, change: ProjectChange): Promise<ProjectSummary>;
  remove(id: string): Promise<void>;
  listCheckpoints(id: string): Promise<Checkpoint[]>;
  addCheckpoint(id: string, name: string, doc: ProjectDoc): Promise<Checkpoint>;
  getCheckpoint(id: string, checkpoint: string): Promise<ProjectDoc>;
  removeCheckpoint(id: string, checkpoint: string): Promise<void>;
  /** Progress in the Guided Labs, by lab. */
  labs(): Promise<Record<string, LabProgress>>;
  /** Saves progress in one lab. A lab that was finished once stays finished. */
  saveLab(lab: string, progress: LabProgress): Promise<void>;
}
export class ConflictError extends Error {
  constructor(readonly revision: number) { super("This project was changed in another tab."); }
}
