import { describe, expect, test } from "vitest";
import type { Part, Wire } from "@protolab/shared";
import { lcdText, type LcdView } from "../src/runtime/lcd";
import type { OledView } from "../src/runtime/oled";
import { edges } from "../src/runtime/signals";
import { Simulation } from "../src/runtime/simulation";
import { part, picoDoc, wiring } from "./fixtures";

const start = (code: string, parts: Part[] = [], wires: Wire[] = []) => { const sim = new Simulation(picoDoc(code, parts, wires)); sim.record(); return sim; };
const go = (code: string, ms = 1000, parts: Part[] = [], wires: Wire[] = []) => { const sim = start(code, parts, wires); sim.advance(ms); expect(sim.error).toBeNull(); return sim; };
/** What a program prints. */
const said = (code: string, ms = 1000, parts: Part[] = [], wires: Wire[] = []) => go(code, ms, parts, wires).takeSerial();
const error = (code: string, ms = 1000, parts: Part[] = [], wires: Wire[] = []) => { const sim = start(code, parts, wires); sim.advance(ms); return sim.error?.message; };
/** Moments a pin changed, in microseconds. */
const turns = (sim: Simulation, pin: string, from = 0, to = sim.timeMs * 1000) => edges(sim.recorder!.pins[pin] ?? [], from, to);
const rules = (sim: Simulation) => sim.snapshot().findings.map((f) => f.rule);
const PIN = "from machine import Pin\nimport time\n";
const ledOn = (gp: string): [Part[], Wire[]] => [[part("r", "resistor", 40, 0, { ohms: 220 }), part("led", "led", 50, 0, { color: "red" })], wiring(`pico.${gp} r.1`, "r.2 led.A", "led.K pico.GND1")];

describe("Pin", () => {
  test("blinks an LED at the right times", () => {
    const sim = go(`${PIN}led = Pin(15, Pin.OUT)\nwhile True:\n    led.toggle()\n    time.sleep(0.25)`, 1200, ...ledOn("GP15"));
    const t = turns(sim, "GP15").filter((e) => e.t > 0).map((e) => e.t);
    for (let i = 1; i < 4; i++) expect(t[i] - t[i - 1]).toBeCloseTo(250_000, -2);
    expect(sim.snapshot().leds.led.current).toBeGreaterThan(0.004);
  });
  test("the light on the board, by either name", () => { for (const n of ['"LED"', "25"]) expect(go(`${PIN}Pin(${n}, Pin.OUT).on()`).snapshot().pins.GP25).toMatchObject({ mode: "output", level: 1 }); });
  test("ways to set and read", () => expect(said(`${PIN}p = Pin(2, Pin.OUT, value=1)\nprint(p.value(), p())\np.off(); print(p.value())\np(1); print(p()); p.low(); p.high(); print(p.value(), p)`)).toBe("1 1\n0\n1\n1 Pin(GPIO2, mode=OUT)\n"));
  test("a button with a pull-up, and one with a pull-down", () => {
    const sim = go(`${PIN}a = Pin(14, Pin.IN, Pin.PULL_UP)\nb = Pin(13, Pin.IN, Pin.PULL_DOWN)\nwhile True:\n    print(a.value(), b.value())\n    time.sleep_ms(100)`, 50, [part("b1", "pushbutton", 40, 0), part("b2", "pushbutton", 50, 0)], wiring("pico.GP14 b1.1a", "b1.2a pico.GND1", "pico.GP13 b2.1a", "b2.2a pico.3V3"));
    expect(sim.takeSerial()).toBe("1 0\n");
    sim.interact("b1", { pressed: true }); sim.interact("b2", { pressed: true }); sim.advance(100);
    expect(sim.takeSerial()).toBe("0 1\n");
  });
  test("reading a loose pin is reported", () => { const sim = go(`${PIN}print(Pin(3, Pin.IN).value() in (0, 1))`); expect(rules(sim)).toEqual(["floating-input"]); expect(sim.snapshot().findings[0].message).toContain("Pin(3, Pin.IN, Pin.PULL_UP)"); });
  test("setting a pin that isn't an output does nothing, and says why", () => { const sim = go(`${PIN}Pin(15).on()`, 100, ...ledOn("GP15")); expect(sim.snapshot().leds.led.brightness).toBe(0); expect(rules(sim)).toContain("not-output"); });
  test.each([["Pin(23, Pin.OUT)", "no pin 23"], ["Pin(40)", "no pin 40"], ['Pin("D13")', 'no pin called "D13"'], ["Pin()", "also needs id"]])("%s", (code, words) => expect(error(PIN + code)).toContain(words));
});

describe("interrupts and timers", () => {
  const press: [Part[], Wire[]] = [[part("b", "pushbutton", 40, 0)], wiring("pico.GP14 b.1a", "b.2a pico.GND1")];
  test("a button runs a function while the program sleeps, and the sleep still ends on time", () => {
    const sim = start(`${PIN}n = 0\ndef hit(p):\n    global n\n    n += 1\n    print("hit", n, p is b)\nb = Pin(14, Pin.IN, Pin.PULL_UP)\nb.irq(handler=hit, trigger=Pin.IRQ_FALLING)\ntime.sleep(1)\nprint("done", time.ticks_ms() // 10)`, ...press);
    sim.advance(300); sim.interact("b", { pressed: true }); sim.advance(5); expect(sim.takeSerial()).toBe("hit 1 True\n");
    sim.interact("b", { pressed: false }); sim.advance(100); expect(sim.takeSerial()).toBe("");
    sim.interact("b", { pressed: true }); sim.advance(800); expect(sim.takeSerial()).toBe("hit 2 True\ndone 100\n"); expect(sim.error).toBeNull();
  });
  test("both edges, and turning it off", () => {
    const sim = start(`${PIN}b = Pin(14, Pin.IN, Pin.PULL_UP)\nb.irq(lambda p: print(p.value()))\ntime.sleep(1)\nb.irq(None)\ntime.sleep(9)`, ...press);
    for (const pressed of [true, false, true]) { sim.advance(100); sim.interact("b", { pressed }); }
    sim.advance(10); expect(sim.takeSerial()).toBe("0\n1\n0\n"); sim.advance(1000); sim.interact("b", { pressed: false }); sim.advance(100); expect(sim.takeSerial()).toBe("");
  });
  test("a pin one part of the code switches is heard by another", () => expect(said(`${PIN}o = Pin(2, Pin.OUT)\ni = Pin(3, Pin.IN)\ni.irq(lambda p: print("up"), Pin.IRQ_RISING)\nfor _ in range(3):\n    o.on(); time.sleep_ms(1); o.off(); time.sleep_ms(1)`, 100, [], wiring("pico.GP2 pico.GP3"))).toBe("up\nup\nup\n"));
  test("a repeating timer keeps time, and a one-shot runs once", () => {
    const sim = go(`from machine import Pin, Timer\nled = Pin(15, Pin.OUT)\nt = Timer(period=100, mode=Timer.PERIODIC, callback=lambda t: led.toggle())\nTimer(-1).init(mode=Timer.ONE_SHOT, period=250, callback=lambda t: print("once"))`, 1050, ...ledOn("GP15"));
    expect(sim.takeSerial()).toBe("once\n");
    const t = turns(sim, "GP15").filter((e) => e.t > 0); expect(t).toHaveLength(10); expect(t[9].t - t[0].t).toBeCloseTo(900_000, -2);
  });
  test("a timer by freq, stopped", () => expect(said("from machine import Timer\nimport time\nt = Timer()\nt.init(freq=10, callback=lambda t: print('x'))\ntime.sleep(0.35)\nt.deinit()", 1000)).toBe("x\nx\nx\n"));
  test("an error inside one is reported with its line", () => { const sim = start("from machine import Timer\ndef f(t):\n    1 / 0\nTimer(period=10, callback=f)"); sim.advance(100); expect(sim.error).toEqual({ line: 3, message: "ZeroDivisionError: This divides by zero" }); });
  test("calling instead of naming a function is explained", () => expect(error("from machine import Timer\ndef f(): pass\nTimer(period=10, callback=f())")).toContain("without brackets"));
  test("a flood of interrupts can't freeze it", () => { const at = performance.now(); go("from machine import Timer\nt = Timer(freq=10000, callback=lambda t: None)\nwhile True: pass", 1000); expect(performance.now() - at).toBeLessThan(4000); });
});

describe("PWM", () => {
  test("frequency and duty, measured on the pin", () => {
    const sim = go("from machine import Pin, PWM\np = PWM(Pin(15))\np.freq(1000)\np.duty_u16(16384)\nprint(p.freq(), p.duty_u16())", 100, ...ledOn("GP15"));
    expect(sim.takeSerial()).toBe("1000 16384\n");
    const e = turns(sim, "GP15", 50_000, 60_000), up = e.filter((x) => x.v === 1).map((x) => x.t), down = e.filter((x) => x.v === 0).map((x) => x.t);
    expect(up[2] - up[1]).toBeCloseTo(1000, 3); expect(down.find((t) => t > up[1])! - up[1]).toBeCloseTo(250, 0);
    expect(sim.snapshot().leds.led.current * 1000).toBeCloseTo((0.25 * (3.3 - 1.8)) / 0.25, -1);
  });
  test("full and zero duty are steady", () => { for (const [d, level] of [[65535, 1], [0, 0]]) expect(go(`from machine import Pin, PWM\nPWM(Pin(15), freq=500, duty_u16=${d})`).snapshot().pins.GP15).toEqual({ mode: "output", level }); });
  test("a servo goes where the pulse says", () => {
    for (const [ns, angle] of [[1_472_000, 90], [544_000, 0], [2_400_000, 180]]) {
      const sim = go(`from machine import Pin, PWM\ns = PWM(Pin(16), freq=50)\ns.duty_ns(${ns})`, 1500, [part("s", "servo", 40, 0)], wiring("pico.VBUS s.VCC", "pico.GND1 s.GND", "pico.GP16 s.SIG"));
      expect(sim.snapshot().live.s.angle).toBeCloseTo(angle, 0);
    }
  });
  test("a buzzer plays the note", () => expect(go("from machine import Pin, PWM\nPWM(Pin(15), freq=440, duty_u16=32768)", 500, [part("z", "buzzer-passive", 40, 0)], wiring("pico.GP15 z.P", "z.N pico.GND1")).snapshot().sounds).toEqual({ z: 440 }));
  test("neighbours share a frequency, with a warning, but not a duty", () => {
    const sim = go("from machine import Pin, PWM\na = PWM(Pin(14), freq=1000, duty_u16=30000)\nb = PWM(Pin(15), freq=50, duty_u16=5000)\nprint(a.freq(), a.duty_u16())");
    expect(sim.takeSerial()).toBe("50 30000\n"); expect(rules(sim)).toEqual(["pwm-shared"]);
    expect(rules(go("from machine import Pin, PWM\na = PWM(Pin(14), freq=50)\nb = PWM(Pin(16), freq=1000)\nPWM(Pin(15), freq=50)"))).toEqual([]);
  });
  test.each([["PWM(Pin(1)).freq(0)", "duty_u16(0)"], ["PWM(Pin(1), frequency=5)", "no input called"], ["PWM(Pin(1), freq=50).duty_u16(1.5)", "whole number"]])("%s", (code, words) => expect(error(`from machine import Pin, PWM\n${code}`)).toContain(words));
});

describe("ADC", () => {
  const knob: [Part[], Wire[]] = [[part("k", "potentiometer", 40, 0, { ohms: 10_000 })], wiring("pico.3V3 k.1", "k.W pico.GP26", "k.2 pico.GND1")];
  test("follows a knob from end to end", () => {
    const sim = start(`from machine import ADC, Pin\nimport time\nk = ADC(Pin(26))\nwhile True:\n    print(k.read_u16())\n    time.sleep(0.1)`, ...knob), got: number[] = [];
    for (const turn of [0, 0.5, 1]) { sim.interact("k", { turn }); sim.advance(100); got.push(Number(sim.takeSerial().trim().split("\n").at(-1))); }
    got.sort((a, b) => a - b); expect(got[0]).toBeLessThan(200); expect(got[1]).toBeGreaterThan(32_000); expect(got[1]).toBeLessThan(33_500); expect(got[2]).toBeGreaterThan(65_300);
  });
  test("ADC(0) is GP26, and only three pins measure", () => { expect(said("from machine import ADC\nprint(ADC(0).read_u16() > 60000)", 100, [], wiring("pico.3V3 pico.GP26"))).toBe("True\n"); expect(error("from machine import ADC, Pin\nADC(Pin(15))")).toContain("Only GP26, GP27 and GP28"); });
  test("the chip's own thermometer", () => expect(Number(said("from machine import ADC\nv = ADC(4).read_u16() * 3.3 / 65535\nprint(27 - (v - 0.706) / 0.001721)"))).toBeCloseTo(25, 0));
});

describe("time", () => {
  test("sleep and ticks agree", () => expect(said("import time\na = time.ticks_ms()\ntime.sleep(0.5)\ntime.sleep_ms(20)\ntime.sleep_us(500)\nprint(time.ticks_diff(time.ticks_ms(), a))\nprint(time.ticks_diff(5, 2**30 - 5), time.ticks_add(2**30 - 1, 3))")).toMatch(/^52[01]\n10 2\n$/));
  test("it says how to fix sleep without time.", () => expect(error("import time\nsleep(1)")).toContain("time.sleep(...)"));
});

describe("distance sensor", () => {
  const CODE = `${PIN}from machine import time_pulse_us\ntrig = Pin(3, Pin.OUT)\necho = Pin(2, Pin.IN)\ndef cm():\n    trig.off(); time.sleep_us(2)\n    trig.on(); time.sleep_us(10); trig.off()\n    us = time_pulse_us(echo, 1, 30000)\n    return us / 58 if us > 0 else None\nwhile True:\n    print(cm())\n    time.sleep(0.2)`;
  // 1 kΩ over 2 kΩ keeps the 5V echo within what the pin can take.
  const parts = [part("s", "hc-sr04", 40, 0), part("r1", "resistor", 60, 0, { ohms: 1000 }), part("r2", "resistor", 70, 0, { ohms: 2000 })], wires = wiring("pico.VBUS s.VCC", "pico.GND1 s.GND", "pico.GP3 s.TRIG", "s.ECHO r1.1", "r1.2 pico.GP2", "r1.2 r2.1", "r2.2 pico.GND1");
  test("measures through a voltage divider", () => {
    const sim = start(CODE, parts, wires);
    for (const cm of [10, 120, 300]) { sim.interact("s", { cm }); sim.advance(420); const v = Number(sim.takeSerial().trim().split("\n").at(-1)); expect(Math.abs(v - cm)).toBeLessThan(cm * 0.02 + 0.5); }
  });
  test("gives None when nothing answers", () => { const sim = start(CODE, parts, wires); sim.interact("s", { cm: 500 }); sim.advance(200); expect(sim.takeSerial()).toBe("None\n"); });
  test("tells no start from no end", () => expect(said(`${PIN}from machine import time_pulse_us\np = Pin(2, Pin.IN, Pin.PULL_UP)\nprint(time_pulse_us(p, 0, 1000), time_pulse_us(p, 1, 1000))`)).toBe("-2 -1\n"));
});

describe("dht", () => {
  const code = (kind: string) => `import dht, time\nfrom machine import Pin\ns = dht.${kind}(Pin(15))\nwhile True:\n    s.measure()\n    print(s.temperature(), s.humidity())\n    time.sleep(2)`;
  const wires = wiring("pico.3V3 d.VCC", "pico.GP15 d.DATA", "pico.GND1 d.GND");
  test("reads both kinds", () => {
    for (const [kind, want] of [["DHT11", "27 60\n"], ["DHT22", "27.0 60.0\n"]]) { const sim = start(code(kind), [part("d", "dht", 40, 0, { kind })], wires); sim.interact("d", { temp: 27, humid: 60 }); sim.advance(1500); expect(sim.error).toBeNull(); expect(sim.takeSerial()).toBe(want); }
  });
  test("nothing there is an OSError the program can catch", () => { expect(error(code("DHT11"))).toContain("The DHT11 on GP15 didn't answer"); expect(said("import dht\nfrom machine import Pin\ntry:\n    dht.DHT11(Pin(15)).measure()\nexcept OSError as e:\n    print(e)")).toBe("[Errno 110] ETIMEDOUT\n"); });
  test("the wrong kind is noticed", () => expect(rules(go(code("DHT22"), 500, [part("d", "dht", 40, 0, { kind: "DHT11" })], wires))).toContain("dht-type"));
});

describe("I2C", () => {
  const BUS = "from machine import Pin, I2C\ni2c = I2C(0, sda=Pin(4), scl=Pin(5), freq=400000)\n", oled = [part("o", "oled", 40, 0, { address: "0x3C" })], oledWires = wiring("pico.3V3 o.VCC", "pico.GND1 o.GND", "pico.GP4 o.SDA", "pico.GP5 o.SCL");
  test("scan finds what is wired", () => { expect(said(`${BUS}print(i2c.scan(), [hex(a) for a in i2c.scan()])`, 200, oled, oledWires)).toBe("[60] ['0x3c']\n"); expect(said(`${BUS}print(i2c.scan())`)).toBe("[]\n"); });
  test("the other block, on its own pins", () => expect(said("from machine import Pin, I2C\nprint(I2C(1, sda=Pin(6), scl=Pin(7)).scan())", 200, oled, wiring("pico.3V3 o.VCC", "pico.GND1 o.GND", "pico.GP6 o.SDA", "pico.GP7 o.SCL"))).toBe("[60]\n"));
  test.each([["I2C(0, sda=Pin(6), scl=Pin(7))", "It works with I2C(1)"], ["I2C(0, sda=Pin(5), scl=Pin(4))", "swap sda and scl"], ["I2C(2)", "two I2C blocks"], ["SoftI2C()", "both wires"]])("%s", (code, words) => expect(error(`from machine import Pin, I2C, SoftI2C\n${code}`)).toContain(words));
  test("a graphic screen shows text and shapes", () => {
    const sim = go(`${BUS}from ssd1306 import SSD1306_I2C\no = SSD1306_I2C(128, 64, i2c)\no.fill(0)\no.text("I", 0, 0)\no.fill_rect(100, 50, 4, 4, 1)\no.pixel(127, 63, 1)\nprint(o.pixel(127, 63), o.pixel(126, 63))\no.show()`, 300, oled, oledWires), v = sim.snapshot().screens.o as OledView;
    const dot = (x: number, y: number) => (v.bits[x + (y >> 3) * 128] >> (y & 7)) & 1;
    expect(sim.takeSerial()).toBe("1 0\n"); expect(v.on).toBe(true); expect([dot(100, 50), dot(103, 53), dot(104, 53), dot(127, 63), dot(3, 3)]).toEqual([1, 1, 0, 1, 1]);
    expect(rules(sim)).toEqual(["library-file"]);
  });
  test("forgetting show() is noticed", () => { const sim = go(`${BUS}from ssd1306 import SSD1306_I2C\nimport time\no = SSD1306_I2C(128, 64, i2c)\no.text("hi", 0, 0)\ntime.sleep(5)`, 4000, oled, oledWires); expect(rules(sim)).toContain("oled-not-sent"); expect(sim.snapshot().findings.find((f) => f.rule === "oled-not-sent")!.message).toContain("oled.show()"); });
  test("a missing screen stops with an explanation", () => expect(error(`${BUS}from ssd1306 import SSD1306_I2C\nSSD1306_I2C(128, 64, i2c)`)).toContain("Nothing answered at address 0x3c"));
  test("a character screen", () => {
    const sim = go(`${BUS}from pico_i2c_lcd import I2cLcd\nl = I2cLcd(i2c, 0x27, 2, 16)\nl.putstr("Hello\\nPico")\nl.move_to(10, 1)\nl.putstr(str(42))`, 500, [part("l", "lcd-i2c", 40, 0, { address: "0x27" }), ...["r1", "r2"].map((r, i) => part(r, "resistor", 60 + i * 9, 0, { ohms: 10_000 }))], wiring("pico.VBUS l.VCC", "pico.GND1 l.GND", "pico.GP4 l.SDA", "pico.GP5 l.SCL", "l.SDA r1.1", "r1.2 pico.GND1", "l.SCL r2.1", "r2.2 pico.GND1"));
    expect(lcdText(sim.snapshot().screens.l as LcdView)).toBe("Hello\nPico      42"); expect((sim.snapshot().screens.l as LcdView).light).toBe(1);
  });
  test("a character screen wired pin by pin", () => {
    const sim = go('from machine import Pin\nfrom gpio_lcd import GpioLcd\nl = GpioLcd(rs_pin=Pin(16), enable_pin=Pin(17), d4_pin=Pin(18), d5_pin=Pin(19), d6_pin=Pin(20), d7_pin=Pin(21))\nl.putstr("Classic")', 500, [part("l", "lcd-1602", 40, 0)], wiring("pico.VBUS l.VDD", "pico.GND1 l.VSS", "l.VSS l.RW", "l.VSS l.V0", "pico.GP16 l.RS", "pico.GP17 l.E", "pico.GP18 l.D4", "pico.GP19 l.D5", "pico.GP20 l.D6", "pico.GP21 l.D7"));
    expect(lcdText(sim.snapshot().screens.l as LcdView)).toBe("Classic\n");
  });
  test("the tilt sensor, by library and by registers", () => {
    const wires = wiring("pico.3V3 m.VCC", "pico.GND1 m.GND", "pico.GP4 m.SDA", "pico.GP5 m.SCL");
    const sim = start(`${BUS}from imu import MPU6050\nm = MPU6050(i2c)\nprint(round(m.accel.x, 2), round(m.accel.z, 2), round(m.temperature))\nb = i2c.readfrom_mem(0x68, 0x3B, 2)\nx = b[0] << 8 | b[1]\nprint(x if x < 32768 else x - 65536)`, [part("m", "mpu6050", 40, 0)], wires);
    sim.interact("m", { tiltX: 30, tiltY: 0 }); sim.advance(200);
    expect(sim.error).toBeNull(); const [a, b] = sim.takeSerial().split("\n"); expect(a).toMatch(/^0\.5 0\.87 2\d$/); expect(Number(b)).toBeCloseTo(8192, -2);
  });
  test("messages go out at the chosen speed", () => { const sim = go(`${BUS}i2c.writeto(0x3C, b"\\x00\\xae")`, 100, oled, oledWires), e = sim.recorder!.pins.GP4.find((x) => x.k === "i2c")!; expect(e).toMatchObject({ bytes: [0x78, 0, 0xae], heard: true }); expect((e as { end: number }).end - e.t).toBeCloseTo(29 * 2.5, 5); });
});

describe("talking to the computer", () => {
  test("print and input", () => { const sim = start('name = input("Name? ")\nprint("Hi", name)'); sim.advance(100); expect(sim.takeSerial()).toBe("Name? "); sim.sendSerial("Ada\n"); sim.advance(100); expect(sim.takeSerial()).toBe("Hi Ada\n"); });
  test("checking for typing without waiting", () => { const sim = start("import sys, select, time\np = select.poll()\np.register(sys.stdin, select.POLLIN)\nwhile True:\n    if p.poll(0): print('got', sys.stdin.read(1))\n    time.sleep(0.1)"); sim.advance(200); expect(sim.takeSerial()).toBe(""); sim.sendSerial("ab"); sim.advance(300); expect(sim.takeSerial()).toBe("got a\ngot b\n"); });
  test("printing without end can't freeze it", () => { const at = performance.now(); go("while True: print('x')", 1000); expect(performance.now() - at).toBeLessThan(3000); });
  test("when the program ends, its pins stay as they are", () => expect(go(`${PIN}Pin(15, Pin.OUT).on()\nprint("end")`, 500, ...ledOn("GP15")).snapshot().leds.led.brightness).toBeGreaterThan(0.5));
  test("random stays in range", () => expect(said("import random\nprint(all(1 <= random.randint(1, 6) <= 6 for _ in range(200)), len(set(random.randint(1, 6) for _ in range(200))), 0 <= random.random() < 1, random.choice([7]), random.randrange(0, 10, 5) in (0, 5))")).toBe("True 6 True 7 True\n"));
  test.each([["import network", "Wi-Fi"], ["import RPi.GPIO as GPIO", "Raspberry Pi computer"], ["import numpy", "doesn't have a library"], ["from machine import pin", 'Did you mean "Pin"']])("%s", (code, words) => expect(error(code)).toContain(words));
  test("the same program gives the same run", () => { const c = `${PIN}import random\nfor _ in range(5): print(random.random(), Pin(3).value())`; expect(said(c)).toBe(said(c)); });
});
