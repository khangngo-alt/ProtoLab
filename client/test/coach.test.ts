import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { buildNetlist } from "../src/circuit/netlist";
import { coach, type Advice } from "../src/circuit/coach";
import { compile } from "../src/runtime/cpp/compile";
import { BLINK, doc, part, wire } from "./fixtures";

/** Pin 13 -> row 9 -> resistor -> row 13 -> LED -> row 14 -> GND. */
function good(code = BLINK): ProjectDoc {
  const d = doc(
    [part("uno", "arduino-uno", 0, 25), part("bb", "breadboard-half", 0, 0), part("r1", "resistor", 10, 5, { ohms: 220 }), part("led1", "led", 14, 9, { color: "red" })],
    [wire("sig", "uno.D13", "bb.c9"), wire("gnd", "bb.b14", "uno.GND3")], code);
  d.wires[0].color = "#f5b83d"; d.wires[1].color = "#24282d";
  return d;
}
const broken = (change: (d: ProjectDoc) => void, code?: string) => { const d = good(code); change(d); return d; };
const to = (d: ProjectDoc, id: string, end: "from" | "to", ref: string) => { const [p, pin] = ref.split("."); d.wires.find((w) => w.id === id)![end] = { part: p, pin }; };
/** The advice is only worth giving if following it leaves nothing to complain about. */
const cures = (a: Advice) => { expect(a.moves.length).toBeGreaterThan(0); for (const m of a.moves) expect(coach(m.doc)).toEqual([]); };
const text = (a: Advice) => `${a.title} ${a.message}`;

describe("the coach stays quiet", () => {
  test("on a correct circuit", () => expect(coach(good())).toEqual([]));
  test("on an empty bench", () => expect(coach(doc([part("uno", "arduino-uno", 0, 25), part("bb", "breadboard-half", 0, 0)], []))).toEqual([]));
  test("when parts are placed but nothing is wired", () => expect(coach(broken((d) => { d.wires = []; }))).toEqual([]));
  test("when the sketch has a typo, the wiring is still judged", () => expect(coach(good("void setup( {"))).toEqual([]));
  test("when the pin can't be known in advance", () => expect(coach(good("void setup(){ for (int i = 2; i < 5; i++) pinMode(i, OUTPUT); } void loop(){}"))).toEqual([]));
});

describe("misplaced wires", () => {
  test("one row off", () => {
    const [a, ...rest] = coach(broken((d) => to(d, "gnd", "from", "bb.b15")));
    expect(a.kind).toBe("mistake");
    expect(a.title).toBe("Your black wire is one row off");
    expect(a.message).toMatch(/row 15.*LED's short leg.*row 14/);
    expect(a.praise).toMatch(/resistor/i);
    expect(rest).toEqual([]);
    cures(a);
  });
  test("two rows off on the signal side", () => {
    const [a] = coach(broken((d) => to(d, "sig", "to", "bb.c7")));
    expect(a.title).toBe("Your yellow wire is two rows off");
    cures(a);
  });
  test("wrong side of the centre gap", () => {
    const [a] = coach(broken((d) => to(d, "gnd", "from", "bb.g14")));
    expect(text(a)).toMatch(/gap/);
    cures(a);
  });
  test("in AREF instead of GND", () => {
    const [a] = coach(broken((d) => to(d, "gnd", "to", "uno.AREF")));
    expect(a.title).toBe("Your black wire is in AREF, not GND");
    cures(a);
  });
  test("a power rail that nothing feeds", () => {
    const [a] = coach(broken((d) => to(d, "gnd", "to", "bb.tn10")));
    expect(text(a)).toMatch(/- rail/);
    expect(text(a)).toMatch(/GND/);
    cures(a);
  });
  test("the neighbouring rail", () => {
    const [a] = coach(broken((d) => { to(d, "gnd", "to", "bb.tn10"); d.wires.push(wire("feed", "bb.tp3", "uno.GND1")); }));
    expect(text(a)).toMatch(/rail/);
    cures(a);
  });
});

describe("misplaced parts", () => {
  test("an LED one row over", () => {
    const [a] = coach(broken((d) => { d.parts[3].x += 1; to(d, "gnd", "from", "bb.b15"); }));
    expect(a.kind).toBe("mistake");
    cures(a);
  });
  test("a backwards LED", () => {
    const [a] = coach(broken((d) => { d.parts[3].rotation = 180; d.parts[3].x += 1; }));
    expect(a.title).toMatch(/backwards/);
    expect(a.moves[0].label).toBe("Flip it for me");
    cures(a);
  });
  test("both legs of a resistor in one row", () => {
    const [a] = coach(broken((d) => { d.parts[2].rotation = 90; }));
    expect(text(a)).toMatch(/same row/);
    cures(a);
  });
  test("a resistor that current goes around", () => {
    const [a] = coach(broken((d) => to(d, "sig", "to", "bb.c13")));
    expect(a.rule).toBe("led-no-resistor");
    expect(a.message).toMatch(/resistor/);
    cures(a);
  });
});

describe("unfinished is not wrong", () => {
  test("a missing GND wire is a next step", () => {
    const [a] = coach(broken((d) => { d.wires.pop(); }));
    expect(a.kind).toBe("next");
    expect(text(a)).toMatch(/GND/);
    expect(a.moves[0].label).toBe("Add it for me");
    cures(a);
  });
});

describe("wiring against code", () => {
  test("wire in 12, code blinks 13", () => {
    const [a] = coach(broken((d) => to(d, "sig", "from", "uno.D12")));
    expect(a.title).toBe("Your code uses pin 13, but this wire is in pin 12");
    expect(a.moves.map((m) => m.label)).toEqual(["Move the wire to pin 13", "Change the code to pin 12"]);
    expect(a.moves[1].doc.files[0].content).toContain("digitalWrite(12, HIGH)");
    cures(a);
  });
  test("changes a named pin where it is defined", () => {
    const code = "int led = 13;\nvoid setup(){ pinMode(led, OUTPUT); }\nvoid loop(){ digitalWrite(led, HIGH); delay(13); }";
    const [a] = coach(broken((d) => to(d, "sig", "from", "uno.D12"), code));
    expect(a.moves[1].doc.files[0].content).toBe(code.replace("led = 13", "led = 12"));
  });
});

describe("dangerous wiring names the culprit", () => {
  test("a GND wire in the powered rail moves to the other rail", () => {
    const [a] = coach(broken((d) => d.wires.push(wire("p", "uno.5V", "bb.tp1"), { ...wire("g", "uno.GND1", "bb.tp4"), color: "#24282d" })));
    expect(a).toMatchObject({ rule: "short-circuit", kind: "danger" });
    expect(text(a)).toMatch(/black wire/);
    cures(a);
  });
  test("a wire straight from 5V to GND should come out", () => {
    const [a] = coach(broken((d) => d.wires.push(wire("bad", "uno.5V", "uno.GND1"))));
    expect(a.moves[0].label).toBe("Take it out for me");
    cures(a);
  });
  test("a missing resistor", () => {
    const [a] = coach(broken((d) => { d.parts.splice(2, 1); to(d, "sig", "to", "bb.c13"); }));
    expect(a.moves[0].label).toBe("Add a 220 Ω resistor");
    cures(a);
  });
  test("a resistor that is too small", () => {
    const [a] = coach(broken((d) => { d.parts[2].props.ohms = 47; }));
    expect(a.moves[0].label).toBe("Change it to 220 Ω");
    cures(a);
  });
  test("a resistor so big the LED can't be seen", () => {
    const [a] = coach(broken((d) => { d.parts[2].props.ohms = 100_000; }));
    expect(text(a)).toMatch(/dim|too big/i);
    cures(a);
  });
});

describe("buttons", () => {
  const button = (a: string, b: string) => doc(
    [part("uno", "arduino-uno", 0, 25), part("bb", "breadboard-half", 0, 0), part("b", "pushbutton", 21, 9)],
    [wire("1", "uno.D2", `bb.${a}`), wire("2", `bb.${b}`, "uno.GND3")], "void setup(){ pinMode(2, INPUT_PULLUP); } void loop(){ digitalRead(2); }");
  test("wired across is fine", () => expect(coach(button("a20", "a22"))).toEqual([]));
  test("both wires on the same side", () => {
    const [a] = coach(button("a20", "h20"));
    expect(text(a)).toMatch(/same side/);
    cures(a);
  });
});

test("never disturbs a circuit that already works", () => {
  const d = good();
  d.parts.push(part("r2", "resistor", 20, 5, { ohms: 220 }), part("led2", "led", 24, 9, { color: "green" }));
  d.wires.push(wire("s2", "uno.D12", "bb.c19"), wire("g2", "bb.b26", "uno.GND2"));
  d.files[0].content = "void setup(){ pinMode(12, OUTPUT); pinMode(13, OUTPUT); } void loop(){}";
  const [a] = coach(d);
  expect(a.parts).toEqual(["led2"]);
  expect(a.title).toMatch(/two rows off/);
  cures(a);
});
test("thinks fast enough to feel immediate", () => {
  const d = broken((x) => to(x, "gnd", "from", "bb.b15"));
  const t = performance.now(); coach(d);
  expect(performance.now() - t).toBeLessThan(800);
});
test("the compiler reports which pins a sketch uses", () => {
  const pins = (c: string) => compile(c).pins;
  expect(pins(BLINK)).toEqual({ outputs: [13], inputs: [], known: true });
  expect(pins("int b = 2; const int l = 9;\nvoid setup(){ pinMode(b, INPUT); analogWrite(l, 5); }\nvoid loop(){ digitalRead(b); }")).toEqual({ outputs: [9], inputs: [2], known: true });
  expect(pins("int l = 9;\nvoid setup(){ l = 3; pinMode(l, OUTPUT); }\nvoid loop(){}").known).toBe(false);
});
test("fixtures use real holes", () => expect(buildNetlist(good()).pin("bb", "c9")).toBeTruthy());
