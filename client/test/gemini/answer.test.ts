import { describe, expect, test } from "vitest";
import { findCode } from "../../src/gemini/answer";
import { tryCode } from "../../src/gemini/try";
import { speak } from "../../src/lib/starter";
import { TEMPLATES } from "../../src/lib/templates";
import { withCode } from "../../src/ta/chat/prove";
import { boardPart, boardSpec } from "../../src/parts/registry";
import type { Language } from "../../src/parts/types";

const CPP = "const int LED = 13;\n\nvoid setup() {\n  pinMode(LED, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(LED, HIGH);\n  delay(200);\n  digitalWrite(LED, LOW);\n  delay(200);\n}\n", LIB = `#include <Servo.h>\n\nServo arm;\n${CPP}`, HELP = `${CPP}\nvoid beep(int times) {\n  tone(8, 440, 100);\n}\n`;
const PY = "from machine import Pin\nimport time\n\nled = Pin(15, Pin.OUT)\n\nwhile True:\n    led.toggle()\n    time.sleep(0.2)\n", FULL = `# Blink\n# Faster now\n${PY}`;
const f = (tag: string, code: string) => `\`\`\`${tag}\n${code}\`\`\`\n`, indent = (s: string) => s.replace(/^(?=.)/gm, "    ");
const code = (reply: string, langs: Language[] = ["cpp"], showing = langs[0]) => { const r = findCode(reply, langs, showing); return r.kind === "code" ? r.code : r.kind; };
const PYL: Language[] = ["python"], BOTH: Language[] = ["cpp", "python"];
describe("finding C++", () => test.each<[string, string, string]>([
  ["one block", `Sure! Here it is:\n\n${f("cpp", CPP)}\n\nI changed the delay.`, CPP], ["a c++ tag", f("c++", CPP), CPP], ["an Arduino tag", f("Arduino", CPP), CPP], ["no tag", f("", CPP), CPP], ["the wrong tag", f("python", CPP), CPP], ["tildes", `~~~cpp\n${CPP}~~~`, CPP],
  ["a small piece first", `Change this line:\n${f("cpp", "delay(200);\n")}\nThe whole program:\n${f("cpp", CPP)}`, CPP], ["a small piece after", `${f("cpp", CPP)}\nThe important part:\n${f("cpp", "digitalWrite(LED, HIGH);\n")}`, CPP], ["a shell command first", `${f("bash", "arduino-cli lib install Servo\n")}\n${f("cpp", LIB)}`, LIB],
  ["two whole programs", `${f("cpp", CPP)}\nOr with a servo:\n${f("cpp", LIB)}`, LIB], ["a block in a list", `1. Paste this:\n\n${indent(f("cpp", CPP))}\n2. Run`, CPP], ["a quoted reply", f("cpp", CPP).replace(/^/gm, "> "), CPP], ["cut off before the end mark", `Here:\n\`\`\`cpp\n${CPP}`, CPP],
  ["Windows line ends", f("cpp", CPP).replace(/\n/g, "\r\n"), CPP], ["web page spaces", f("cpp", CPP).replace(/ {2}/g, "\u00a0\u00a0"), CPP], ["blank lines inside the marks", f("cpp", `\n\n${CPP}\n\n`), CPP],
  ["only code, no marks", CPP, CPP], ["no marks, words around it", `Here is the updated code for your project:\n\nC++\n${CPP}\nUse code with caution.\n\nWhat I changed\n- The delay is now 200 ms; that makes it faster.\nLet me know if it helps!`, CPP], ["no marks, with libraries", `Of course, here you go.\nArduino\n${LIB}\nHow it works: the servo waits.`, LIB], ["no marks, a function after loop", `Here:\n${HELP}\nEnjoy!`, HELP], ["no marks, a comment on top", `Try this.\n\n// Blinks quickly\n${CPP}\nThat's all.`, `// Blinks quickly\n${CPP}`],
  ["no marks, a list over several lines", `Okay!\nconst int PINS[] = {\n  9,\n  10,\n};\n${CPP}\nDone.`, `const int PINS[] = {\n  9,\n  10,\n};\n${CPP}`], ["curly quotes", f("cpp", CPP.replace("delay(200);", "Serial.print(\u201chi\u201d);")), CPP.replace("delay(200);", 'Serial.print("hi");')], ["braces in text", `Hi\n${CPP.replace("delay(200);", 'Serial.print("}{");')}\nBye now`, CPP.replace("delay(200);", 'Serial.print("}{");')],
])("%s", (_n, reply, want) => expect(code(reply)).toBe(want)));
describe("finding Python", () => test.each<[string, string, string]>([
  ["one block", `Here:\n${f("python", PY)}\nDone.`, PY], ["a py tag", f("py", PY), PY], ["no tag", f("", PY), PY], ["an install command first", `${f("", "pip install gpiozero\n")}${f("python", PY)}`, PY], ["only code", PY, PY], ["no marks, words around it", `Here is your program.\n\nPython\n${PY}\nUse code with caution.\nI made it faster.`, PY], ["comments on top", `Sure:\n\n${FULL}\nThat should do it.`, FULL],
  ["a function and a class", f("python", `${PY}\ndef go():\n    pass\n`), `${PY}\ndef go():\n    pass\n`], ["a long text in quotes", f("python", `import time\nx = """\nhello there.\n"""\nprint(x)\n`), 'import time\nx = """\nhello there.\n"""\nprint(x)\n'],
])("%s", (_n, reply, want) => expect(code(reply, PYL)).toBe(want)));
describe("when there is nothing to use", () => {
  test.each(["", "   ", "Your wiring is fine. The LED needs a resistor.", "I can't help with that.", f("bash", "ls -la\n"), f("", "hello\n"), "Import a library from the menu, then press Run while the board is on."])("nothing in: %s", (t) => { expect(code(t)).toBe("none"); expect(code(t, PYL)).toBe("none"); });
  test("a piece of a program isn't enough", () => { expect(code(f("cpp", "void loop() {\n  delay(1);\n}\n"))).toBe("partial"); expect(code(`Change it to:\n${f("cpp", "digitalWrite(9, HIGH);\n")}`)).toBe("partial"); expect(code(f("python", "while True:\n    led.on()\n"), PYL)).toBe("partial"); });
  test("the other language is spotted", () => { expect(findCode(f("python", PY), ["cpp"], "cpp")).toEqual({ kind: "language", language: "python" }); expect(findCode(f("cpp", CPP), PYL, "python")).toEqual({ kind: "language", language: "cpp" }); });
  test("a board that runs both takes either, and prefers what's showing", () => { expect(findCode(f("python", PY), BOTH, "cpp")).toMatchObject({ language: "python", more: 0 }); const two = f("cpp", CPP) + f("python", FULL + FULL); expect(findCode(two, BOTH, "cpp")).toMatchObject({ language: "cpp", more: 1 }); expect(findCode(two, BOTH, "python")).toMatchObject({ language: "python" }); });
  test("a very long reply is read quickly", () => { const t = `${"Some words about it. ".repeat(20)}\n`.repeat(400), at = performance.now(); expect(code(`${t}${CPP}\n${t}`)).toBe(CPP); expect(code(`${t}${f("cpp", CPP)}${t}`)).toBe(CPP); expect(performance.now() - at).toBeLessThan(500); });
});
test.each(TEMPLATES.flatMap((t) => t.doc().files.map((x) => [`${t.name} ${x.language}`, x.content, x.language] as const)))("%s comes back whole, with or without marks", (_n, content, language) => {
  const want = content.replace(/^\n+|\s+$/g, "") + "\n"; expect(code(`Here you go:\n${f(language, content)}\nBye.`, [language])).toBe(want); expect(code(`Here you go:\n\n${content}\nI hope this helps you.`, [language])).toBe(want); expect(code(content, [language])).toBe(want);
});

describe("trying it out", () => {
  const blink = TEMPLATES.find((t) => t.name === "Blink")!.doc(), go = (c: string, d = blink) => tryCode(withCode(d, c), d);
  test("code that works says what it did", () => { const r = go(CPP); expect(r).toMatchObject({ kind: "runs", warnings: [] }); if (r.kind === "runs") expect(r.did.join(" ")).toMatch(/red LED.* blinks/); });
  test.each([["a missing ;", CPP.replace("OUTPUT);", "OUTPUT)"), /;/], ["an unknown library", `#include <FastLED.h>\n${CPP}`, /FastLED/], ["Wi-Fi", `#include <WiFi.h>\n${CPP}`, /Wi-Fi/], ["a struct", `struct A { int x; };\n${CPP}`, /struct/]])("%s gives the line and the reason", (_n, c, why) => { const r = go(c); expect(r.kind).toBe("error"); if (r.kind === "error") { expect(r.line).toBeGreaterThan(0); expect(r.message).toMatch(why); } });
  test("code on the wrong pin runs, with a new warning", () => { const r = go(CPP.replace("= 13", "= 7")); expect(r.kind).toBe("runs"); if (r.kind === "runs") { expect(r.warnings.length).toBeGreaterThan(0); expect(r.warnings.every((w) => !w.old)).toBe(true); expect(r.warnings.map((w) => w.title + w.message).join()).toMatch(/pin 7/); } });
  test("a warning that was there already is marked as old", () => { const bad = withCode(blink, CPP.replace("= 13", "= 7")), r = tryCode(withCode(blink, CPP.replace("= 13", "= 7").replace(/200/g, "300")), bad); expect(r.kind === "runs" && r.warnings.length > 0 && r.warnings.every((w) => w.old)).toBe(true); });
  test("code that never waits comes to an end here too", () => { const at = performance.now(); go("void setup() { }\nvoid loop() { while (true) { } }"); expect(performance.now() - at).toBeLessThan(12_000); }, 20_000);
  test.each(TEMPLATES.filter((_, i) => i % 3 === 0).map((t) => [t.name, t.doc()] as const))("%s runs without a complaint", (_n, d) => { for (const l of boardSpec(boardPart(d)!.type)!.languages) { const x = speak(d, l), r = tryCode(x, x); expect(r.kind).toBe("runs"); if (r.kind === "runs") expect(r.warnings).toEqual([]); } });
});
