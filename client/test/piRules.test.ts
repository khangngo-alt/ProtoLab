import type { Part, ProjectDoc, Wire } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { codePins } from "../src/circuit/codePins";
import { coach } from "../src/circuit/coach";
import { readRig } from "../src/circuit/hardware";
import { checkCircuit } from "../src/circuit/rules";
import { newProjectDoc } from "../src/lib/starter";
import { Simulation } from "../src/runtime/simulation";
import { part, wiring } from "./fixtures";

const pi = (code: string, parts: Part[] = [], wires: Wire[] = []): ProjectDoc => { const d = newProjectDoc("raspberry-pi-4"); return { ...d, files: [{ ...d.files[0], content: code }], parts: [d.parts[0], ...parts], wires }; };
const pins = (content: string) => codePins({ language: "python", content }, "bcm2711");
const rules = (d: ProjectDoc) => checkCircuit(d).map((f) => f.rule);
const G = "import RPi.GPIO as GPIO\n";

describe("the pins a program uses", () => {
  test.each([
    ["from gpiozero import LED, Button\nled = LED(17)\nb = Button(pin=4)", { outputs: [17], inputs: [4], known: true }],
    ["import gpiozero\nA = 22\nled = gpiozero.PWMLED(A)", { outputs: [22], inputs: [], known: true }],
    ["from gpiozero import *\nd = DistanceSensor(24, 23)\nr = RGBLED(red=5, green=6, blue=13)\nm = Motor(20, 21)", { outputs: [23, 5, 6, 13, 20, 21], inputs: [24], known: true }],
    ["from gpiozero import LED\nleds = [LED(n) for n in (17, 'GPIO27', 'BOARD15')]", { outputs: [17, 27, 22], inputs: [], known: true }],
    [`${G}GPIO.setmode(GPIO.BCM)\nfor p in [17, 27]:\n    GPIO.setup(p, GPIO.OUT)\nGPIO.setup([5, 6], GPIO.IN)`, { outputs: [17, 27], inputs: [5, 6], known: true, counting: "BCM", said: [17, 27, 5, 6] }],
    ["from RPi import GPIO\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(11, GPIO.OUT)", { outputs: [17], inputs: [], known: true, counting: "BOARD", said: [11] }],
    ["import RPi.GPIO\nRPi.GPIO.setup(17, RPi.GPIO.OUT)", { outputs: [17], inputs: [], known: true, counting: "none", said: [17] }],
    ["from gpiozero import MCP3008\np = MCP3008(channel=2)", { outputs: [], inputs: [], known: true, adc: [{ line: 2, channel: 2, pins: { clock: 11, mosi: 10, miso: 9, select: 8 } }] }],
    ["import board, adafruit_dht\nd = adafruit_dht.DHT11(board.D4)", { outputs: [], inputs: [4], known: true }],
    ["from RPLCD.i2c import CharLCD\nl = CharLCD('PCF8574', 0x27, cols=16, rows=2)", { outputs: [], inputs: [], known: true, i2c: true, devices: [{ type: "LiquidCrystal_I2C", line: 2, address: 0x27 }] }],
    ["from luma.core.interface.serial import i2c\ns = i2c(port=1, address=0x3D)", { outputs: [], inputs: [], known: true, i2c: true, devices: [{ type: "Adafruit_SSD1306", line: 2, address: 0x3d }] }],
  ])("%j", (code, want) => expect(pins(code)).toEqual(want));
});

const light = (pin: string): [Part[], Wire[]] => [[part("r", "resistor", 40, 40, { ohms: 220 }), part("led", "led", 60, 40, { color: "red" })], wiring(`pi.${pin} r.1`, "r.2 led.A", "led.K pi.GND1")];
/** What the coach's first one-click fix leaves behind. */
const fixed = (d: ProjectDoc, rule: string) => { const a = coach(d).find((x) => x.rule === rule)!; expect(a, rule).toBeDefined(); expect(a.moves.length, a.title).toBeGreaterThan(0); return a.moves[0]; };
const lit = (d: ProjectDoc) => { const s = new Simulation(d); s.advance(200); expect(s.error).toBeNull(); return s.snapshot().leds.led.brightness > 0.05; };

describe("the two ways to count pins", () => {
  const Z = (n: number) => `from gpiozero import LED\nfrom signal import pause\nled = LED(${n})\nled.on()\npause()\n`;
  test("a header position in gpiozero, fixed in the code", () => {
    const d = pi(Z(11), ...light("GPIO17")), [a] = coach(d); expect(a).toMatchObject({ rule: "pin-numbering", kind: "mistake", title: "Pin 11 on the header is GPIO17" }); expect(a.message).toContain("11th pin");
    const { doc } = fixed(d, "pin-numbering"); expect(doc.files[0].content).toContain("LED(17)"); expect(rules(doc)).toEqual([]); expect(lit(doc)).toBe(true);
  });
  test("several at once", () => { const [p, w] = light("GPIO17"), d = pi("from gpiozero import LED\na = LED(11)\nb = LED(13)", [...p, part("r2", "resistor", 80, 40, { ohms: 220 })], [...w, ...wiring("pi.GPIO27 r2.1", "r2.2 pi.GND2").map((x) => ({ ...x, id: `${x.id}b` }))]); expect(fixed(d, "pin-numbering").doc.files[0].content).toContain("a = LED(17)\nb = LED(27)"); });
  test("GPIO numbers with GPIO.BOARD", () => { const d = pi(`${G}GPIO.setmode(GPIO.BOARD)\nGPIO.setup(18, GPIO.OUT)\nGPIO.output(18, 1)`, ...light("GPIO18")); expect(coach(d)[0].message).toContain("position 12"); const { doc } = fixed(d, "pin-numbering"); expect(rules(doc)).toEqual([]); expect(lit(doc)).toBe(true); });
  test("setmode left out", () => { const d = pi(`${G}GPIO.setup(17, GPIO.OUT)\nGPIO.output(17, 1)`, ...light("GPIO17")), { doc } = fixed(d, "pin-numbering"); expect(doc.files[0].content).toContain("as GPIO\nGPIO.setmode(GPIO.BCM)\n"); expect(rules(doc)).toEqual([]); expect(lit(doc)).toBe(true); });
  test("right numbers bring nothing up", () => { for (const [code, pin] of [[Z(17), "GPIO17"], [`${G}GPIO.setmode(GPIO.BOARD)\nGPIO.setup(11, GPIO.OUT)`, "GPIO17"]]) expect(rules(pi(code, ...light(pin)))).toEqual([]); });
  test("an ordinary wrong pin keeps its usual advice", () => { const [a] = coach(pi(Z(22), ...light("GPIO17"))); expect(a.rule).toBe("code-pin"); expect(a.moves.map((m) => m.label)).toEqual(["Move the wire to GPIO22", "Change the code to GPIO17"]); });
  test("RPi.GPIO's numbers can be changed too", () => { const a = coach(pi(`${G}GPIO.setmode(GPIO.BCM)\nGPIO.setup(22, GPIO.OUT)\nwhile True:\n    GPIO.output(22, 1)`, ...light("GPIO17")))[0], m = a.moves.find((x) => x.label.startsWith("Change")); expect(m?.doc.files[0].content).toBe(`${G}GPIO.setmode(GPIO.BCM)\nGPIO.setup(17, GPIO.OUT)\nwhile True:\n    GPIO.output(17, 1)`); });
});

describe("knobs and light sensors", () => {
  const knob = part("k", "potentiometer", 60, 40, { ohms: 10_000, turn: 0.5 }), sides = ["pi.GND1 k.1", "pi.3V3 k.2"], chip = part("m", "mcp3008", 40, 40);
  const good = ["pi.3V3 m.VDD", "pi.3V3 m.VREF", "pi.GND1 m.AGND", "pi.GND1 m.DGND", "pi.GPIO11 m.CLK", "m.DOUT pi.GPIO9", "pi.GPIO10 m.DIN", "pi.GPIO8 m.CS"], code = "from gpiozero import MCP3008\npot = MCP3008(0)\nwhile True:\n    print(pot.raw_value)\n";
  const read = (d: ProjectDoc) => { const s = new Simulation(d); s.advance(30); return Number(s.takeSerial().split("\n")[0]); };
  test("straight on a pin", () => { const d = pi("", [knob], wiring(...sides, "k.W pi.GPIO4")), [a] = coach(d); expect(a).toMatchObject({ rule: "no-analog", kind: "mistake", title: "GPIO4 can't measure your knob" }); expect(a.message).toContain("MCP3008"); expect(rules(pi("", [part("s", "ldr", 60, 40)], wiring("pi.3V3 s.1", "s.2 pi.GPIO4")))).toContain("no-analog"); });
  test("wired well", () => { const d = pi(code, [chip, knob], wiring(...good, ...sides, "k.W m.CH0")); expect(rules(d)).toEqual([]); expect(read(d)).toBeCloseTo(511, -1); expect(readRig(d)).toMatchObject({ spi: { clock: 11, mosi: 10, miso: 9, select: 8 }, dials: [{ id: "k", kind: "knob", pin: 0, at: "CH0", rising: true }] }); });
  test("the middle leg left out", () => { const { label, doc } = fixed(pi(code, [chip, knob], wiring(...good, ...sides)), "knob-middle"); expect(label).toBe("Wire it to CH0"); expect(rules(doc)).toEqual([]); });
  test("DOUT and DIN swapped", () => { const d = pi(code, [chip, knob], wiring(...good.map((w) => (w.includes("DOUT") ? "m.DOUT pi.GPIO10" : w.includes("DIN") ? "pi.GPIO9 m.DIN" : w)), ...sides, "k.W m.CH0")); expect(coach(d)[0].message).toContain("DOUT belongs on GPIO9 and is on GPIO10"); expect(read(d)).toBe(0); const { doc } = fixed(d, "mcp-wires"); expect(rules(doc)).toEqual([]); expect(read(doc)).toBeCloseTo(511, -1); });
  test("one data wire missing", () => expect(checkCircuit(pi(code, [chip, knob], wiring(...good.filter((w) => !w.includes("CS")), ...sides, "k.W m.CH0")))).toMatchObject([{ rule: "i2c-open", title: "The analog chip still needs its CS wire" }]));
  test.each(["VREF", "AGND"])("no %s", (leg) => { const d = pi(code, [chip, knob], wiring(...good.filter((w) => !w.includes(leg)), ...sides, "k.W m.CH0")), { doc } = fixed(d, "mcp-power"); expect(rules(doc)).toEqual([]); expect(read(doc)).toBeCloseTo(511, -1); });
  test("no power", () => expect(rules(pi(code, [chip, knob], wiring(...good.filter((w) => !w.includes("VDD")), ...sides, "k.W m.CH0")))).toContain("part-unpowered"));
  test("5V on the chip would reach the Pi", () => { const d = pi(code, [chip, knob], wiring(...good.map((w) => w.replace("3V3", "5V")), ...sides, "k.W m.CH0")), f = checkCircuit(d); expect(f.map((x) => x.rule)).toContain("pin-overvolt"); expect(f.find((x) => x.rule === "pin-overvolt")!.pins).toContain("GPIO9"); });
  test("in a breadboard the wrong way round, and turned with one click", () => {
    const bb = part("bb", "breadboard-half", 0, 40), at = (rotation: 0 | 180) => ({ ...part("m", "mcp3008", rotation ? 17 : 10, rotation ? 52 : 49), rotation });
    // Columns 9 to 16: the chip's top row is in row e, and its bottom row in row f.
    const wires = wiring("pi.3V3 bb.a9", "bb.b9 bb.a10", "pi.GND1 bb.a11", "pi.GPIO11 bb.a12", "pi.GPIO9 bb.a13", "pi.GPIO10 bb.a14", "pi.GPIO8 bb.a15", "bb.b11 bb.a16", "k.W bb.j9", ...sides);
    expect(rules(pi(code, [bb, at(0), knob], wires))).toEqual([]);
    const d = pi(code, [bb, at(180), knob], wires), a = coach(d)[0]; expect(a).toMatchObject({ rule: "mcp-power", title: "The analog chip is in the wrong way round" });
    const { label, doc } = fixed(d, "mcp-power"); expect(label).toBe("Turn it for me"); expect(rules(doc)).toEqual([]); expect(read(doc)).toBeCloseTo(511, -1);
  });
});

describe("how much current the pins can give", () => {
  const ROW = [5, 6, 12, 13, 16, 19], lit = (n: number, ohms: number, all = true): ProjectDoc => {
    const ns = ROW.slice(0, n);
    return pi(`from gpiozero import LED\nfrom time import sleep\nleds = [LED(p) for p in (${ns.join(", ")},)]\nwhile True:\n    for l in leds:\n        l.on()\n        sleep(0.01)\n${all ? "" : "        l.off()\n"}`,
      ns.flatMap((p) => [part(`r${p}`, "resistor", 0, 0, { ohms }), part(`l${p}`, "led", 0, 0, { color: "red" })]), wiring(...ns.flatMap((p) => [`pi.GPIO${p} r${p}.1`, `r${p}.2 l${p}.A`, `l${p}.K pi.GND1`])));
  };
  const live = (d: ProjectDoc) => { const s = new Simulation(d); s.advance(500); expect(s.error).toBeNull(); return s.snapshot().findings; };
  test("one pin past 16 mA", () => { const d = pi("from gpiozero import LED\nLED(17).on()", [part("r1", "resistor", 0, 0, { ohms: 100 })], wiring("pi.GPIO17 r1.1", "r1.2 pi.GND1")), f = checkCircuit(d).find((x) => x.rule === "pin-overcurrent")!; expect(f.measured).toContain("16 mA recommended"); expect(checkCircuit(lit(1, 220))).toEqual([]); });
  test("many pins past 50 mA together, only when they are on at the same moment", () => {
    const f = live(lit(6, 120)); expect(f.map((x) => x.rule)).toEqual(["pins-together"]); expect(f[0].measured).toContain("from 6 pins"); expect(f[0].message).toContain("50 mA");
    expect(live(lit(6, 120, false))).toEqual([]); expect(live(lit(6, 470))).toEqual([]); expect(checkCircuit(lit(6, 120))).toEqual([]);
  });
});
