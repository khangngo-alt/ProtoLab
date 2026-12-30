import { describe, expect, test } from "vitest";
import type { Part, Wire } from "@protolab/shared";
import { newProjectDoc } from "../src/lib/starter";
import { lcdText, type LcdView } from "../src/runtime/lcd";
import type { OledView } from "../src/runtime/oled";
import { edges } from "../src/runtime/signals";
import { Simulation } from "../src/runtime/simulation";
import { part, wiring } from "./fixtures";

const start = (code: string, parts: Part[] = [], wires: Wire[] = []) => { const d = newProjectDoc("raspberry-pi-4"), sim = new Simulation({ ...d, files: [{ ...d.files[0], content: code }], parts: [d.parts[0], ...parts], wires }); sim.record(); return sim; };
const go = (code: string, ms = 1000, parts: Part[] = [], wires: Wire[] = []) => { const sim = start(code, parts, wires); sim.advance(ms); expect(sim.error).toBeNull(); return sim; };
const said = (code: string, ms = 1000, parts: Part[] = [], wires: Wire[] = []) => go(code, ms, parts, wires).takeSerial();
const error = (code: string, ms = 1000, parts: Part[] = [], wires: Wire[] = []) => { const sim = start(code, parts, wires); sim.advance(ms); return sim.error?.message ?? "none"; };
const turns = (sim: Simulation, pin: string) => edges(sim.recorder!.pins[pin] ?? [], 1, sim.timeMs * 1000).filter((e) => e.t > 100 && e.v >= 0);
const rules = (sim: Simulation) => sim.snapshot().findings.map((f) => f.rule);
const Z = "from gpiozero import *\nfrom time import sleep\nfrom signal import pause\n", G = "import RPi.GPIO as GPIO\nimport time\nGPIO.setmode(GPIO.BCM)\n";
const button: [Part[], Wire[]] = [[part("b", "pushbutton", 40, 40)], wiring("pi.GPIO4 b.1a", "b.2a pi.GND1")];
const pinIs = (sim: Simulation, n: number) => sim.snapshot().pins[`GPIO${n}`];

describe("ordinary Python", () => {
  test("decimals keep 15 digits, and Python for small boards still keeps 7", () => expect(said("print(1 / 3, 0.1 + 0.2, 100 / 7)")).toBe("0.3333333333333333 0.30000000000000004 14.285714285714286\n"));
  test("time", () => { expect(said("import time\na = time.monotonic()\ntime.sleep(0.5)\nprint(round(time.monotonic() - a, 2), time.time() > 1.7e9, len(time.strftime('%H:%M:%S')))")).toBe("0.5 True 8\n"); });
  test("with closes what it opened, even when something goes wrong or returns early", () => expect(said(`class T:\n    def __enter__(self):\n        print("in"); return 5\n    def __exit__(self, a, b, c): print("out")\nwith T() as x, T(): print(x)\ndef f():\n    with T() as y: return y\nprint(f())\ntry:\n    with T(): 1 / 0\nexcept ZeroDivisionError: print("caught")\nfor i in range(2):\n    with T():\n        if i: break\n        continue`)).toBe("in\nin\n5\nout\nout\nin\nout\n5\nin\nout\ncaught\nin\nout\nin\nout\n"));
  test.each([["from machine import Pin", "MicroPython is for boards like the Pico"], ["import threading", "in the background"], ["import picamera", "camera"], ["import time\ntime.sleep_ms(5)", "MicroPython's"], ["from gpiozero import LEDBoard", "Make one LED"], ["import nonsense", "no library".slice(3)], ["led = LED(17)", "from gpiozero import LED"], ["GPIO.setup(1)", "import RPi.GPIO as GPIO"], ["sleep(1)", "from time import sleep"], ["f = open('x')", "no files"]])("%s", (code, words) => expect(error(code)).toContain(words));
});

describe("gpiozero lights", () => {
  test("on, off, toggle and value", () => expect(said(`${Z}led = LED(17)\nprint(led.value, led.is_lit)\nled.on(); print(led.value, led.is_lit)\nled.toggle(); print(led.value)\nled.value = 1; print(led.is_active, led.pin)`)).toBe("0 False\n1 True\n0\nTrue GPIO17\n"));
  test("blink runs in the background while the program goes on", () => {
    const sim = go(`${Z}led = LED(17)\nled.blink(on_time=0.2, off_time=0.1)\nprint("next")\npause()`, 1000); expect(sim.takeSerial()).toBe("next\n");
    const t = turns(sim, "GPIO17").map((e) => e.t); expect(t.length).toBeGreaterThan(5); expect(t[1] - t[0]).toBeCloseTo(100_000, -2); expect(t[2] - t[1]).toBeCloseTo(200_000, -2);
  });
  test("a set number of blinks, waiting for them", () => { const sim = go(`${Z}import time\nled = LED(17)\na = time.time()\nled.blink(0.1, 0.1, n=3, background=False)\nprint(round(time.time() - a, 2), led.value)\npause()`, 1500); expect(sim.takeSerial()).toBe("0.6 0\n"); expect(turns(sim, "GPIO17").filter((e) => e.v)).toHaveLength(2); });
  test("on() stops a blink", () => { const sim = go(`${Z}led = LED(17)\nled.blink(0.1, 0.1)\nsleep(0.35)\nled.on()\npause()`, 1000); expect(pinIs(sim, 17)).toMatchObject({ level: 1 }); expect(turns(sim, "GPIO17").at(-1)!.t).toBeLessThan(410_000); });
  test("active_high=False turns it round", () => expect(pinIs(go(`${Z}led = LED(17, active_high=False)\npause()`), 17)).toMatchObject({ mode: "output", level: 1 }));
  test("PWMLED sets its brightness, and pulse fades", () => {
    expect(pinIs(go(`${Z}led = PWMLED(17)\nled.value = 0.25\npause()`), 17)).toMatchObject({ duty: 0.25, hz: 100 });
    const sim = start(`${Z}led = PWMLED(17)\nled.pulse()\npause()`), at = (ms: number) => { sim.advance(ms - sim.timeMs); const p = pinIs(sim, 17); return p.duty ?? p.level; };
    expect(at(500)).toBeCloseTo(0.5, 1); expect(at(990)).toBeGreaterThan(0.9); expect(at(1500)).toBeCloseTo(0.5, 1);
  });
  test("RGBLED takes a colour", () => { const sim = go(`${Z}led = RGBLED(17, 27, 22)\nled.color = (1, 0, 0.5)\nprint(led.value)\nled.green = 1\npause()`); expect(sim.takeSerial()).toBe("(1.0, 0.0, 0.5)\n"); expect(pinIs(sim, 27)).toMatchObject({ level: 1 }); expect(pinIs(sim, 22)).toMatchObject({ duty: 0.5 }); });
  test("one device follows another", () => { const sim = start(`${Z}led = LED(17)\nled.source = Button(4)\npause()`, ...button); sim.advance(100); expect(pinIs(sim, 17).level).toBe(0); sim.interact("b", { pressed: true }); sim.advance(50); expect(pinIs(sim, 17).level).toBe(1); });
  test.each([["LED(1)", "GPIO2 to GPIO27"], ["LED(40)", "GPIO2 to GPIO27"], ["LED()", "needs a pin's number"], ["a = LED(17)\nb = LED(17)", "already used by another LED"], ["PWMLED(17).value = 128", "divide it by 255"], ["LED(17).colour", 'no "colour"'], ["l = LED(17)\nl.close()\nl.on()", "was closed"]])("%s", (code, words) => expect(error(Z + code)).toContain(words));
  test("pins by other names", () => expect(said(`${Z}for p in ("GPIO17", "BOARD13", "J8:15"): print(LED(p).pin)`)).toBe("GPIO17\nGPIO27\nGPIO22\n"));
});

describe("gpiozero buttons and events", () => {
  test("is_pressed, with the pull-up it sets by itself", () => { const sim = start(`${Z}b = Button(4)\nwhile True:\n    print(b.is_pressed)\n    sleep(0.1)`, ...button); sim.advance(50); sim.interact("b", { pressed: true }); sim.advance(100); expect(sim.takeSerial()).toBe("False\nTrue\n"); });
  test("when_pressed runs a function, with or without the device", () => {
    const sim = start(`${Z}b = Button(4)\ndef hi(): print("hi")\ndef bye(x): print("bye", x is b)\nb.when_pressed = hi\nb.when_released = bye\npause()`, ...button);
    sim.advance(100); sim.interact("b", { pressed: true }); sim.advance(10); sim.interact("b", { pressed: false }); sim.advance(10); expect(sim.takeSerial()).toBe("hi\nbye True\n");
  });
  test("a device's own method works as the function", () => { const sim = start(`${Z}led = LED(17)\nb = Button(4)\nb.when_pressed = led.toggle\npause()`, ...button); sim.advance(50); for (const level of [1, 0]) { sim.interact("b", { pressed: true }); sim.advance(20); expect(pinIs(sim, 17).level).toBe(level); sim.interact("b", { pressed: false }); sim.advance(20); } });
  test("wait_for_press waits, and gives up when asked", () => { const sim = start(`${Z}b = Button(4)\nprint(b.wait_for_press(timeout=0.2))\nprint(b.wait_for_press())\nprint("go")`, ...button); sim.advance(250); expect(sim.takeSerial()).toBe("False\n"); sim.interact("b", { pressed: true }); sim.advance(10); expect(sim.takeSerial()).toBe("True\ngo\n"); });
  test("when_held fires after a second", () => { const sim = start(`${Z}b = Button(4, hold_time=0.5)\nb.when_held = lambda: print("held")\npause()`, ...button); sim.advance(50); sim.interact("b", { pressed: true }); sim.advance(400); expect(sim.takeSerial()).toBe(""); sim.advance(200); expect(sim.takeSerial()).toBe("held\n"); });
  test("brackets by mistake are explained", () => { const sim = go(`${Z}b = Button(4)\ndef hi(): print("hi")\nb.when_pressed = hi()\npause()`, 100, ...button); expect(rules(sim)).toContain("callback-none"); expect(error(`${Z}b = Button(4)\nb.when_pressed = 5`, 100, ...button)).toContain("without brackets"); });
  test("a motion sensor", () => { const sim = start(`${Z}m = MotionSensor(4)\nm.when_motion = lambda: print("moved")\nm.when_no_motion = lambda: print("still")\npause()`, [part("p", "pir", 40, 40)], wiring("pi.5V p.VCC", "pi.GND1 p.GND", "p.OUT pi.GPIO4")); sim.advance(6000); sim.takeSerial(); sim.interact("p", { wave: true }); sim.advance(4000); expect(sim.takeSerial()).toBe("moved\nstill\n"); });
});

describe("when the program ends", () => {
  test("gpiozero switches off, and the TA says why", () => { const sim = go(`${Z}led = LED(17)\nled.on()\nprint("done")`); expect(pinIs(sim, 17).mode).toBe("input"); expect(rules(sim)).toEqual(["program-ended"]); expect(sim.snapshot().findings[0].message).toContain("pause()"); });
  test("a program that finished its job is fine", () => expect(rules(go(`${Z}led = LED(17)\nled.on()\nsleep(0.1)\nled.off()`))).toEqual([]));
  test("RPi.GPIO leaves the pin on until cleanup()", () => { expect(pinIs(go(`${G}GPIO.setup(17, GPIO.OUT)\nGPIO.output(17, 1)`), 17)).toMatchObject({ mode: "output", level: 1 }); expect(pinIs(go(`${G}GPIO.setup(17, GPIO.OUT)\nGPIO.output(17, 1)\nGPIO.cleanup()`), 17).mode).toBe("input"); });
});

describe("gpiozero moving parts and sensors", () => {
  const arm: [Part[], Wire[]] = [[part("s", "servo", 40, 40)], wiring("pi.5V s.VCC", "pi.GND1 s.GND", "pi.GPIO18 s.SIG")];
  test("a servo by angle, over its whole range", () => {
    for (const [deg, want] of [[0, 0], [90, 90], [180, 180]]) { const sim = go(`${Z}s = AngularServo(18, min_angle=0, max_angle=180, min_pulse_width=0.000544, max_pulse_width=0.0024)\ns.angle = ${deg}\nprint(s.angle)\npause()`, 2000, ...arm); expect(sim.takeSerial()).toBe(`${deg.toFixed(1)}\n`); expect(sim.snapshot().live.s.angle).toBeCloseTo(want, 0); }
    expect(error(`${Z}AngularServo(18).angle = 120`, 50, ...arm)).toContain("max_angle=180"); expect(error(`${Z}Servo(18).value = 90`, 50, ...arm)).toContain("AngularServo");
  });
  test("Servo's own three places", () => { const w = (m: string) => { const p = pinIs(go(`${Z}s = Servo(18)\ns.${m}()\npause()`, 100, ...arm), 18); return (p.duty! / p.hz!) * 1e6; }; expect([w("min"), w("mid"), w("max")].map(Math.round)).toEqual([1000, 1500, 2000]); });
  test("a buzzer beeps, and a TonalBuzzer plays notes", () => {
    expect(turns(go(`${Z}b = Buzzer(17)\nb.beep(0.1, 0.1, n=2)\npause()`), "GPIO17").filter((e) => e.v)).toHaveLength(1); // the first starts with the program
    expect(pinIs(go(`${Z}b = TonalBuzzer(17)\nb.play("C5")\npause()`), 17).hz).toBeCloseTo(523.25, 1); expect(pinIs(go(`${Z}b = TonalBuzzer(17)\nb.play(262.0)\nsleep(0.1)\nb.stop()\npause()`), 17)).toMatchObject({ level: 0 });
    expect(error(`${Z}TonalBuzzer(17).play("C7")`)).toContain("octaves=");
  });
  test("a motor's pins", () => { const sim = go(`${Z}m = Motor(forward=23, backward=24)\nm.forward(0.5)\nprint(m.value)\nsleep(0.1)\nm.reverse()\nprint(m.value)\npause()`); expect(sim.takeSerial()).toBe("0.5\n-0.5\n"); expect(pinIs(sim, 24)).toMatchObject({ duty: 0.5 }); expect(pinIs(sim, 23)).toMatchObject({ level: 0 }); });
  const eye: [Part[], Wire[]] = [[part("e", "hc-sr04", 40, 40), part("r1", "resistor", 60, 40, { ohms: 1000 }), part("r2", "resistor", 80, 40, { ohms: 2000 })], wiring("pi.5V e.VCC", "pi.GND1 e.GND", "pi.GPIO23 e.TRIG", "e.ECHO r1.1", "r1.2 pi.GPIO24", "r1.2 r2.1", "r2.2 pi.GND2")];
  test("distance, in metres and no more than max_distance", () => {
    const sim = start(`${Z}s = DistanceSensor(echo=24, trigger=23)\nwhile True:\n    print(round(s.distance * 100))\n    sleep(1)`, ...eye); sim.interact("e", { cm: 30 }); sim.advance(1000); expect(sim.error).toBeNull(); expect(sim.takeSerial()).toBe("30\n"); sim.interact("e", { cm: 250 }); sim.advance(1200); expect(sim.takeSerial()).toBe("100\n");
  });
  test("when_in_range", () => { const sim = start(`${Z}s = DistanceSensor(24, 23, max_distance=2, threshold_distance=0.2)\ns.when_in_range = lambda: print("near")\ns.when_out_of_range = lambda: print("far")\npause()`, ...eye); sim.advance(1000); sim.interact("e", { cm: 10 }); sim.advance(1000); sim.interact("e", { cm: 100 }); sim.advance(1000); expect(sim.takeSerial()).toBe("near\nfar\n"); });
  test("a sensor that never answers is reported", () => expect(rules(go(`${Z}s = DistanceSensor(24, 23)\nprint(s.distance)`))).toContain("no-echo"));
  const knob = (extra: string[] = []): [Part[], Wire[]] => [[part("m", "mcp3008", 40, 40), part("k", "potentiometer", 60, 40, { ohms: 10_000, turn: 0.5 })], wiring("pi.3V3 m.VDD", "pi.3V3 m.VREF", "pi.GND1 m.AGND", "pi.GND1 m.DGND", "pi.GPIO11 m.CLK", "m.DOUT pi.GPIO9", "pi.GPIO10 m.DIN", "pi.GPIO8 m.CS", "k.W m.CH0", "pi.GND1 k.1", "pi.3V3 k.2", ...extra)];
  test("a knob through the MCP3008", () => {
    const sim = start(`${Z}pot = MCP3008(0)\nled = PWMLED(17)\nled.source = pot\nwhile True:\n    print(pot.raw_value, round(pot.value, 2), round(pot.voltage, 1))\n    sleep(0.1)`, ...knob()); sim.advance(50); expect(sim.error).toBeNull(); expect(sim.takeSerial()).toBe("511 0.5 1.6\n");
    sim.interact("k", { turn: 1 }); sim.advance(100); expect(sim.takeSerial()).toBe("1023 1.0 3.3\n"); expect(pinIs(sim, 17)).toMatchObject({ level: 1 }); expect(rules(sim)).toEqual([]);
  });
  test("a loose channel, a loose wire and a missing chip are each explained", () => {
    expect(rules(go(`${Z}print(MCP3008(3).value)`, 50, ...knob()))).toEqual(["floating-input"]);
    const [parts, wires] = knob(), sim = go(`${Z}print(MCP3008(0).value)`, 50, parts, wires.filter((w) => w.to.pin !== "CS")); expect(sim.takeSerial()).toBe("0.0\n"); expect(rules(sim)).toEqual(["mcp-silent"]);
    expect(rules(go(`${Z}print(MCP3008(0).value)`, 50))).toEqual(["mcp-silent"]);
  });
});

describe("RPi.GPIO", () => {
  test("blinks, by either way of counting", () => { for (const [mode, n] of [["BCM", 17], ["BOARD", 11]]) expect(turns(go(`import RPi.GPIO as GPIO\nimport time\nGPIO.setmode(GPIO.${mode})\nGPIO.setup(${n}, GPIO.OUT)\nwhile True:\n    GPIO.output(${n}, GPIO.HIGH)\n    time.sleep(0.1)\n    GPIO.output(${n}, False)\n    time.sleep(0.1)`), "GPIO17").length).toBeGreaterThan(8); });
  test("lists of pins, and reading outputs back", () => expect(said(`${G}pins = [17, 27]\nGPIO.setup(pins, GPIO.OUT, initial=GPIO.LOW)\nGPIO.output(pins, (1, 0))\nprint(GPIO.input(17), GPIO.input(27), GPIO.getmode() == GPIO.BCM)`)).toBe("1 0 True\n"));
  test("a button, polled and by event", () => {
    const sim = start(`${G}GPIO.setup(4, GPIO.IN, pull_up_down=GPIO.PUD_UP)\ndef hit(c): print("hit", c)\nGPIO.add_event_detect(4, GPIO.FALLING, callback=hit, bouncetime=200)\nprint(GPIO.input(4))\nwhile True: time.sleep(1)`, ...button);
    sim.advance(50); expect(sim.takeSerial()).toBe("1\n"); for (const pressed of [true, false, true]) { sim.interact("b", { pressed }); sim.advance(20); } expect(sim.takeSerial()).toBe("hit 4\n"); expect(sim.error).toBeNull();
  });
  test("wait_for_edge", () => { const sim = start(`${G}GPIO.setup(4, GPIO.IN, pull_up_down=GPIO.PUD_UP)\nprint(GPIO.wait_for_edge(4, GPIO.FALLING, timeout=100))\nprint(GPIO.wait_for_edge(4, GPIO.FALLING))`, ...button); sim.advance(200); expect(sim.takeSerial()).toBe("None\n"); sim.interact("b", { pressed: true }); sim.advance(10); expect(sim.takeSerial()).toBe("4\n"); });
  test("PWM in percent", () => { expect(pinIs(go(`${G}GPIO.setup(17, GPIO.OUT)\np = GPIO.PWM(17, 50)\np.start(10)\np.ChangeDutyCycle(7.5)\ntime.sleep(9)`), 17)).toMatchObject({ duty: 0.075, hz: 50 }); });
  test.each([
    ["import RPi.GPIO as GPIO\nGPIO.setup(17, GPIO.OUT)", "Say how you count the pins first"], [`${G}GPIO.output(17, 1)`, "GPIO.setup(17, GPIO.OUT)"], [`${G}GPIO.input(17)`, "GPIO.setup(17, GPIO.IN"], [`${G}GPIO.setup(40, GPIO.OUT)`, "Position 40 on the header is GPIO21"],
    ["from RPi import GPIO\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(17, GPIO.OUT)", "that is position 11"], ["from RPi import GPIO\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(6, GPIO.OUT)", "position 31"], [`${G}GPIO.setmode(GPIO.BOARD)`, "Pick one"], [`${G}GPIO.setup(17, GPIO.OUT)\nGPIO.PWM(17, 50).start(120)`, "percentage"],
  ])("%j", (code, words) => expect(error(code)).toContain(words));
});

describe("sensors and screens", () => {
  const bus = (id: string) => wiring(`pi.3V3 ${id}.VCC`, `pi.GND1 ${id}.GND`, `pi.GPIO2 ${id}.SDA`, `pi.GPIO3 ${id}.SCL`);
  test("a temperature sensor", () => {
    for (const [kind, want] of [["DHT11", "22 45"], ["DHT22", "22.0 45.0"]]) { const sim = go(`import board, adafruit_dht\nd = adafruit_dht.${kind}(board.D4)\nprint(d.temperature, d.humidity)`, 500, [part("a", "dht", 40, 40, { kind })], wiring("pi.3V3 a.VCC", "pi.GND1 a.GND", "a.DATA pi.GPIO4")); expect(sim.takeSerial()).toBe(`${want}\n`); expect(sim.snapshot().findings.find((f) => f.rule === "library-file")!.message).toContain("pip install adafruit-circuitpython-dht"); }
    expect(said("import board, adafruit_dht\nd = adafruit_dht.DHT11(board.D4)\ntry: print(d.temperature)\nexcept RuntimeError as e: print(e)")).toBe("DHT sensor not found, check wiring\n"); expect(error("import adafruit_dht\nadafruit_dht.DHT11(4)")).toContain("board.D4");
  });
  test("a tilt sensor", () => { const sim = start(`from mpu6050 import mpu6050\ns = mpu6050(0x68)\na = s.get_accel_data()\nprint(round(a["x"], 1), round(a["z"], 1), round(s.get_accel_data(True)["z"], 1), round(s.get_temp()))`, [part("t", "mpu6050", 40, 40)], bus("t")); sim.advance(200); expect(sim.error).toBeNull(); expect(sim.takeSerial()).toBe("0.0 9.8 1.0 24\n"); });
  test("finding addresses with smbus2", () => expect(said(`from smbus2 import SMBus\nwith SMBus(1) as bus:\n    for a in range(8, 120):\n        try:\n            bus.read_byte(a)\n            print(hex(a))\n        except OSError:\n            pass`, 500, [part("t", "mpu6050", 40, 40)], bus("t"))).toBe("0x68\n"));
  const lcd = (sim: Simulation, id: string) => lcdText(sim.snapshot().screens[id] as LcdView);
  test("an LCD over I2C", () => {
    const kit: [Part[], Wire[]] = [[part("l", "lcd-i2c", 40, 40, { address: "0x27", contrast: 0.6 })], wiring("pi.5V l.VCC", "pi.GND1 l.GND", "pi.GPIO2 l.SDA", "pi.GPIO3 l.SCL")];
    const sim = go(`from RPLCD.i2c import CharLCD\nlcd = CharLCD("PCF8574", 0x27, cols=16, rows=2)\nlcd.write_string("Hello\\r\\nWorld")\nlcd.cursor_pos = (1, 10)\nlcd.write_string("5")`, 500, ...kit); expect(lcd(sim, "l")).toBe("Hello\nWorld     5"); expect(rules(sim)).toEqual(["library-file"]);
    expect(lcd(go(`from RPLCD.i2c import CharLCD\nlcd = CharLCD("PCF8574", 0x27, cols=16, rows=2)\nlcd.write_string("sixteen letters!and more")`, 500, ...kit), "l")).toBe("sixteen letters!\nand more"); expect(rules(go(`from RPLCD.i2c import CharLCD\nCharLCD("PCF8574", 0x27)`, 500, ...kit))).toContain("lcd-size");
    expect(error(`from RPLCD.i2c import CharLCD\nCharLCD("PCF8574", 0x3F, cols=16, rows=2)`, 500, ...kit)).toContain("0x3f"); expect(error(`from RPLCD.i2c import CharLCD\nlcd = CharLCD("PCF8574", 0x27, cols=16, rows=2)\nlcd.cursor_pos = (5, 0)`, 500, ...kit)).toContain("row comes first");
  });
  test("an OLED, drawn all at once when the with block ends, and cleared at the end", () => {
    const code = `from luma.core.interface.serial import i2c\nfrom luma.core.render import canvas\nfrom luma.oled.device import ssd1306\nfrom signal import pause\ndevice = ssd1306(i2c(port=1, address=0x3C))\nwith canvas(device) as draw:\n    draw.rectangle(device.bounding_box, outline="white", fill="black")\n    draw.text((30, 20), "Hi", fill="white")\n    draw.ellipse((60, 20, 80, 40), fill="white")\n`, kit: [Part[], Wire[]] = [[part("o", "oled", 40, 40, { address: "0x3C" })], bus("o")];
    const dots = (sim: Simulation) => { const { bits } = sim.snapshot().screens.o as OledView, on = (x: number, y: number) => (bits[x + (y >> 3) * 128] >> (y & 7)) & 1; return { corner: on(0, 0), edge: on(127, 63), inside: on(5, 5), ball: on(70, 30), all: bits.reduce((n, b) => n + b, 0) }; };
    expect(dots(go(`${code}pause()`, 800, ...kit))).toMatchObject({ corner: 1, edge: 1, inside: 0, ball: 1 }); expect(dots(go(code, 800, ...kit)).all).toBe(0);
    expect(error(code, 500)).toContain("GPIO2");
  });
});
