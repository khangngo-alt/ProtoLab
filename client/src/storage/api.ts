import type { Checkpoint, LabProgress, Project, ProjectDoc, ProjectSummary, User } from "@protolab/shared";
import { ConflictError, type ProjectChange, type ProjectStore } from "./types";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api${path}`, { method, ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  } catch { throw new Error("Can't reach the ProtoLab server. Check that npm run dev is still running."); }
  if (r.status === 204) return undefined as T;
  const data = (await r.json().catch(() => null)) as { error?: string; revision?: number } | null;
  if (r.status === 409 && data?.revision !== undefined) throw new ConflictError(data.revision);
  if (!r.ok || !data) throw new Error(data?.error ?? "The ProtoLab server isn't responding. Check that npm run dev is still running.");
  return data as T;
}

export class ApiStore implements ProjectStore {
  readonly kind = "account";
  list = () => call<ProjectSummary[]>("GET", "/projects");
  get = (id: string) => call<Project>("GET", `/projects/${encodeURIComponent(id)}`);
  create = (name: string, doc: ProjectDoc) => call<Project>("POST", "/projects", { name, doc });
  update = (id: string, change: ProjectChange) => call<ProjectSummary>("PUT", `/projects/${encodeURIComponent(id)}`, change);
  remove = (id: string) => call<void>("DELETE", `/projects/${encodeURIComponent(id)}`);
  private at = (id: string, c = "") => `/projects/${encodeURIComponent(id)}/checkpoints${c && `/${encodeURIComponent(c)}`}`;
  listCheckpoints = (id: string) => call<Checkpoint[]>("GET", this.at(id));
  addCheckpoint = (id: string, name: string, doc: ProjectDoc) => call<Checkpoint>("POST", this.at(id), { name, doc });
  getCheckpoint = (id: string, c: string) => call<ProjectDoc>("GET", this.at(id, c));
  removeCheckpoint = (id: string, c: string) => call<void>("DELETE", this.at(id, c));
  labs = () => call<Record<string, LabProgress>>("GET", "/labs");
  saveLab = (lab: string, progress: LabProgress) => call<void>("PUT", `/labs/${encodeURIComponent(lab)}`, progress);
}
export const authApi = {
  me: () => call<{ user: User | null }>("GET", "/auth/me").then((r) => r.user),
  login: (email: string, password: string) => call<{ user: User }>("POST", "/auth/login", { email, password }).then((r) => r.user),
  register: (email: string, password: string) => call<{ user: User }>("POST", "/auth/register", { email, password }).then((r) => r.user),
  logout: () => call<void>("POST", "/auth/logout"),
};
