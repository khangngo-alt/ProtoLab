import { describe, expect, test } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { placePin } from "../../src/circuit/netlist";
import { cameraFor, FOV, room, VIEWS, type Room } from "../../src/bench3d/camera";
import { glowOf, lamps, LAMPS, turnedBy, yaw } from "../../src/bench3d/live";
import { TEMPLATES } from "../../src/lib/templates";
import { defOf } from "../../src/parts/registry";
import type { Snapshot } from "../../src/runtime/simulation";
import { doc, part } from "../fixtures";

const snap = (s: Partial<Snapshot>): Snapshot => ({ timeMs: 0, pins: {}, leds: {}, findings: [], halted: false, sounds: {}, caps: {}, state: {}, live: {}, restarts: 0, starting: false, screens: {}, dead: [], ...s });
const lit = (brightness: number, burned = false) => ({ current: 0.01, brightness, burned });
const corners = (r: Room) => [0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => new Vector3([r.min, r.max][i][0], [r.min, r.max][j][1], [r.min, r.max][k][2]))));

describe("the camera", () => {
  test.each(TEMPLATES.flatMap((t) => Object.keys(VIEWS).flatMap((v) => [0.6, 2].map((aspect) => [t.name, v, aspect, t] as const))))("%s from the %s at %f: all of it is in view and fills it", (_n, view, aspect, t) => {
    const r = room(t.doc()), c = cameraFor(VIEWS[view as keyof typeof VIEWS], r, aspect), cam = new PerspectiveCamera(FOV, aspect, 0.1, 10000);
    cam.position.set(...c.position); cam.lookAt(...c.target); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const at = corners(r).map((p) => p.project(cam)), far = Math.max(...at.flatMap((p) => [Math.abs(p.x), Math.abs(p.y)]));
    expect(far).toBeLessThan(1); expect(far).toBeGreaterThan(0.75);
  });
  test("an empty bench still has a view", () => { const c = cameraFor(VIEWS.corner, room(doc([], [])), 1.5); for (const n of [...c.position, ...c.target]) expect(Number.isFinite(n)).toBe(true); });
});
test.each([0, 90, 180, 270] as const)("a part turned by %i degrees has its legs where its pins are", (rotation) => {
  const p = { ...part("p", "arduino-uno", 7, 3), rotation };
  for (const q of defOf(p.type).pins) { const v = new Vector3(q.x, 0, q.y).applyAxisAngle(new Vector3(0, 1, 0), yaw(p)), at = placePin(p, q); expect(v.x + p.x).toBeCloseTo(at.x); expect(v.z + p.y).toBeCloseTo(at.y); }
});
describe("what turns", () => {
  const by = (type: string, live: Record<string, number>, act = {}) => (turnedBy(part("p", type, 0, 0, defOf(type).defaults), snap({ live: { p: live } }), act) * 180) / Math.PI;
  test("a servo's arm turns with its angle, and rests in the middle", () => { expect(by("servo", { angle: 180 }) - by("servo", { angle: 0 })).toBeCloseTo(180); expect(turnedBy(part("p", "servo", 0, 0), null)).toBeCloseTo(0); });
  test("a motor and a stepper turn clockwise, as they do on the breadboard view", () => { expect(by("dc-motor", { turn: 30 })).toBeCloseTo(-30); expect(by("stepper", { angle: 45 })).toBeCloseTo(-45); });
  test("a knob turns through 270 degrees", () => expect(by("potentiometer", {}, { turn: 0 }) - by("potentiometer", {}, { turn: 1 })).toBeCloseTo(270));
});
describe("light", () => {
  const led = part("a", "led", 0, 0, { color: "green" }), rgb = part("b", "rgb-led", 10, 0);
  test("an LED glows in its own colour, as brightly as its current makes it", () => expect(glowOf(led, snap({ leds: { a: lit(0.4) } }))).toEqual({ color: "#52f58c", level: 0.4 }));
  test("an RGB LED mixes its colours", () => expect(glowOf(rgb, snap({ leds: { "b.red": lit(0.8), "b.green": lit(0.4), "b.blue": lit(0) } }))).toEqual({ color: "#ff8000", level: 0.8 }));
  test("off, burned or not running means dark", () => { expect(glowOf(led, null).level).toBe(0); expect(glowOf(led, snap({ leds: { a: lit(0) } })).level).toBe(0); expect(glowOf(led, snap({ leds: { a: lit(0.9, true) } })).level).toBe(0); });
  test("the brightest few light up what's around them", () => {
    const parts = Array.from({ length: 9 }, (_, i) => part(`l${i}`, "led", i * 4, 0, { color: "red" })), leds = Object.fromEntries(parts.map((p, i) => [p.id, lit(i / 10)])), on = lamps(doc(parts, []), snap({ leds }));
    expect(on).toHaveLength(LAMPS); expect(on.map((l) => l.id)).toEqual(["l8", "l7", "l6", "l5"].slice(0, LAMPS));
  });
});
