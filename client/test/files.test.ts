import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { exportProject, fileName, parseProject } from "../src/lib/files";
import { TEMPLATES } from "../src/lib/templates";
import { Simulation } from "../src/runtime/simulation";
import { blinkDoc } from "./fixtures";

describe("project files", () => {
  test("export then import is identical", () => expect(parseProject(exportProject("My lamp", blinkDoc()))).toEqual({ name: "My lamp", doc: blinkDoc() }));
  const bad = (change: (f: { doc: ReturnType<typeof blinkDoc> }) => void) => { const f = JSON.parse(exportProject("x", blinkDoc())); change(f); return () => parseProject(JSON.stringify(f)); };
  test("explains files that aren't projects", () => {
    expect(() => parseProject("hello")).toThrow(/isn't a ProtoLab project/);
    expect(() => parseProject("{}")).toThrow(/isn't a ProtoLab project/);
    expect(() => parseProject("null")).toThrow(/isn't a ProtoLab project/);
  });
  test("names a part this version doesn't have", () => expect(bad((f) => { f.doc.parts[1].type = "flux-capacitor"; })).toThrow(/flux-capacitor/));
  test("refuses wires to nowhere and duplicate parts", () => {
    expect(bad((f) => { f.doc.wires[0].to.pin = "Z99"; })).toThrow(/damaged/);
    expect(bad((f) => { f.doc.parts[1].id = "uno"; })).toThrow(/damaged/);
  });
  test("file names are safe on every system", () => {
    expect(fileName("My lamp: v2/final?", "json")).toBe("My lamp v2 final.json");
    expect(fileName("///", "ino")).toBe("project.ino");
  });
});

describe.each(TEMPLATES)("template: $name", ({ doc }) => {
  test("is wired so well the TA has nothing to say", () => expect(coach(doc())).toEqual([]));
  test("runs cleanly and does something you can see or hear", () => {
    const d = doc(), s = new Simulation(d);
    let lit = false;
    for (let i = 0; i < 90; i++) {
      s.advance(100);
      const sensor = d.parts.find((p) => p.type === "ldr"), b = d.parts.find((p) => p.type === "pushbutton" || (p.type === "touch-pad" && !sensor));
      if (b && i === 5) s.interact(b.id, { pressed: true });
      if (sensor && i === 5) s.interact(sensor.id, { light: 0.05 });
      const remote = d.parts.find((p) => p.type === "ir-receiver");
      if (remote && (i === 5 || i === 6)) s.interact(remote.id, { key: i === 5 ? 69 : -1 });
      for (const p of d.parts) if (i === 55) s.interact(p.id, { wave: true, temp: 40, cm: 10 });
      const now = s.snapshot();
      lit ||= Object.values(now.screens).some((v) => (v.kind === "lcd" ? v.cells.some((c) => c > 32 && c < 127) : v.bits.some(Boolean))) || Object.values(now.leds).some((l) => l.brightness > 0.3) || Object.keys(now.sounds).length > 0 || Object.values(now.live).some((l) => Math.abs(l.speed ?? 0) > 0.3 || (l.angle ?? 90) !== 90);
    }
    expect(s.error).toBeNull();
    expect(s.snapshot().findings.filter((f) => f.rule !== "library-file")).toEqual([]);
    expect(lit).toBe(true);
  });
});
