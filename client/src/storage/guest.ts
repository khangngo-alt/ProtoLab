import { ProjectDocSchema, boardOf, type Project, type ProjectDoc, type ProjectSummary } from "@protolab/shared";
import { ConflictError, type ProjectChange, type ProjectStore } from "./types";

const PREFIX = "protolab:project:";

export class GuestStore implements ProjectStore {
  readonly kind = "guest";
  constructor(private readonly storage: Storage = localStorage) {}

  private read(id: string): Project | null {
    try {
      const p = JSON.parse(this.storage.getItem(PREFIX + id) ?? "null") as Project | null;
      return p && ProjectDocSchema.safeParse(p.doc).success ? p : null;
    } catch { return null; }
  }
  private write(p: Project) {
    try { this.storage.setItem(PREFIX + p.id, JSON.stringify(p)); } catch { throw new Error("This browser's storage is full. Create an account to keep saving."); }
  }
  async list(): Promise<ProjectSummary[]> {
    const keys = Array.from({ length: this.storage.length }, (_, i) => this.storage.key(i)).filter((k) => k?.startsWith(PREFIX));
    return keys.flatMap((k) => { const p = this.read(k!.slice(PREFIX.length)); if (!p) return []; const { doc: _doc, ...rest } = p; return [rest]; })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async get(id: string) {
    const p = this.read(id);
    if (!p) throw new Error("That project isn't in this browser.");
    return p;
  }
  async create(name: string, doc: ProjectDoc) {
    const p: Project = { id: crypto.randomUUID(), name, doc, board: boardOf(doc), revision: 0, updatedAt: new Date().toISOString() };
    this.write(p);
    return p;
  }
  async update(id: string, { revision, name, doc }: ProjectChange): Promise<ProjectSummary> {
    const p = await this.get(id);
    if (p.revision !== revision) throw new ConflictError(p.revision);
    const next: Project = { ...p, revision: revision + 1, updatedAt: new Date().toISOString(), ...(name !== undefined && { name }), ...(doc && { doc, board: boardOf(doc) }) };
    this.write(next);
    return next;
  }
  async remove(id: string) { this.storage.removeItem(PREFIX + id); }
}
