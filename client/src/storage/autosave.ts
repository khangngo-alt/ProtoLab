import { ConflictError } from "./types";

export type SaveStatus = "saved" | "unsaved" | "saving" | "error" | "conflict";
interface Options<T> {
  revision: number;
  delayMs: number;
  /** Saves and resolves to the new revision. */
  save(value: T, revision: number): Promise<number>;
  onStatus(s: SaveStatus): void;
}
const RETRY_MS = 4000;

/** Debounced saving with at most one request in flight, so saves can never land out of order. */
export class AutoSaver<T> {
  private pending: { value: T } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private revision: number;
  private conflict: number | null = null;

  constructor(private readonly o: Options<T>) { this.revision = o.revision; }

  change(value: T) {
    this.pending = { value };
    if (this.conflict !== null) return;
    if (!this.running) this.status("unsaved");
    this.schedule(this.o.delayMs);
  }
  get dirty() { return this.pending !== null || this.running !== null; }

  async flush() {
    clearTimeout(this.timer);
    if (this.running) await this.running;
    if (this.pending && this.conflict === null) await this.run();
  }
  /** After a conflict: keep this tab's version. */
  overwrite() {
    if (this.conflict === null) return;
    this.revision = this.conflict;
    this.conflict = null;
    void this.run();
  }
  stop() { clearTimeout(this.timer); }

  private last: SaveStatus = "saved";
  private status(s: SaveStatus) { if (s !== this.last) this.o.onStatus((this.last = s)); }
  private schedule(ms: number) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.run(), ms); }
  private run(): Promise<void> {
    if (this.running || !this.pending) return this.running ?? Promise.resolve();
    clearTimeout(this.timer);
    const job = this.pending;
    this.pending = null;
    this.status("saving");
    this.running = this.o.save(job.value, this.revision).then(
      (rev) => {
        this.revision = rev;
        this.running = null;
        if (this.pending) this.schedule(this.o.delayMs);
        else this.status("saved");
      },
      (e: unknown) => {
        this.running = null;
        this.pending ??= job;
        if (e instanceof ConflictError) { this.conflict = e.revision; this.status("conflict"); }
        else { this.status("error"); this.schedule(RETRY_MS); }
      },
    );
    return this.running;
  }
}
