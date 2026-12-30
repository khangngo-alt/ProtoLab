import type { Part, ProjectDoc, Wire } from "@protolab/shared";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { PerspectiveCamera, Vector3 } from "three";
import { cameraFor, FOV, room, VIEWS } from "../src/bench3d/camera";
import { yaw } from "../src/bench3d/live";
import { footing, tipOf, type V3 } from "../src/bench3d/models";
import { buildNetlist } from "../src/circuit/netlist";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const bench = (page: Page) => page.getByTestId("bench3d");
const view = (page: Page, name: "Breadboard" | "Schematic" | "3D") => page.getByRole("radio", { name, exact: true }).click();
const part = (id: string, type: string, x: number, y: number, props: Part["props"] = {}): Part => ({ id, type, x, y, rotation: 0, props });
const wire = (id: string, a: string, b: string): Wire => { const ref = (s: string) => ({ part: s.split(".")[0], pin: s.split(".")[1] }); return { id, from: ref(a), to: ref(b), color: "#e5484d", bends: [] }; };
const make = (parts: Part[], wires: Wire[] = [], code = "void setup() {}\nvoid loop() {}\n"): ProjectDoc => ({ version: 1, parts, wires, files: [{ name: "sketch.ino", language: "cpp", content: code }] });
const open = async (page: Page, doc: ProjectDoc) => {
  await page.goto("/"); const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Import project" }).click()]);
  await c.setFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "protolab", version: 1, name: "Built in 3D", doc })) });
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible(); await view(page, "3D"); await expect(bench(page)).toHaveAttribute("data-ready", "yes", { timeout: 15_000 });
};
/** Where a point of the bench is on the screen, seen from the first angle. The camera frames `doc`, the project as it was opened. */
const aim = async (page: Page, doc: ProjectDoc, from: keyof typeof VIEWS = "corner") => {
  const b = (await bench(page).boundingBox())!, c = cameraFor(VIEWS[from], room(doc), b.width / b.height), cam = new PerspectiveCamera(FOV, b.width / b.height, 1, 3000);
  cam.position.set(...c.position); cam.lookAt(...c.target); cam.updateMatrixWorld();
  const at = (p: V3) => { const v = new Vector3(...p).project(cam); return { x: b.x + ((v.x + 1) / 2) * b.width, y: b.y + ((1 - v.y) / 2) * b.height }; };
  const net = buildNetlist(doc), foot = footing(doc);
  return { at, pin: (id: string, pin: string) => at(tipOf(doc, foot, net.pin(id, pin)!)), on: (id: string, x: number, y: number, z: number) => { const p = doc.parts.find((q) => q.id === id)!; return at(new Vector3(x, y, z).applyAxisAngle(new Vector3(0, 1, 0), yaw(p)).add(new Vector3(p.x, foot.get(id)!, p.y)).toArray()); } };
};
type Pt = { x: number; y: number };
const click = (page: Page, p: Pt) => page.mouse.click(p.x, p.y);
const drag = async (page: Page, a: Pt, b: Pt) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.waitForTimeout(60); await page.mouse.up(); };
/** The project as it is saved in a file. */
const saved = async (page: Page): Promise<ProjectDoc> => { const [f] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export" }).click()]); const s = await f.createReadStream(); let t = ""; for await (const c of s) t += c; return JSON.parse(t).doc; };
const eye = (page: Page) => bench(page).getAttribute("data-eye");
const joins = (d: ProjectDoc) => d.wires.map((w) => [`${w.from.part}.${w.from.pin}`, `${w.to.part}.${w.to.pin}`].sort().join(" "));

test("wire a light by clicking pins, run it, and see the same wires on the breadboard", async ({ page }) => {
  const doc = make([part("bb", "breadboard-half", 0, 0), part("uno", "arduino-uno", 0, 24), part("r", "resistor", 6, 6, { ohms: 220 }), part("led", "led", 10, 8, { color: "red" })], [], "void setup() { pinMode(13, OUTPUT); digitalWrite(13, HIGH); }\nvoid loop() {}\n");
  await open(page, doc); const { pin } = await aim(page, doc), start = await eye(page);
  await page.mouse.move(pin("uno", "D13").x, pin("uno", "D13").y); await expect(page.getByRole("tooltip")).toContainText("13"); await click(page, pin("uno", "D13")); await expect(bench(page)).toContainText("Click another pin to connect"); await page.mouse.move(pin("bb", "a5").x, pin("bb", "a5").y, { steps: 3 }); await shot(page, "b3-drafting"); await click(page, pin("bb", "a5")); await expect(bench(page)).not.toContainText("Click another pin");
  await click(page, pin("bb", "e10")); await page.keyboard.press("Escape"); await expect(bench(page)).not.toContainText("Click another pin");
  await click(page, pin("bb", "a10")); await click(page, pin("uno", "GND3")); const d = await saved(page); expect(joins(d)).toHaveLength(2); expect(joins(d)).toEqual(expect.arrayContaining(["bb.a10 uno.GND3"])); expect(joins(d).some((j) => j.includes("uno.D13"))).toBe(true); expect(await eye(page)).toBe(start);
  await page.getByRole("button", { name: "Undo" }).click(); expect((await saved(page)).wires).toHaveLength(1); await page.getByRole("button", { name: "Redo" }).click(); await view(page, "Breadboard"); await expect(page.locator("[data-wire]")).toHaveCount(2);
});
test("a part is dragged from the list into the breadboard, moved, turned and deleted", async ({ page }) => {
  const doc = make([part("bb", "breadboard-half", 0, 0)]); await open(page, doc); const { pin, on } = await aim(page, doc), hole = pin("bb", "c10"), start = await eye(page);
  const item = page.getByRole("button", { name: /^LED\b/ }).first(); await item.scrollIntoViewIfNeeded(); const from = (await item.boundingBox())!; await page.mouse.move(from.x + 60, from.y + 15); await page.mouse.down(); await page.mouse.move(from.x + 200, from.y + 40, { steps: 3 }); await page.mouse.move(hole.x, hole.y, { steps: 5 }); await shot(page, "b3-dropping"); await page.mouse.up();
  let d = await saved(page), led = d.parts.find((p) => p.type === "led")!; const net = buildNetlist(d); expect([net.netOf("bb", "a10"), net.netOf("bb", "a11"), net.netOf("bb", "a9")]).toContain(net.netOf(led.id, "A")); await expect(page.getByRole("region", { name: "Selected item" })).toContainText("LED"); expect(await eye(page)).toBe(start); await shot(page, "b3-dropped");
  const body = (p: Part) => ({ ...on("bb", p.x + 0.5, 3.3 + 1.9, p.y) }), was = body(led), to = body({ ...led, x: led.x + 8 }); await drag(page, was, to); d = await saved(page); const now = d.parts.find((p) => p.id === led.id)!; expect([now.x, now.y]).toEqual([led.x + 8, led.y]); led = now;
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("r"); d = await saved(page); expect(d.parts.find((p) => p.id === led.id)).toMatchObject({ x: led.x + 1, rotation: 90 }); await shot(page, "b3-turned");
  await page.keyboard.press("Delete"); expect((await saved(page)).parts).toHaveLength(1); for (const n of [2, 2, 2]) { await page.getByRole("button", { name: "Undo" }).click(); expect((await saved(page)).parts).toHaveLength(n); }
});
test("a wire can be picked, recoloured, moved by its plug and deleted", async ({ page }) => {
  const doc = make([part("bb", "breadboard-half", 0, 0), part("uno", "arduino-uno", 0, 24)], [wire("w", "bb.a3", "uno.D13")]); await open(page, doc); const { pin, at } = await aim(page, doc), foot = footing(doc), tip = tipOf(doc, foot, buildNetlist(doc).pin("bb", "a3")!), plug = at([tip[0], tip[1] + 0.7, tip[2]]);
  await drag(page, plug, pin("bb", "a20")); expect(joins(await saved(page))).toEqual(["bb.a20 uno.D13"]);
  await page.getByRole("button", { name: "Undo" }).click(); expect(joins(await saved(page))).toEqual(["bb.a3 uno.D13"]);
  const { wireLine } = await import("../src/bench3d/models"), { CatmullRomCurve3 } = await import("three"), end = tipOf(doc, foot, buildNetlist(doc).pin("uno", "D13")!), mid = new CatmullRomCurve3(wireLine(tip, end, []).slice(1, -1).map((p) => new Vector3(...p)), false, "centripetal").getPoint(0.45);
  await click(page, at(mid.toArray())); await expect(page.getByRole("region", { name: "Selected item" })).toContainText("Wire"); await shot(page, "b3-wire"); await page.getByRole("button", { name: "blue" }).click(); expect((await saved(page)).wires[0].color).toBe("#3e9bff"); await page.keyboard.press("Delete"); expect((await saved(page)).wires).toHaveLength(0);
});
test("knobs, switches and sensor sliders work", async ({ page }) => {
  const doc = make([part("uno", "arduino-uno", 0, 0), part("pot", "potentiometer", 32, 6, { turn: 0.5 }), part("sw", "slide-switch", 40, 6), part("ldr", "ldr", 48, 6)]); await open(page, doc); const { on } = await aim(page, doc), dial = on("pot", 1, 2.7, 1.3);
  await drag(page, dial, { x: dial.x + 66, y: dial.y }); let d = await saved(page); expect(Number(d.parts[1].props.turn)).toBeCloseTo(0.8, 1); expect(d.parts[1]).toMatchObject({ x: 32, y: 6 });
  await click(page, on("sw", 0.5, 0.9, 1)); d = await saved(page); expect(Number(d.parts[2].props.side)).toBe(1); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Run", exact: true }).click(); const chip = page.getByRole("group", { name: "Light sensor (LDR)" }), slider = chip.getByRole("slider"); await expect(chip).toBeVisible(); await slider.focus(); const was = await slider.inputValue(); await page.keyboard.press("ArrowRight"); expect(await slider.inputValue()).not.toBe(was); expect(await chip.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0); const { violations } = await new AxeBuilder({ page }).analyze(); expect(violations.map((v) => v.id)).toEqual([]); await shot(page, "b3-sliders");
});
test("boards turn the view until they are picked, and the list works in 3D", async ({ page }) => {
  const doc = make([part("uno", "arduino-uno", 0, 0)]); await open(page, doc); const { on } = await aim(page, doc), mid = on("uno", 15, 1, 11), start = await eye(page);
  await drag(page, mid, { x: mid.x + 80, y: mid.y }); await expect.poll(() => eye(page)).not.toBe(start); expect((await saved(page)).parts[0]).toMatchObject({ x: 0, y: 0 });
  await page.getByRole("button", { name: "Top", exact: true }).click(); const top = await aim(page, doc, "top"), m = top.on("uno", 15, 1, 11); await click(page, m); await expect(page.getByRole("region", { name: "Selected item" })).toContainText("Arduino Uno"); await drag(page, m, top.on("uno", 20, 1, 15)); expect((await saved(page)).parts[0]).toMatchObject({ x: 5, y: 4 });
  await page.getByRole("button", { name: "Parts and wires list" }).click(); await expect(bench(page)).toContainText("Arduino Uno");
});
test("a wire can be bent, and a bend taken out", async ({ page }) => {
  const doc = make([part("bb", "breadboard-half", 0, 0), part("uno", "arduino-uno", 0, 24)], [wire("w", "bb.a3", "uno.D13")]); await open(page, doc); const { at } = await aim(page, doc);
  const { bendSpots } = await import("../src/bench3d/bends"), { wireLine } = await import("../src/bench3d/models"), foot = footing(doc), net = buildNetlist(doc), ends = [tipOf(doc, foot, net.pin("bb", "a3")!), tipOf(doc, foot, net.pin("uno", "D13")!)] as const;
  const spots = (bends: Wire["bends"]) => bendSpots(wireLine(...ends, bends), bends.length), mid = spots([])[0].at; await click(page, at(mid)); await expect(page.getByRole("region", { name: "Selected item" })).toContainText("Wire"); await drag(page, at(mid), at([mid[0] + 9, mid[1], mid[2]]));
  let { bends } = (await saved(page)).wires[0]; expect(bends).toHaveLength(1); expect(bends[0].x).toBeCloseTo(mid[0] + 9, 0); expect(bends[0].y).toBeCloseTo(mid[2], 0); await shot(page, "b3-bent");
  const there = at(spots(bends).find((s) => !s.fresh)!.at); await page.mouse.dblclick(there.x, there.y); bends = (await saved(page)).wires[0].bends; expect(bends).toEqual([]); await page.getByRole("button", { name: "Undo" }).click(); expect((await saved(page)).wires[0].bends).toHaveLength(1); await page.getByRole("button", { name: "Undo" }).click(); expect((await saved(page)).wires[0].bends).toEqual([]);
});
test("the multimeter measures in 3D, and nothing covers it in either view", async ({ page }) => {
  const doc = make([part("uno", "arduino-uno", 0, 0)]); await open(page, doc); const { pin } = await aim(page, doc);
  await page.getByRole("button", { name: "Multimeter" }).click(); await click(page, pin("uno", "5V")); await click(page, pin("uno", "GND1")); await expect(page.getByTestId("meter")).toHaveText("5.00 V"); expect((await saved(page)).wires).toHaveLength(0); await shot(page, "b3-meter");
  await page.getByRole("button", { name: "Close multimeter" }).click(); await expect(page.getByTestId("meter")).toHaveCount(0);
  await view(page, "Breadboard"); await page.getByRole("button", { name: "Multimeter" }).click(); await page.getByRole("button", { name: "Close multimeter" }).click(); await expect(page.getByTestId("meter")).toHaveCount(0);
});
test("Show me where draws the suggestion in 3D", async ({ page }) => {
  const doc = make([part("bat", "battery-9v", 0, 0), part("led", "led", 12, 4, { color: "red" })], [wire("1", "bat.+", "led.A"), wire("2", "bat.-", "led.K")]); await open(page, doc);
  await page.getByRole("tab", { name: "Lab TA" }).click(); await page.getByRole("button", { name: "Show me where" }).click(); await expect(bench(page)).toHaveAttribute("data-shown", /\d+ \d+ \d+/); await expect(bench(page)).toBeVisible(); const [parts, wires] = (await bench(page).getAttribute("data-shown"))!.split(" ").map(Number); expect(parts + wires).toBeGreaterThan(0); await page.waitForTimeout(400); await shot(page, "b3-ghost");
  await page.getByRole("button", { name: "Hide", exact: true }).click(); await expect(bench(page)).not.toHaveAttribute("data-shown", /./); expect((await saved(page)).parts).toHaveLength(2);
});
