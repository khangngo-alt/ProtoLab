import { describe, expect, test } from "vitest";
import { compile } from "../src/runtime/cpp/compile";

const S = "#include <Servo.h>\n", D = "#include <DHT.h>\n", END = "\nvoid setup(){}\nvoid loop(){}";
test("libraries compile, and their pins are known", () => {
  expect(compile(`${S}Servo arm;\nconst int P = 9;\nvoid setup(){ arm.attach(P); arm.write(90); }\nvoid loop(){ int a = arm.read(); if (arm.attached()) arm.writeMicroseconds(1500); arm.detach(); }`).pins).toEqual({ outputs: [9], inputs: [], known: true });
  expect(compile(`${D}#define DHTPIN 2\n#define DHTTYPE DHT22\nDHT dht(DHTPIN, DHTTYPE);\nvoid setup(){ dht.begin(); }\nvoid loop(){ float t = dht.readTemperature(); float f = dht.readTemperature(true); if (isnan(t) || isnan(dht.readHumidity())) return; }`).pins).toEqual({ outputs: [], inputs: [2], known: true });
  expect(compile("void setup(){ pinMode(7, INPUT); }\nvoid loop(){ long us = pulseIn(7, HIGH, 30000); }").pins.inputs).toEqual([7]);
  expect(() => compile(`${S}Servo a, b;${END}`)).not.toThrow();
});
describe("clear messages", () => {
  test.each([
    [`Servo arm;${END}`, /#include <Servo\.h>/, 1], [`${S}Servo arms[2];${END}`, /array of Servo/, 2], [`${S}void setup(){ Servo a; }\nvoid loop(){}`, /above setup/, 2],
    [`${S}Servo a;\nvoid setup(){ a.Attach(9); }\nvoid loop(){}`, /\.attach\(\)/, 3], [`${S}Servo a;\nvoid setup(){ a.spin(9); }\nvoid loop(){}`, /It has attach, write/, 3],
    [`${S}Servo a;\nvoid setup(){ a.write(); }\nvoid loop(){}`, /needs 1 value/, 3], [`${D}DHT d;${END}`, /needs 2 to 3 values/, 2], [`${S}Servo a;\nvoid go(Servo x){}${END}`, /passed into a function/, 3],
    [`${S}Servo a;\nvoid setup(){ int x = a; }\nvoid loop(){}`, /Expected a number but this is a Servo/, 3], [`#include <NewPing.h>${END}`, /NewPing\.h isn't available.*Servo\.h.*DHT\.h.*and Wire\.h/, 1], [`${S}Servo a = 9;${END}`, /can't set with =|isn't a value/, 2],
  ])("%s", (code, message, line) => {
    let e: { message: string; line: number } | undefined;
    try { compile(code); } catch (x) { e = x as typeof e; }
    expect(e?.message).toMatch(message); expect(e?.line).toBe(line);
  });
});
