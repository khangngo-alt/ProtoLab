import { describe, expect, test } from "vitest";
import { codePins } from "../src/circuit/codePins";
import { coach } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { BLINK_PYTHON } from "../src/lib/starter";
import { part, picoDoc, wiring } from "./fixtures";

const pins = (code: string) => codePins({ language: "python", content: `from machine import *\nimport machine, time\n${code}` })!;
const sets = (code: string) => { const p = pins(code); return [p.outputs.sort((a, b) => a - b), p.inputs.sort((a, b) => a - b), p.known]; };
test.each<[string, string, number[], number[], boolean]>([
  ["plain", "led = Pin(15, Pin.OUT)\nb = Pin(14, Pin.IN, Pin.PULL_UP)", [15], [14], true],
  ["through the module", "led = machine.Pin(15, machine.Pin.OUT)", [15], [], true],
  ["a constant", "LED = 16\nled = Pin(LED, Pin.OUT)", [16], [], true],
  ["names in quotes", `a = Pin("LED", Pin.OUT)\nb = Pin("GP3", Pin.OUT)`, [3, 25], [], true],
  ["keywords", "a = Pin(id=5, mode=Pin.OUT)", [5], [], true],
  ["a list", "leds = [Pin(n, Pin.OUT) for n in (2, 3, 4)]", [2, 3, 4], [], true],
  ["a range", "leds = [Pin(n, Pin.OUT) for n in range(6, 9)]", [6, 7, 8], [], true],
  ["a loop with pairs", `for name, n in [("a", 2), ("b", 7)]:\n    Pin(n, Pin.OUT).on()`, [2, 7], [], true],
  ["enumerate", "for i, n in enumerate([10, 11]):\n    Pin(n, Pin.OUT)", [10, 11], [], true],
  ["a function's input", "def light(n):\n    return Pin(n, Pin.OUT)\nlight(4)\nlight(5)", [4, 5], [], true],
  ["a table", "PINS = {'red': 3, 'green': 4}\nPin(PINS['red'], Pin.OUT)", [3, 4], [], true],
  ["sums", "BASE = 10\nPin(BASE + 2, Pin.OUT)", [12], [], true],
  ["PWM and ADC", "p = PWM(Pin(15), freq=1000)\na = ADC(Pin(26))\nb = ADC(1)\nled = Pin(9)\nq = PWM(led)", [9, 15], [26, 27], true],
  ["the chip's thermometer is no pin", "t = ADC(4)", [], [], true],
  ["decided while running", "n = int(input())\nPin(n, Pin.OUT)\nPin(3, Pin.OUT)", [3], [], false],
  ["changed as it goes", "n = 2\nn += 1\nPin(n, Pin.OUT)", [], [], false],
  ["a name of its own", "class Pin2:\n    pass\ndef PWM(x):\n    return x\nPWM(3)", [], [], true],
])("finds pins: %s", (_, code, out, ins, known) => expect(sets(code)).toEqual([out, ins, known]));
describe("screens and sensors", () => {
  test("the I2C pins the code picks", () => { expect(pins("i = I2C(0, sda=Pin(8), scl=Pin(9))")).toMatchObject({ bus: [8, 9], i2c: true }); expect(pins("i = I2C(1)").bus).toEqual([6, 7]); expect(pins("i = SoftI2C(scl=Pin(3), sda=Pin(2))").bus).toEqual([2, 3]); });
  test("the addresses it calls", () => expect(pins("from ssd1306 import SSD1306_I2C\nfrom pico_i2c_lcd import I2cLcd\nfrom imu import MPU6050\ni = I2C(0, sda=Pin(4), scl=Pin(5))\no = SSD1306_I2C(128, 64, i)\nADDR = 0x3f\nl = I2cLcd(i, ADDR, 2, 16)\nm = MPU6050(i, 1)").devices).toMatchObject([{ address: 0x3c }, { address: 0x3f }, { address: 0x69 }]));
  test("dht and pulses are inputs", () => expect(sets("import dht\nd = dht.DHT11(Pin(2))\ne = Pin(7, Pin.IN)\ntime_pulse_us(e, 1)")).toEqual([[], [2, 7], true]));
  test("code with a mistake gives nothing", () => expect(codePins({ language: "python", content: "led = Pin(" })).toBeNull());
  test("a program that never ends is read without running it", () => expect(sets("x = x if x else x\nwhile True:\n    Pin(3, Pin.OUT).toggle()")[0]).toEqual([3]));
});

describe("the TA uses them", () => {
  const led = (code: string, pin = "GP15") => picoDoc(code, [part("r", "resistor", 40, 0, { ohms: 220 }), part("led", "led", 50, 0, { color: "red" })], wiring(`pico.${pin} r.1`, "r.2 led.A", "led.K pico.GND1"));
  test("the starter program lights the board's own LED, and one click changes it", () => {
    const [a] = coach(led(BLINK_PYTHON)); expect(a).toMatchObject({ rule: "code-pin" }); expect(a.title).toMatch(/the board's own LED/); expect(a.moves.map((m) => m.label)).toEqual(["Change the code to GP15"]);
    expect(a.moves[0].doc.files[0].content).toContain("Pin(15, Pin.OUT)"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("another pin number offers both ways out", () => { const [a] = coach(led("from machine import Pin\nPin(14, Pin.OUT).on()")); expect(a.moves.map((m) => m.label)).toEqual(["Move the wire to GP14", "Change the code to GP15"]); for (const m of a.moves) expect(coach(m.doc)).toEqual([]); });
  test("I2C wires have to match the code", () => {
    const at = (sda: number, scl: number) => picoDoc(`from machine import Pin, I2C\nfrom ssd1306 import SSD1306_I2C\ni = I2C(0, sda=Pin(${sda}), scl=Pin(${scl}))\no = SSD1306_I2C(128, 64, i)`, [part("o", "oled", 40, 0, { address: "0x3C" })], wiring("pico.3V3 o.VCC", "pico.GND1 o.GND", "o.SDA pico.GP4", "o.SCL pico.GP5"));
    expect(checkCircuit(at(4, 5))).toEqual([]); const [f] = checkCircuit(at(8, 9)); expect(f.rule).toBe("i2c-pins"); expect(f.message).toContain("Your code uses GP8 for SDA and GP9 for SCL");
  });
  test("a wrong address", () => { const d = picoDoc("from machine import Pin, I2C\nfrom ssd1306 import SSD1306_I2C\ni = I2C(0, sda=Pin(4), scl=Pin(5))\no = SSD1306_I2C(128, 64, i)", [part("o", "oled", 40, 0, { address: "0x3D" })], wiring("pico.3V3 o.VCC", "pico.GND1 o.GND", "o.SDA pico.GP4", "o.SCL pico.GP5")); expect(checkCircuit(d).map((f) => f.rule)).toEqual(["i2c-address"]); });
});
