import { LabProgressSchema, MAX_CHECKPOINTS, ProjectDocSchema, boardOf, type Checkpoint, type LabProgress, type Project, type ProjectDoc, type ProjectSummary } from "@protolab/shared";
import { ConflictError, type ProjectChange, type ProjectStore } from "./types";

const PREFIX = "protolab:project:", CHECKPOINTS = "protolab:checkpoints:", LABS = "protolab:labs";
type Kept = Checkpoint & { doc: ProjectDoc };
const FULL = "This browser's storage is full. Download projects you don't need right now, then delete them here to make room.";

export class GuestStore implements ProjectStore {
  readonly kind = "guest";
  constructor(private readonly storage: Storage = localStorage) {}

  private read(id: string): Project | null {
    try {
      const p = JSON.parse(this.storage.getItem(PREFIX + id) ?? "null") as Project | null;
      return p && ProjectDocSchema.safeParse(p.doc).success ? p : null;
    } catch { return null; }
  }
  private summary({ doc, ...rest }: Project): ProjectSummary { return { ...rest, preview: { parts: doc.parts, wires: doc.wires } }; }
  private write({ preview: _p, ...p }: Project) {
    try { this.storage.setItem(PREFIX + p.id, JSON.stringify(p)); } catch { throw new Error(FULL); }
  }
  async list(): Promise<ProjectSummary[]> {
    const keys = Array.from({ length: this.storage.length }, (_, i) => this.storage.key(i)).filter((k) => k?.startsWith(PREFIX));
    return keys.flatMap((k) => { const p = this.read(k!.slice(PREFIX.length)); if (!p) return []; return [this.summary(p)]; })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async get(id: string) {
    const p = this.read(id);
    if (!p) throw new Error("That project isn't in this browser.");
    return p;
  }
  async create(name: string, doc: ProjectDoc) {
    const p: Project = { id: crypto.randomUUID(), name, doc, preview: { parts: doc.parts, wires: doc.wires }, board: boardOf(doc), revision: 0, updatedAt: new Date().toISOString() };
    this.write(p);
    return p;
  }
  async update(id: string, { revision, name, doc }: ProjectChange): Promise<ProjectSummary> {
    const p = await this.get(id);
    if (p.revision !== revision) throw new ConflictError(p.revision);
    const next: Project = { ...p, revision: revision + 1, updatedAt: new Date().toISOString(), ...(name !== undefined && { name }), ...(doc && { doc, board: boardOf(doc) }) };
    this.write(next);
    return this.summary(next);
  }
  async remove(id: string) { this.storage.removeItem(PREFIX + id); this.storage.removeItem(CHECKPOINTS + id); }

  async labs(): Promise<Record<string, LabProgress>> {
    try {
      const all = JSON.parse(this.storage.getItem(LABS) ?? "{}") as Record<string, unknown>;
      return Object.fromEntries(Object.entries(all).flatMap(([lab, p]) => { const r = LabProgressSchema.safeParse(p); return r.success ? [[lab, r.data]] : []; }));
    } catch { return {}; }
  }
  async saveLab(lab: string, progress: LabProgress) {
    const all = await this.labs();
    try { this.storage.setItem(LABS, JSON.stringify({ ...all, [lab]: { ...progress, finished: progress.finished || !!all[lab]?.finished } })); } catch { throw new Error(FULL); }
  }
  /** Used once the progress has moved to an account: all of it, or only some labs. */
  async forgetLabs(some?: string[]) {
    const left = some ? Object.entries(await this.labs()).filter(([lab]) => !some.includes(lab)) : [];
    if (left.length) this.storage.setItem(LABS, JSON.stringify(Object.fromEntries(left))); else this.storage.removeItem(LABS);
  }

  private kept(id: string): Kept[] { try { return JSON.parse(this.storage.getItem(CHECKPOINTS + id) ?? "[]") as Kept[]; } catch { return []; } }
  private keep(id: string, all: Kept[]) { try { this.storage.setItem(CHECKPOINTS + id, JSON.stringify(all)); } catch { throw new Error(FULL); } }
  async listCheckpoints(id: string): Promise<Checkpoint[]> { return this.kept(id).map(({ doc: _doc, ...c }) => c); }
  async addCheckpoint(id: string, name: string, doc: ProjectDoc): Promise<Checkpoint> {
    const all = this.kept(id);
    if (all.length >= MAX_CHECKPOINTS) throw new Error(`A project can have ${MAX_CHECKPOINTS} checkpoints. Delete one to save another.`);
    const c: Checkpoint = { id: crypto.randomUUID(), name, createdAt: new Date().toISOString() };
    this.keep(id, [{ ...c, doc }, ...all]);
    return c;
  }
  async getCheckpoint(id: string, checkpoint: string) {
    const c = this.kept(id).find((x) => x.id === checkpoint);
    if (!c) throw new Error("That checkpoint doesn't exist.");
    return c.doc;
  }
  async removeCheckpoint(id: string, checkpoint: string) { this.keep(id, this.kept(id).filter((c) => c.id !== checkpoint)); }
}
