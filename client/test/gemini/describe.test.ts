import type { ProjectDoc } from "@protolab/shared";
import { describe as group, expect, test } from "vitest";
import { buildNetlist } from "../../src/circuit/netlist";
import { boardPart, boardSpec, defOf } from "../../src/parts/registry";
import { pinLabel, specOf } from "../../src/circuit/board";
import { describe, partsText, wiringText } from "../../src/gemini/describe";
import { followUp, question, type Ask } from "../../src/gemini/question";
import { langName, PYTHON } from "../../src/gemini/limits";
import { speak } from "../../src/lib/starter";
import { TEMPLATES } from "../../src/lib/templates";
import { exportsOf } from "../../src/runtime/python/modules";
import { targetOf } from "../../src/runtime/cpp/target";
import { compile } from "../../src/runtime/cpp/compile";
import { swapBoard } from "../../src/workbench/edit";
import { doc, part, wiring } from "../fixtures";

const ask: Ask = { kind: "change", text: "Add a beep" };
/** Rebuilds who is joined to whom from the wiring alone, and compares it with the real circuit. */
function agrees(d: ProjectDoc) {
  const net = buildNetlist(d), board = boardPart(d), c = describe(d);
  for (const p of c.parts) for (const l of p.legs) {
    const n = net.netOf(p.id, l.pins[0]), pins = net.pinsOnNet(n);
    for (const q of l.pins) expect(net.netOf(p.id, q)).toBe(n);
    const own = [...new Set(pins.filter((q) => q.ref.part === board?.id).map((q) => pinLabel(q.ref.pin)))].filter((x, _, all) => x !== "IOREF" || all.length === 1);
    if (own.length) { expect([...l.to].sort()).toEqual(own.sort()); continue; }
    const others = c.parts.flatMap((o) => o.legs.filter((x) => (o !== p || x !== l) && net.netOf(o.id, x.pins[0]) === n));
    expect(l.to).toHaveLength(others.length);
    for (const o of others) expect(l.to.some((t) => t.includes(`'s ${o.name}`) || t.startsWith(`its own ${o.name}`))).toBe(true);
  }
  return c;
}
const everywhere = TEMPLATES.flatMap((t) => { const d = t.doc(), langs = boardSpec(boardPart(d)!.type)!.languages; return langs.map((l) => [`${t.name} (${l})`, speak(d, l)] as const); });
group("every template", () => test.each(everywhere)("%s is described as it is", (_n, d) => {
  const c = agrees(d), q = question(d, ask), board = boardPart(d)!;
  expect(c.parts.map((p) => p.id).sort()).toEqual(d.parts.filter((p) => p !== board && !defOf(p.type).isBreadboard).map((p) => p.id).sort());
  expect(new Set(c.parts.map((p) => p.name)).size).toBe(c.parts.length);
  expect(q).toContain(d.files[0].content); expect(q).toContain(defOf(board.type).name); expect(q).toContain(`programmed in ${langName(specOf(d))}`); expect(q).toContain(partsText(c)); expect(q).toContain(wiringText(c));
  expect(q).not.toMatch(/undefined|NaN|\[object|null/); expect(q.indexOf("Add a beep")).toBeLessThan(q.indexOf("MY BOARD"));
}));
test.each(["arduino-uno", "arduino-nano", "raspberry-pi-pico", "esp32-devkit", "raspberry-pi-4"])("wiring left over from a swap to %s is still described truthfully", (b) => { for (const t of TEMPLATES) agrees(swapBoard(t.doc(), b).doc); });

const uno = part("u", "arduino-uno", 0, 0);
test("values, colours and addresses are named, and twins get numbers", () => {
  const c = describe(doc([uno, part("a", "resistor", 40, 0, { ohms: 4700 }), part("b", "resistor", 40, 5, { ohms: 4700 }), part("e", "resistor", 40, 15, { ohms: 220 }), part("l", "led", 40, 10, { color: "blue" }), part("s", "oled", 60, 0, { address: "0x3D" }), part("m", "l298n", 80, 0, { ena: "off", enb: "on" })], []));
  expect(c.parts.map((p) => p.name)).toEqual(["4.7 kΩ resistor 1", "4.7 kΩ resistor 2", "220 Ω resistor", "blue LED", "128x64 SSD1306 OLED screen (I2C address 0x3D)", "L298N motor driver, with the jumper on ENB"]);
  expect(wiringText(c)).toContain("- Blue LED: not connected to anything");
});
test("pins wired to each other, shorts and loose legs are all said", () => {
  const t = wiringText(describe(doc([uno, part("l", "led", 40, 0, { color: "red" }), part("r", "resistor", 50, 0, { ohms: 220 })], wiring("u.D5 u.D6", "l.A l.K", "r.1 u.D9"))));
  expect(t).toContain("pin 5 and pin 6 are wired together"); expect(t).toContain("Red LED: long leg (+) to its own short leg (-)"); expect(t).toContain("lead 1 to pin 9; not connected: lead 2");
});
test("no board, no parts and no code are said plainly", () => { const q = question(doc([], [], "  "), { kind: "own", text: "What is a diode?" }); expect(q).toContain("I haven't added a board yet."); expect(q).toContain("I have no code yet."); expect(q).toContain("What is a diode?"); });
test("each kind of question says what it wants", () => {
  const d = TEMPLATES[0].doc();
  expect(question(d, { kind: "fix", text: "", error: { line: 3, message: "A ; is missing." }, advice: [{ title: "Your LED is backwards", message: "Turn it round." }] })).toMatch(/Please find out why[\s\S]*WHAT MY SIMULATOR SAYS\n- The code stops on line 3: A ; is missing\.\n- Your LED is backwards\. Turn it round\./);
  expect(question(d, { kind: "explain", text: "" })).toMatch(/explain how my project works[\s\S]*don't need to write new code/); expect(question(d, { kind: "explain", text: "" })).not.toContain("only has these libraries");
  expect(question(d, { kind: "own", text: "  Is this\n\n safe? " })).toContain("Is this\nsafe?");
});
test("code with its own ``` marks stays in one block", () => { const q = question(doc([uno], [], "// ```\nvoid setup(){}\nvoid loop(){}"), ask); expect(q).toMatch(/\n````cpp\n\/\/ ```\n[\s\S]*\n````\n/); });
test("nothing in it says whose project it is", () => { const d = { ...TEMPLATES[0].doc(), lab: { id: "blink", done: ["x"] } }; const q = question(d, ask); for (const id of [...d.parts.map((p) => p.id), ...d.wires.map((w) => w.id)].filter((x) => x.length > 5)) expect(q).not.toContain(id); expect(question.length).toBe(2); });
group("the limits are true", () => {
  test.each(Object.entries(PYTHON).flatMap(([chip, all]) => all.map((m) => [chip, m] as const)))("%s has %s", (chip, m) => expect(exportsOf(m === "luma.oled" ? "luma.oled.device" : m, chip as "esp32").length).toBeGreaterThan(0));
  test.each((["avr", "esp32"] as const).flatMap((chip) => targetOf(chip).headers.map((h) => [chip, h] as const)))("%s has %s", (chip, h) => expect(() => compile(`#include <${h}>\nvoid setup(){}\nvoid loop(){}`, targetOf(chip))).not.toThrow());
});
test("follow-ups name the line, and ask for everything again", () => {
  const d = TEMPLATES[0].doc(); expect(followUp(d, { kind: "error", line: 2, message: "Oops.", code: "a\n  b();\nc" })).toMatch(/line 2, which is:\nb\(\);\n\nThe message is: Oops\.[\s\S]*whole Arduino C\+\+ program again/);
  expect(followUp(d, { kind: "wiring", warnings: [{ title: "Pin 7 has nothing on it", message: "Move it." }] })).toMatch(/- Pin 7 has nothing on it\. Move it\.[\s\S]*how it's wired:\n- 220/); for (const kind of ["partial", "language", "slow"] as const) expect(followUp(d, { kind })).toMatch(/whole Arduino C\+\+ program/);
});
