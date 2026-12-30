import { ProjectDocSchema, boardOf, type Checkpoint, type LabProgress, type Project, type ProjectDoc, type ProjectSummary } from "@protolab/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ConflictError, type ProjectChange, type ProjectStore } from "./types";

export const UNREACHABLE = "Can't reach your account right now. Your projects there are safe. Try again in a moment, or log out to work as a guest.";
export const SIGNED_OUT = "You've been signed out. Sign in again to get to your account.";
export class SignedOutError extends Error { constructor() { super(SIGNED_OUT); } }

const LIST = "id,name,board,revision,updated_at,parts:doc->parts,wires:doc->wires";
type Listed = { id: string; name: string; board: string | null; revision: number; updated_at: string; parts: ProjectDoc["parts"]; wires: ProjectDoc["wires"] };
type Whole = Omit<Listed, "parts" | "wires"> & { doc: unknown };
const WHOLE = "id,name,board,revision,updated_at,doc";
const summary = ({ parts, wires, updated_at, ...p }: Listed): ProjectSummary => ({ ...p, updatedAt: new Date(updated_at).toISOString(), preview: { parts, wires } });
function whole({ updated_at, doc, ...p }: Whole): Project {
  const r = ProjectDocSchema.safeParse(doc);
  if (!r.success) throw new Error("This project is damaged and can't be opened.");
  return { ...p, updatedAt: new Date(updated_at).toISOString(), doc: r.data, preview: { parts: r.data.parts, wires: r.data.wires } };
}
interface Answer<T> { data: T; error: { code?: string; message: string } | null; status: number }

/** Projects in the student's online account. The database checks every request too, so this can't reach anyone else's. */
export class SupabaseStore implements ProjectStore {
  readonly kind = "account";
  constructor(private readonly db: SupabaseClient, private readonly onSignedOut: () => void = () => {}) {}

  private async ask<T>(request: PromiseLike<Answer<T>>): Promise<T> {
    const { data, error, status } = await request;
    if (!error) return data;
    if (status === 401 || error.code === "42501" || error.code?.startsWith("PGRST30")) { this.onSignedOut(); throw new SignedOutError(); }
    // A rule of the database, written to be shown.
    if (error.code === "P0001") throw new Error(error.message);
    // Not an id Supabase could have given out, such as one from another computer's browser.
    if (error.code === "22P02") throw new Error("That project isn't in your account.");
    if (!status || status >= 500) throw new Error(UNREACHABLE);
    throw new Error("Your account couldn't do that. Try again in a moment.");
  }
  private async found<T>(request: PromiseLike<Answer<T[] | null>>, missing = "That project isn't in your account."): Promise<T> {
    const row = (await this.ask(request))?.[0];
    if (!row) throw new Error(missing);
    return row;
  }
  async list() { return ((await this.ask(this.db.from("projects").select(LIST).order("updated_at", { ascending: false }).returns<Listed[]>())) ?? []).map(summary); }
  async get(id: string) { return whole(await this.found(this.db.from("projects").select(WHOLE).eq("id", id).returns<Whole[]>())); }
  async create(name: string, doc: ProjectDoc) { return whole(await this.found(this.db.from("projects").insert({ name, doc, board: boardOf(doc) }).select(WHOLE).returns<Whole[]>())); }
  async update(id: string, { revision, name, doc }: ProjectChange) {
    const change = { ...(name !== undefined && { name }), ...(doc && { doc, board: boardOf(doc) }) };
    // The revision is part of the question, so two tabs saving at once can't both win.
    const row = (await this.ask(this.db.from("projects").update(change).eq("id", id).eq("revision", revision).select(LIST).returns<Listed[]>()))?.[0];
    if (row) return summary(row);
    throw new ConflictError((await this.found(this.db.from("projects").select("revision").eq("id", id).returns<{ revision: number }[]>())).revision);
  }
  async remove(id: string) { await this.ask(this.db.from("projects").delete().eq("id", id)); }

  async listCheckpoints(id: string) { return ((await this.ask(this.db.from("checkpoints").select("id,name,created_at").eq("project_id", id).order("created_at", { ascending: false }).returns<{ id: string; name: string; created_at: string }[]>())) ?? []).map(({ created_at, ...c }): Checkpoint => ({ ...c, createdAt: new Date(created_at).toISOString() })); }
  async addCheckpoint(id: string, name: string, doc: ProjectDoc): Promise<Checkpoint> {
    const { created_at, ...c } = await this.found(this.db.from("checkpoints").insert({ project_id: id, name, doc }).select("id,name,created_at").returns<{ id: string; name: string; created_at: string }[]>());
    return { ...c, createdAt: new Date(created_at).toISOString() };
  }
  async getCheckpoint(id: string, checkpoint: string) {
    const r = ProjectDocSchema.safeParse((await this.found(this.db.from("checkpoints").select("doc").eq("project_id", id).eq("id", checkpoint).returns<{ doc: unknown }[]>(), "That checkpoint doesn't exist.")).doc);
    if (!r.success) throw new Error("This checkpoint is damaged and can't be opened.");
    return r.data;
  }
  async removeCheckpoint(id: string, checkpoint: string) { await this.ask(this.db.from("checkpoints").delete().eq("project_id", id).eq("id", checkpoint)); }

  async labs() { return Object.fromEntries(((await this.ask(this.db.from("lab_progress").select("lab,project,done,total,finished").returns<(LabProgress & { lab: string })[]>())) ?? []).map(({ lab, ...p }) => [lab, p])); }
  async saveLab(lab: string, { project, done, total, finished }: LabProgress) { await this.ask(this.db.from("lab_progress").upsert({ lab, project, done, total, finished }, { onConflict: "user_id,lab" })); }
}
