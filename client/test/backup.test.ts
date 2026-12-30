import { describe, expect, test } from "vitest";
import { exportBackup, exportProject, parseBackup } from "../src/lib/files";
import { TEMPLATES } from "../src/lib/templates";
import { GuestStore } from "../src/storage/guest";
import { mergeLabs, packAll, restore, unpack } from "../src/storage/move";
import { blinkDoc } from "./fixtures";

const memory = (room = Infinity): Storage => {
  const m = new Map<string, string>();
  return { get length() { return m.size; }, clear: () => m.clear(), getItem: (k) => m.get(k) ?? null, key: (i) => [...m.keys()][i] ?? null, removeItem: (k) => void m.delete(k), setItem: (k, v) => { if ([...m.values()].join("").length + v.length > room) throw new Error("quota"); m.set(k, v); } };
};
const store = (room?: number) => new GuestStore(memory(room));
const read = (text: string) => parseBackup(text)!;
const plain = async (s: GuestStore) => (await packAll(s)).projects.map(({ id: _id, ...p }) => p).sort((a, b) => a.name.localeCompare(b.name));

describe("backups", () => {
  test("every template, its checkpoints and lab progress come back exactly", async () => {
    const a = store(), b = store(); let first = "";
    for (const t of TEMPLATES) { const p = await a.create(t.name, t.doc()); first ||= p.id; }
    await a.addCheckpoint(first, "Old", blinkDoc()); await a.addCheckpoint(first, "New", blinkDoc(1000));
    await a.saveLab("light", { project: first, done: 3, total: 6, finished: false });
    const file = exportBackup(await packAll(a)); await restore(b, read(file));
    expect(read(file).damaged).toBe(0); expect(await plain(b)).toEqual(await plain(a));
    const id = (await b.labs()).light.project; expect(id).not.toBe(first); expect((await b.get(id)).name).toBe(TEMPLATES[0].name);
    expect((await b.listCheckpoints(id)).map((c) => c.name)).toEqual(["New", "Old"]);
  });
  test("adds to what is there and never replaces it", async () => {
    const a = store(); await a.create("Lamp", blinkDoc()); const file = exportBackup(await packAll(a)); await restore(a, read(file));
    expect((await a.list()).map((p) => p.name)).toEqual(["Lamp", "Lamp"]);
  });
  test("lab progress keeps whichever is further, and a finished lab stays finished", async () => {
    const s = store(), at = (done: number, finished = false) => ({ project: "mine", done, total: 6, finished });
    await s.saveLab("light", at(4)); await s.saveLab("blink", at(2)); await s.saveLab("knob", at(6, true));
    await mergeLabs(s, { light: { ...at(2), project: "x" }, blink: { ...at(5), project: "x" }, knob: { ...at(1), project: "x" } }, new Map([["x", "moved"]]));
    expect(await s.labs()).toEqual({ light: at(4), blink: { ...at(5), project: "moved" }, knob: at(6, true) });
  });
  test("a damaged project or checkpoint is left out, and the rest is kept", async () => {
    const a = store(), p = await a.create("Good", blinkDoc()); await a.create("Bad", blinkDoc()); await a.addCheckpoint(p.id, "c", blinkDoc());
    const raw = JSON.parse(exportBackup(await packAll(a))); raw.projects.find((x: { name: string }) => x.name === "Bad").doc.parts = "?"; raw.projects.find((x: { name: string }) => x.name === "Good").checkpoints[0].doc = null; raw.projects.push(null); raw.labs = { "Bad Lab!": 1, light: { done: "no" } };
    const b = read(JSON.stringify(raw)); expect(b.damaged).toBe(3); expect(b.projects.map((x) => x.name)).toEqual(["Good"]); expect(b.labs).toEqual({});
  });
  test("other files aren't taken for a backup, and a newer one is refused", () => {
    for (const t of ["hello", "null", "{}", "3", exportProject("x", blinkDoc())]) expect(parseBackup(t)).toBeNull();
    expect(() => parseBackup('{"backup":2,"projects":[]}')).toThrow(/newer version/); expect(() => parseBackup('{"backup":1}')).toThrow();
  });
  test("when storage fills up, it says how far it got and leaves no half project", async () => {
    const one = JSON.stringify(blinkDoc()).length, a = store(); for (const n of ["A", "B", "C"]) { const p = await a.create(n, blinkDoc()); await a.addCheckpoint(p.id, "c", blinkDoc()); }
    const small = store(one * 3.6); await expect(restore(small, read(exportBackup(await packAll(a))))).rejects.toThrow(/^1 of 3 projects were added, then it stopped\. This browser's storage is full/);
    expect(await small.list()).toHaveLength(1);
    await expect(unpack(store(one * 1.5), { id: "x", name: "x", doc: blinkDoc(), checkpoints: [{ name: "c", doc: blinkDoc() }] })).rejects.toThrow(/full/);
  });
});
