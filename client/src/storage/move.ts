import type { LabProgress, ProjectDoc } from "@protolab/shared";
import type { ProjectStore } from "./types";

/** A project with its checkpoints, newest first, as it is kept in a backup. */
export interface Packed { id: string; name: string; doc: ProjectDoc; checkpoints: { name: string; doc: ProjectDoc }[] }
export interface Backup { projects: Packed[]; labs: Record<string, LabProgress> }

export async function pack(store: ProjectStore, id: string): Promise<Packed> {
  const { name, doc } = await store.get(id), checkpoints: Packed["checkpoints"] = [];
  for (const c of await store.listCheckpoints(id)) checkpoints.push({ name: c.name, doc: await store.getCheckpoint(id, c.id) });
  return { id, name, doc, checkpoints };
}
export async function packAll(store: ProjectStore): Promise<Backup> {
  const projects: Packed[] = [];
  for (const { id } of await store.list()) projects.push(await pack(store, id));
  return { projects, labs: await store.labs() };
}
/** Puts a project into a store as a new one, and gives back its id there. If it doesn't all fit, none of it stays. */
export async function unpack(store: ProjectStore, p: Packed): Promise<string> {
  const { id } = await store.create(p.name, p.doc);
  try { for (const c of [...p.checkpoints].reverse()) await store.addCheckpoint(id, c.name, c.doc); }
  catch (e) { await store.remove(id).catch(() => {}); throw e; }
  return id;
}
/** Adds lab progress, keeping whichever is further along. `moved` says what each project is called in this store. */
export async function mergeLabs(store: ProjectStore, labs: Record<string, LabProgress>, moved: Map<string, string>) {
  const mine = await store.labs();
  for (const [lab, p] of Object.entries(labs)) {
    const was = mine[lab], better = !was || (!was.finished && p.done > was.done);
    if (better || p.finished) await store.saveLab(lab, better ? { ...p, project: moved.get(p.project) ?? p.project } : { ...was, finished: true });
  }
}
/** Puts back a backup. If the storage fills up on the way, what went in stays, and the message says how far it got. */
export async function restore(store: ProjectStore, { projects, labs }: Backup) {
  const moved = new Map<string, string>();
  try {
    // Oldest first, so the newest ends up on top again.
    for (const p of [...projects].reverse()) moved.set(p.id, await unpack(store, p));
    await mergeLabs(store, labs, moved);
  } catch (e) { throw new Error(`${moved.size} of ${projects.length} projects were added, then it stopped. ${e instanceof Error ? e.message : ""}`.trim()); }
}
