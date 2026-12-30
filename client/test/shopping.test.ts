import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { shoppingList, toCsv } from "../src/lib/shopping";
import { TEMPLATES } from "../src/lib/templates";
import { CATALOG, priceOf, range } from "../src/parts/catalog";
import { PARTS } from "../src/parts/registry";
import { doc, part } from "./fixtures";

const list = (...parts: ProjectDoc["parts"]) => shoppingList(doc(parts, []));
const names = (...parts: ProjectDoc["parts"]) => list(...parts).lines.map((l) => `${l.count} ${l.name}`);

describe("the catalog", () => {
  test.each(PARTS.map((p) => p.type))("%s has a sensible price and something to search for", (type) => {
    const { low, high } = priceOf(type, {});
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThanOrEqual(low);
    expect(CATALOG[type].partNumber).toBeTruthy();
  });
  test("has nothing left over from parts that are gone", () => expect(Object.keys(CATALOG).filter((t) => !PARTS.some((p) => p.type === t))).toEqual([]));
  test("a DHT22 costs more than a DHT11", () => expect(priceOf("dht", { kind: "DHT22" }).low).toBeGreaterThan(priceOf("dht", { kind: "DHT11" }).low));
});

describe("writing a price", () => {
  test.each([[10, 28, "$10-28"], [0.04, 0.1, "$0.04-0.10"], [1.3, 6.4, "$1.30-6.40"], [5, 5, "$5"], [3.6, 5, "$3.60-5.00"]])("%d to %d is %s", (low, high, text) => expect(range({ low, high })).toBe(text));
});

describe("the shopping list", () => {
  test("is empty for an empty bench", () => expect(list()).toEqual({ lines: [], total: { low: 0, high: 0 } }));
  test("groups the same part and value, and keeps other values apart", () => expect(names(
    part("a", "resistor", 0, 0, { ohms: 220 }), part("b", "resistor", 9, 0, { ohms: 10_000 }), part("c", "resistor", 18, 0, { ohms: 220 }),
  )).toEqual(["2 Resistor, 220 Ω", "1 Resistor, 10 kΩ"]));
  test("keeps colours, sensor types and capacitors apart", () => expect(names(
    part("a", "led", 0, 0, { color: "red" }), part("b", "led", 0, 0, { color: "blue" }), part("c", "dht", 0, 0, { kind: "DHT11" }), part("d", "dht", 0, 0, { kind: "DHT22" }),
    part("e", "capacitor", 0, 0, { uf: 100, kind: "electrolytic", volts: 16 }), part("f", "capacitor", 0, 0, { uf: 0.1, kind: "ceramic", volts: 50 }),
  )).toEqual(["1 LED, red", "1 LED, blue", "1 Temperature sensor (DHT11/22), DHT11", "1 Temperature sensor (DHT11/22), DHT22", "1 Capacitor, 100 µF 16 V electrolytic", "1 Capacitor, 0.1 µF 50 V ceramic"]));
  test("how a knob is turned or a switch is set makes no difference", () => expect(names(
    part("a", "potentiometer", 0, 0, { ohms: 10_000, turn: 0.1 }), part("b", "potentiometer", 0, 0, { ohms: 10_000, turn: 0.9 }), part("c", "slide-switch", 0, 0, { side: 0 }), part("d", "slide-switch", 0, 0, { side: 1 }),
  )).toEqual(["2 Potentiometer, 10 kΩ", "2 Slide switch"]));
  test("puts the board first, wherever it was added", () => expect(names(part("a", "led", 0, 0, { color: "red" }), part("u", "arduino-uno", 0, 0))[0]).toMatch(/Arduino Uno/));
  test("multiplies and adds up without rounding errors", () => {
    const { lines, total } = list(...Array.from({ length: 3 }, (_, i) => part(`r${i}`, "resistor", 0, 0, { ohms: 220 })), part("l", "led", 0, 0, { color: "red" }));
    const r = CATALOG.resistor, l = CATALOG.led;
    expect(lines[0].sum).toEqual({ low: 0.12, high: 0.3 });
    expect(total).toEqual({ low: Number((r.low * 3 + l.low).toFixed(3)), high: Number((r.high * 3 + l.high).toFixed(3)) });
  });
  test("copes with odd settings from an imported project", () => expect(names(part("a", "resistor", 0, 0, { ohms: "=1+1" }), part("b", "led", 0, 0, { color: "=HYPERLINK(1)" }), part("c", "gone", 0, 0))).toEqual(["1 Resistor, 220 Ω", "1 LED, red"]));
  test.each(TEMPLATES.map((t) => [t.name, t.doc()] as const))("counts every part of %s", (_, d) => expect(shoppingList(d).lines.reduce((n, l) => n + l.count, 0)).toBe(d.parts.length));
});

describe("the CSV file", () => {
  test("has a heading, a row per line and a total", () => {
    const rows = toCsv(list(part("a", "resistor", 0, 0, { ohms: 220 }), part("b", "resistor", 0, 0, { ohms: 220 }))).trimEnd().split("\r\n");
    expect(rows).toEqual([
      "Quantity,Part,Part number,Category,Each from (USD),Each to (USD),Subtotal from (USD),Subtotal to (USD)",
      `2,"Resistor, 220 Ω",${CATALOG.resistor.partNumber},Basic components,0.04,0.10,0.08,0.20`,
      ",Estimated total,,,,,0.08,0.20",
    ].map((r, i) => (i ? r : `\uFEFF${r}`)));
  });
  test("quotes commas and quotes, and stops a spreadsheet running text as a formula", () => {
    const l = list(part("a", "led", 0, 0, { color: "red" }));
    for (const [name, cell] of [['say "hi"', '"say ""hi"""'], ["=1+1", "'=1+1"], ["+1", "'+1"], ["-1", "'-1"], ["@x", "'@x"], ["a\nb", '"a\nb"']]) {
      l.lines[0].name = name;
      expect(toCsv(l)).toContain(`\r\n1,${cell},`);
    }
  });
});
