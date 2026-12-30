import type { ProjectDoc } from "@protolab/shared";
import { beforeEach, describe, expect, test } from "vitest";
import { LABS, bareLab } from "../src/labs/labs";
import { labStart } from "../src/labs/code";
import { firstFile, matchCode, speak } from "../src/lib/starter";
import { exportProject, parseProject } from "../src/lib/files";
import { boardSpec } from "../src/parts/registry";
import { GuestStore } from "../src/storage/guest";
import type { ProjectStore } from "../src/storage/types";
import { swapBoard } from "../src/workbench/edit";
import { useProject } from "../src/workbench/useProject";

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; }, clear: () => m.clear() } as Storage; };

describe("a lab's own first program", () => {
  test("each lab's place in the list matches its code", () => LABS.forEach((l, i) => { for (const lang of ["cpp", "python"] as const) expect(firstFile({ lab: { id: l.id, done: [] } }, boardSpec("esp32-devkit")!, lang).content).toBe(labStart(i + 1, lang)); }));
  test("changing language or board never brings in a finished blink", () => {
    const esp = bareLab("blink", "esp32-devkit"); expect(speak(esp, "python").files[0].content).toBe(labStart(2, "python"));
    const pico = matchCode(swapBoard(bareLab("blink", "arduino-uno"), "raspberry-pi-pico").doc); expect(pico.files[0].content).toBe(labStart(2, "python"));
    expect(bareLab("blink", "esp32-devkit", "python").files[0]).toMatchObject({ language: "python", content: labStart(2, "python") });
  });
});

describe("ticks", () => {
  const store = { update: async () => ({ revision: 1 }) } as unknown as ProjectStore, s = () => useProject.getState(), doc = () => s().doc!;
  const open = (d: ProjectDoc) => s().open({ id: "p", name: "P", doc: d, revision: 0, updatedAt: "", board: null, preview: { parts: [], wires: [] } }, store);
  beforeEach(() => open(bareLab("light", "arduino-uno")));
  test("stay through edits, undo and redo, and aren't a step to undo", () => {
    s().edit((d) => ({ ...d, wires: [...d.wires] })); s().setSteps(["led"]); s().setSteps(["led", "resistor"]); expect(doc().lab!.done).toEqual(["led", "resistor"]); expect(s().past).toHaveLength(1);
    s().undo(); expect(doc().lab!.done).toEqual(["led", "resistor"]); s().redo(); expect(doc().lab!.done).toEqual(["led", "resistor"]);
  });
  test("start again on another board, and don't come back by undoing", () => {
    s().setSteps(["led"]); s().edit((d) => swapBoard(d, "raspberry-pi-pico").doc); expect(doc().lab).toEqual({ id: "light", done: [] }); s().setSteps(["led"]); s().undo(); expect(doc().lab!.done).toEqual([]);
  });
  test("can be taken back, while a finished lab stays finished until the board changes", () => {
    s().setSteps(["led", "resistor"], true); s().setSteps(["led"]); expect(doc().lab).toEqual({ id: "light", done: ["led"], finished: true }); const was = doc(); s().setSteps(["led"], false); expect(doc()).toBe(was);
    s().setSteps([]); s().edit((d) => swapBoard(d, "raspberry-pi-pico").doc); expect(doc().lab).toEqual({ id: "light", done: [] });
  });
  test("mean nothing outside a lab", () => { const { lab: _lab, ...plain } = bareLab("light", "arduino-uno"); open(plain); const was = doc(); s().setSteps(["led"]); expect(doc()).toBe(was); });
  test("are part of an exported project", () => { s().setSteps(["led"]); expect(parseProject(exportProject("P", doc())).doc.lab).toEqual({ id: "light", done: ["led"] }); });
});

describe("a guest's progress", () => {
  const p = { project: "a", done: 2, total: 6, finished: false };
  test("is kept in the browser, and a finished lab stays finished", async () => {
    const g = new GuestStore(memory()); expect(await g.labs()).toEqual({}); await g.saveLab("light", { ...p, done: 6, finished: true }); await g.saveLab("light", p); await g.saveLab("blink", p);
    expect(await g.labs()).toEqual({ light: { ...p, finished: true }, blink: p }); expect(await g.list()).toEqual([]); g.forgetLabs(); expect(await g.labs()).toEqual({});
  });
  test("survives damaged storage", async () => { const m = memory(), g = new GuestStore(m); m.setItem("protolab:labs", "{oops"); expect(await g.labs()).toEqual({}); m.setItem("protolab:labs", JSON.stringify({ light: { done: "x" }, blink: p })); expect(await g.labs()).toEqual({ blink: p }); });
});
