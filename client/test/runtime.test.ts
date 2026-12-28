import { describe, expect, test } from "vitest";
import { Simulation } from "../src/runtime/simulation";
import { bareLedDoc, blinkDoc, doc, part, wire } from "./fixtures";

const uno = part("uno", "arduino-uno", 0, 0);
/** Runs setup() with `body` and returns what Serial printed. */
const run = (body: string, globals = "", ms = 2000) => {
  const sim = new Simulation(doc([uno], [], `${globals}\nvoid setup(){ Serial.begin(115200); ${body} }\nvoid loop(){}`));
  sim.advance(ms);
  if (sim.error) throw new Error(`line ${sim.error.line}: ${sim.error.message}`);
  return sim.takeSerial().replace(/\r\n/g, "\n").trimEnd();
};
const errorOf = (code: string, ms = 100) => { const s = new Simulation(doc([uno], [], code)); s.advance(ms); return s.error; };

describe("C++ semantics", () => {
  test.each([
    ["int is 16-bit and wraps", "int x = 32767; x++; Serial.println(x);", "-32768"],
    ["int * int overflows before widening", "long x = 1000 * 60; Serial.println(x);", "-5536"],
    ["an L suffix avoids the overflow", "long x = 1000L * 60; Serial.println(x);", "60000"],
    ["integer division truncates", "Serial.println(-7 / 2);", "-3"],
    ["float division does not", "Serial.println(7 / 2.0);", "3.50"],
    ["modulo keeps the sign", "Serial.println(-7 % 3);", "-1"],
    ["byte wraps at 256", "byte b = 255; b += 2; Serial.println(b);", "1"],
    ["unsigned long subtraction survives rollover", "unsigned long a = 5; unsigned long b = 4294967290UL; Serial.println(a - b);", "11"],
    ["assignment binds looser than ?:", "int b = 0; int a; a = b ? 1 : 2; Serial.println(a);", "2"],
    ["&& short-circuits", "int n = 0; if (false && n++) {} Serial.println(n);", "0"],
    ["& binds looser than ==", "Serial.println((6 & 2) == 2);", "1"],
    ["post vs pre increment", "int i = 1; int a = i++; int b = ++i; Serial.print(a); Serial.print(b);", "13"],
    ["array writes and compound assignment", "int a[3] = {1, 2}; a[2] += 5; a[0]++; Serial.print(a[0]); Serial.print(a[1]); Serial.print(a[2]);", "225"],
    ["for with continue and break", "for (int i = 0; i < 9; i++) { if (i == 1) continue; if (i == 4) break; Serial.print(i); }", "023"],
    ["switch falls through", "switch (2) { case 1: Serial.print(1); case 2: Serial.print(2); case 3: Serial.print(3); break; default: Serial.print(9); }", "23"],
    ["do-while runs once", "int i = 9; do { Serial.print(i); } while (i < 5);", "9"],
    ["char prints as a character", "char c = 'A'; c++; Serial.print(c); Serial.print('A' + 1);", "B66"],
    ["String concatenation", 'String s = "n=" + String(4); s += 2; Serial.print(s); Serial.print(s.length());', "n=424"],
    ["print bases and decimals", "Serial.print(255, HEX); Serial.print(5, BIN); Serial.print(3.14159, 3);", "FF1013.142"],
    ["casts", "Serial.print((int)3.9); Serial.print(int(2.9)); Serial.print((float)1 / 4);", "320.25"],
    ["map and constrain", "Serial.print(map(512, 0, 1023, 0, 255)); Serial.print(' '); Serial.print(constrain(300, 0, 255));", "127 255"],
    ["shadowing", "int x = 1; { int x = 2; Serial.print(x); } Serial.print(x);", "21"],
  ])("%s", (_n, body, out) => expect(run(body)).toBe(out));

  test("functions, recursion, #define, enum, const arrays, static locals", () => {
    expect(run("Serial.print(fact(5)); Serial.print(N); Serial.print(GREEN); Serial.print(p[1]); tick(); tick(); Serial.print(tick());",
      "#define N 7 // seven\nenum S { RED, GREEN = 4 };\nconst int p[] = {8, 9};\nint fact(int n) { return n < 2 ? 1 : n * fact(n - 1); }\nint tick() { static int c = 0; c++; return c; }"))
      .toBe("1207493");
  });
  test("functions can be called before they are defined", () => {
    const s = new Simulation(doc([uno], [], "void setup(){ Serial.begin(9600); hi(); } void loop(){} void hi(){ Serial.print(\"hi\"); }"));
    s.advance(100);
    expect(s.takeSerial()).toBe("hi");
  });
});

describe("errors point at the line", () => {
  test("missing semicolon", () => expect(errorOf("void setup() {\n  int x = 1\n}\nvoid loop(){}")).toMatchObject({ line: 2 }));
  test("undeclared name", () => {
    const e = errorOf("void setup() {\n  ledPin = 3;\n}\nvoid loop(){}")!;
    expect(e.line).toBe(2);
    expect(e.message).toContain("ledPin");
  });
  test("unsupported features are refused, not skipped", () => expect(errorOf("struct P { int x; };\nvoid setup(){}\nvoid loop(){}")!.message).toMatch(/struct/));
  test("unknown library", () => expect(errorOf("#include <Foo.h>\nvoid setup(){}\nvoid loop(){}")).toMatchObject({ line: 1 }));
  test("wrong capitalisation gets a suggestion", () => expect(errorOf("void setup(){ digitalwrite(13, 1); }\nvoid loop(){}")!.message).toContain("digitalWrite"));
  test("array index out of range", () => expect(errorOf("int a[2];\nvoid setup(){\n int i = 5;\n a[i] = 1; }\nvoid loop(){}")).toMatchObject({ line: 4 }));
  test("missing loop()", () => expect(errorOf("void setup(){}")!.message).toContain("loop()"));
});

describe("time", () => {
  test("Blink toggles D13 every second", () => {
    const s = new Simulation(blinkDoc());
    s.advance(500);
    expect(s.snapshot().pins.D13.level).toBe(1);
    expect(s.snapshot().leds.led1.brightness).toBeGreaterThan(0.3);
    s.advance(1000);
    expect(s.snapshot().pins.D13.level).toBe(0);
    expect(s.snapshot().leds.led1.brightness).toBe(0);
  });
  test("an endless loop neither hangs nor stops the clock", () => {
    const s = new Simulation(doc([uno], [], "void setup(){ while(true){} } void loop(){}"));
    s.advance(50);
    expect(s.timeMs).toBeCloseTo(50, 0);
  });
  test("waiting on millis() works", () => expect(run("while (millis() < 300) {} Serial.print(millis() >= 300);")).toBe("1"));
  test("Serial.print blocks at the baud rate once its buffer is full", () => {
    const s = new Simulation(doc([uno], [], 'void setup(){ Serial.begin(9600); } void loop(){ Serial.print("0123456789"); }'));
    s.advance(1000);
    const n = s.takeSerial().length;
    expect(n).toBeGreaterThan(900);
    expect(n).toBeLessThan(1100);
  });
});

describe("code meets circuit", () => {
  test("analogWrite dims in proportion", () => {
    const at = (v: number) => { const s = new Simulation(blinkDoc(220, `void setup(){ pinMode(9, OUTPUT); analogWrite(9, ${v}); } void loop(){}`)); return s; };
    const d = (v: number) => { const s = at(v); s.doc.wires[0] = wire("w1", "uno.D9", "r1.1"); s.updateDoc(s.doc); s.advance(20); return s.snapshot().leds.led1.current; };
    expect(d(128) / d(255)).toBeCloseTo(128 / 255, 1);
  });
  const buttonDoc = (code: string, wires: ReturnType<typeof wire>[]) => doc([uno, part("b", "pushbutton", 40, 0)], wires, code);
  test("INPUT_PULLUP reads HIGH until the button is pressed", () => {
    const s = new Simulation(buttonDoc("void setup(){ pinMode(2, INPUT_PULLUP); pinMode(13, OUTPUT); } void loop(){ digitalWrite(13, digitalRead(2)); }",
      [wire("1", "uno.D2", "b.1a"), wire("2", "b.2a", "uno.GND1")]));
    s.advance(20);
    expect(s.snapshot().pins.D13.level).toBe(1);
    s.interact("b", { pressed: true });
    s.advance(20);
    expect(s.snapshot().pins.D13.level).toBe(0);
  });
  test("a floating INPUT is reported; the pulled-up one is not", () => {
    const f = (mode: string) => { const s = new Simulation(buttonDoc(`void setup(){ pinMode(2, ${mode}); } void loop(){ digitalRead(2); }`, [wire("1", "uno.D2", "b.1a"), wire("2", "b.2a", "uno.GND1")])); s.advance(20); return s.snapshot().findings.map((x) => x.rule); };
    expect(f("INPUT")).toContain("floating-input");
    expect(f("INPUT_PULLUP")).toEqual([]);
  });
  test("driving a pin wired straight to GND HIGH overloads the pin", () => {
    const s = new Simulation(doc([uno], [wire("1", "uno.D8", "uno.GND1")], "void setup(){ pinMode(8, OUTPUT); digitalWrite(8, HIGH); } void loop(){}"));
    s.advance(20);
    expect(s.snapshot().findings.map((x) => x.rule)).toContain("pin-overcurrent");
  });
  test("a bare LED burns out when driven", () => {
    const s = new Simulation(bareLedDoc());
    s.advance(20);
    expect(s.snapshot().leds.led1.burned).toBe(true);
    expect(s.snapshot().leds.led1.brightness).toBe(0);
  });
  test("a short halts the simulation", () => {
    const s = new Simulation(doc([uno], [wire("1", "uno.5V", "uno.GND1")]));
    s.advance(20);
    expect(s.halted).toBe(true);
  });
  test("printing without Serial.begin sends nothing and explains why", () => {
    const s = new Simulation(doc([uno], [], 'void setup(){ Serial.print("x"); } void loop(){}'));
    s.advance(20);
    expect(s.takeSerial()).toBe("");
    expect(s.snapshot().findings.map((x) => x.rule)).toContain("serial-not-started");
  });
});
