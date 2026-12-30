import { beforeEach, describe, expect, test } from "vitest";
import type { ProjectDoc } from "@protolab/shared";
import { specOf } from "../src/circuit/board";
import { coach } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { buildNetlist } from "../src/circuit/netlist";
import { exportProject, parseProject, readSketch } from "../src/lib/files";
import { BLINK_CODE, BLINK_PYTHON, matchCode, newProjectDoc, speak } from "../src/lib/starter";
import { TEMPLATES } from "../src/lib/templates";
import { Simulation } from "../src/runtime/simulation";
import type { ProjectStore } from "../src/storage/types";
import { addPart, removeItems, swapBoard } from "../src/workbench/edit";
import { useProject } from "../src/workbench/useProject";
import { blinkDoc } from "./fixtures";

const PICO = "raspberry-pi-pico", ESP = "esp32-devkit", PI = "raspberry-pi-4", types = (d: ProjectDoc) => d.parts.map((p) => p.type), langs = (d: ProjectDoc) => d.files.map((f) => f.language);
describe("new projects", () => {
  test.each(["arduino-uno", "arduino-nano", PICO, ESP, PI])("%s starts with working code in its own language", (board) => {
    const d = newProjectDoc(board), sim = new Simulation(d); sim.advance(1500);
    expect(types(d)).toEqual([board, "breadboard-half"]); expect(sim.error).toBeNull(); expect(sim.takeSerial().replaceAll("\r", "")).toBe("on\noff\n"); expect(checkCircuit(d)).toEqual([]);
  });
  test("the small boards are pushed in, with their two rows on separate sides", () => {
    for (const [board, id, a, b] of [["arduino-nano", "nano", "D1", "VIN"], [PICO, "pico", "GP0", "VBUS"], [ESP, "esp32", "GPIO2", "VIN"]]) { const n = buildNetlist(newProjectDoc(board)); for (const pin of [a, b]) expect(n.pinsOnNet(n.netOf(id, pin)).some((p) => p.ref.part === "breadboard"), `${board} ${pin}`).toBe(true); expect(n.netOf(id, a)).not.toBe(n.netOf(id, b)); }
  });
});

describe("swapping boards", () => {
  const uno = TEMPLATES.find((t) => t.name === "Dimmer knob")!.doc();
  test("power wires move across; pins with other names come off", () => {
    const { doc, lost, id } = swapBoard(uno, PICO), ends = doc.wires.flatMap((w) => [w.from, w.to]).filter((r) => r.part === id).map((r) => r.pin);
    expect(types(doc)).not.toContain("arduino-uno"); expect(ends.sort()).toEqual(["GND3", "VBUS"]); expect(lost).toBe(2);
    const net = buildNetlist(doc); for (const w of doc.wires) for (const r of [w.from, w.to]) expect(net.pin(r.part, r.pin)).toBeTruthy();
  });
  test("between an Uno and a Nano every wire stays", () => { const { doc, lost } = swapBoard(uno, "arduino-nano"); expect(lost).toBe(0); expect(checkCircuit(doc)).toEqual([]); });
  test("the new board never lands on another part", () => {
    for (const from of ["arduino-uno", "arduino-nano", PICO, ESP, PI]) for (const to of ["arduino-uno", "arduino-nano", PICO, ESP, PI]) if (from !== to) {
      const { doc, id } = swapBoard(newProjectDoc(from), to), net = buildNetlist(doc), board = doc.parts.find((p) => p.id === id)!;
      expect(board.type).toBe(to); expect(net.pinsOnNet(net.netOf(id, "GND1")).every((p) => p.ref.part === id), `${from} to ${to}`).toBe(true);
    }
  });
  test("swapping to the same board changes nothing", () => expect(swapBoard(uno, "arduino-uno").doc).toBe(uno));
});

describe("code follows the board", () => {
  const store = { update: async () => ({ revision: 1 }) } as unknown as ProjectStore, s = () => useProject.getState(), doc = () => s().doc!;
  beforeEach(() => s().open({ id: "p", name: "P", doc: { ...newProjectDoc(), files: [{ name: "sketch.ino", language: "cpp", content: "// mine" }] }, revision: 0, updatedAt: "", board: null, preview: { parts: [], wires: [] } }, store));
  const to = (type: string) => s().edit((d) => swapBoard(d, type).doc);
  test("there and back, both programs are kept", () => {
    to(PICO); expect(doc().files[0]).toEqual({ name: "main.py", language: "python", content: BLINK_PYTHON }); s().setCode("# mine too");
    to("arduino-uno"); expect(doc().files[0].content).toBe("// mine"); to(PICO); expect(doc().files[0].content).toBe("# mine too"); expect(langs(doc())).toEqual(["python", "cpp"]);
  });
  test("undo and redo bring the language with the board", () => { to(PICO); s().undo(); expect(doc().files[0].content).toBe("// mine"); s().redo(); expect(langs(doc())[0]).toBe("python"); });
  test("undo takes back code that a fix rewrote, but never what was typed since", () => {
    const fix = () => s().edit((d) => ({ ...d, files: [{ ...d.files[0], content: "// fixed" }, ...d.files.slice(1)] })), code = () => doc().files[0].content;
    fix(); s().undo(); expect(code()).toBe("// mine"); s().redo(); expect(code()).toBe("// fixed"); s().undo(); expect(code()).toBe("// mine");
    fix(); s().setCode("// typed"); s().undo(); expect(code()).toBe("// typed");
  });
  test("a Nano runs the same code as an Uno", () => { to("arduino-nano"); expect(doc().files).toHaveLength(1); });
  test("removing the board keeps the code, and adding another kind changes it", () => {
    s().edit((d) => removeItems(d, ["uno"])); expect(doc().files[0].content).toBe("// mine");
    s().edit((d) => addPart(d, PICO, 0, 0).doc); expect(langs(doc())).toEqual(["python", "cpp"]);
  });
  test("a project without the other language gets the starter program", () => expect(matchCode({ ...newProjectDoc(PICO), files: newProjectDoc().files }).files.map((f) => f.content)).toEqual([BLINK_PYTHON, BLINK_CODE]));
  test("a Pico project exports and imports whole", () => { to(PICO); expect(parseProject(exportProject("P", doc())).doc).toEqual(doc()); });
  test("old projects open unchanged", () => expect(matchCode(blinkDoc())).toEqual(blinkDoc()));
});

describe("a board with two languages", () => {
  const esp = newProjectDoc(ESP), code = (d: ProjectDoc, content: string) => ({ ...d, files: [{ ...d.files[0], content }, ...d.files.slice(1)] });
  test("the board is described in the language showing", () => { expect(specOf(esp)).toMatchObject({ language: "cpp", reading: 4095 }); expect(specOf(speak(esp, "python"))).toMatchObject({ language: "python", reading: 65535 }); expect(specOf(speak(esp, "python"))).toBe(specOf(speak(esp, "python"))); });
  test("each language keeps its own code", () => {
    const mine = code(esp, "// mine"), py = code(speak(mine, "python"), "# mine"), back = speak(py, "cpp");
    expect(langs(py)).toEqual(["python", "cpp"]); expect(back.files.map((f) => f.content)).toEqual(["// mine", "# mine"]); expect(speak(back, "python").files[0].content).toBe("# mine");
  });
  test("both first programs blink its own LED", () => { for (const l of ["cpp", "python"] as const) { const sim = new Simulation(speak(esp, l)); sim.advance(300); expect(sim.error).toBeNull(); expect(sim.snapshot().pins.GPIO2).toMatchObject({ mode: "output", level: 1 }); } });
  test("a board with one language can't be switched", () => { const uno = newProjectDoc(); expect(speak(uno, "python")).toBe(uno); });
  test("swapping boards keeps the language when the new board runs it too", () => {
    const from = code(newProjectDoc(PICO), "# lamp"), to = matchCode(swapBoard(from, ESP).doc); expect(to.files[0].content).toBe("# lamp");
    expect(langs(matchCode(swapBoard(to, "arduino-uno").doc))).toEqual(["cpp", "python"]);
  });
  test("a program for the other kind of Python stays, and the coach explains and offers a first program", () => {
    for (const [from, to, code, own] of [[PICO, PI, "from machine import Pin\nled = Pin(15, Pin.OUT)", "gpiozero"], [PI, PICO, "from gpiozero import LED\nled = LED(17)", "machine"], [PI, ESP, "import RPi.GPIO as GPIO", "machine"]] as const) {
      const d = matchCode(swapBoard({ ...newProjectDoc(from), files: [{ name: "main.py", language: "python", content: code }] }, to).doc); expect(d.files[0].content).toBe(code);
      const a = coach(d)[0]; expect(a.rule).toBe("wrong-python"); expect(a.moves).toHaveLength(1); expect(a.moves[0].doc.files[0].content).toContain(own); expect(checkCircuit(a.moves[0].doc)).toEqual([]);
    }
    expect(matchCode(swapBoard(newProjectDoc(PICO), PI).doc).files[0].content).toContain("LED(17)");
  });
  test("an untouched first program changes to the new board's own", () => { const to = matchCode(swapBoard(newProjectDoc(), ESP).doc); expect(to.files[0].content).toContain("LED = 2"); expect(matchCode(swapBoard(to, "arduino-uno").doc).files[0].content).toBe(BLINK_CODE); });
});
describe("importing code", () => {
  const file = (name: string, text = "x = 1\r\ny = 2") => ({ name, text: async () => text });
  test("Python on a Pico, with its line ends tidied", async () => expect(await readSketch(file("lamp.py"), "python")).toEqual({ language: "python", content: "x = 1\ny = 2" }));
  test("text files work for either", async () => { await readSketch(file("a.txt"), "python"); await readSketch(file("a.txt"), "cpp"); });
  test("the wrong language says which board to swap to", async () => {
    await expect(readSketch(file("lamp.py"), "cpp")).rejects.toThrow(/Raspberry Pi Pico/); await expect(readSketch(file("lamp.ino"), "python")).rejects.toThrow(/Arduino Uno/);
    await expect(readSketch(file("lamp.png"), "python")).rejects.toThrow(/Python file/);
  });
});
