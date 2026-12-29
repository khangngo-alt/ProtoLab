import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AutoSaver, type SaveStatus } from "../src/storage/autosave";
import { GuestStore } from "../src/storage/guest";
import { ConflictError } from "../src/storage/types";
import { blinkDoc } from "./fixtures";

const memory = (): Storage => {
  const m = new Map<string, string>();
  return { get length() { return m.size; }, clear: () => m.clear(), getItem: (k) => m.get(k) ?? null, key: (i) => [...m.keys()][i] ?? null, removeItem: (k) => void m.delete(k), setItem: (k, v) => void m.set(k, v) };
};

describe("guest storage", () => {
  test("round-trips a project and bumps its revision", async () => {
    const s = new GuestStore(memory());
    const p = await s.create("Blink", blinkDoc());
    expect(p.board).toBe("arduino-uno");
    expect((await s.update(p.id, { revision: 0, name: "B2" })).revision).toBe(1);
    expect(await s.get(p.id)).toMatchObject({ name: "B2", doc: blinkDoc() });
    expect((await s.list()).map((x) => x.name)).toEqual(["B2"]);
    await s.remove(p.id);
    expect(await s.list()).toEqual([]);
  });
  test("checkpoints read back exactly, and go when the project does", async () => {
    const m = memory(), s = new GuestStore(m), p = await s.create("P", blinkDoc());
    const c = await s.addCheckpoint(p.id, "Works", blinkDoc());
    await s.update(p.id, { revision: 0, doc: blinkDoc(1000) });
    expect(await s.listCheckpoints(p.id)).toEqual([c]);
    expect(await s.getCheckpoint(p.id, c.id)).toEqual(blinkDoc());
    expect((await s.list())).toHaveLength(1);
    await s.remove(p.id);
    expect(m.length).toBe(0);
  });
  test("stops at 20 checkpoints", async () => {
    const s = new GuestStore(memory()), p = await s.create("P", blinkDoc());
    for (let i = 0; i < 20; i++) await s.addCheckpoint(p.id, `${i}`, blinkDoc());
    await expect(s.addCheckpoint(p.id, "more", blinkDoc())).rejects.toThrow(/20/);
  });
  test("refuses a stale save from another tab", async () => {
    const m = memory(), a = new GuestStore(m), b = new GuestStore(m);
    const p = await a.create("P", blinkDoc());
    await a.update(p.id, { revision: 0, name: "A" });
    await expect(b.update(p.id, { revision: 0, name: "B" })).rejects.toBeInstanceOf(ConflictError);
  });
  test("skips a corrupted entry instead of losing the whole list", async () => {
    const m = memory(), s = new GuestStore(m);
    await s.create("Good", blinkDoc());
    m.setItem("protolab:project:bad", "{nope");
    expect((await s.list()).map((x) => x.name)).toEqual(["Good"]);
  });
});

describe("auto-save", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const setup = (save: (v: string, rev: number) => Promise<number>) => {
    const log: SaveStatus[] = [];
    return { log, saver: new AutoSaver<string>({ revision: 0, delayMs: 1000, save, onStatus: (s) => log.push(s) }) };
  };
  test("a burst of edits becomes one save of the latest version", async () => {
    const save = vi.fn(async (_v: string, r: number) => r + 1);
    const { saver, log } = setup(save);
    saver.change("a"); saver.change("b"); saver.change("c");
    await vi.advanceTimersByTimeAsync(1000);
    expect(save.mock.calls).toEqual([["c", 0]]);
    expect(log).toEqual(["unsaved", "saving", "saved"]);
  });
  test("an edit made during a save is saved afterwards with the new revision", async () => {
    const save = vi.fn((_v: string, r: number) => new Promise<number>((ok) => setTimeout(() => ok(r + 1), 500)));
    const { saver, log } = setup(save);
    saver.change("a");
    await vi.advanceTimersByTimeAsync(1200);
    saver.change("b");
    await vi.advanceTimersByTimeAsync(3000);
    expect(save.mock.calls).toEqual([["a", 0], ["b", 1]]);
    expect(log.at(-1)).toBe("saved");
  });
  test("a failed save keeps the edit and retries", async () => {
    let fail = true;
    const save = vi.fn(async (_v: string, r: number) => { if (fail) throw new Error("offline"); return r + 1; });
    const { saver, log } = setup(save);
    saver.change("a");
    await vi.advanceTimersByTimeAsync(1000);
    expect(log.at(-1)).toBe("error");
    fail = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(log.at(-1)).toBe("saved");
  });
  test("a conflict stops saving until the student chooses", async () => {
    const save = vi.fn(async (_v: string, r: number) => { if (r === 0) throw new ConflictError(4); return r + 1; });
    const { saver, log } = setup(save);
    saver.change("a");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(log.at(-1)).toBe("conflict");
    saver.overwrite();
    await vi.advanceTimersByTimeAsync(0);
    expect(save.mock.calls.at(-1)).toEqual(["a", 4]);
    expect(log.at(-1)).toBe("saved");
  });
  test("flush saves straight away", async () => {
    const save = vi.fn(async (_v: string, r: number) => r + 1);
    const { saver } = setup(save);
    saver.change("a");
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });
});
