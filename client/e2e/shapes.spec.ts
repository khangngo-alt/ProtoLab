import type { Part, ProjectDoc, Shape } from "@protolab/shared";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PerspectiveCamera, Vector3 } from "three";
import { cameraFor, FOV, room, VIEWS } from "../src/bench3d/camera";
import { makeShape, MM } from "../src/bench3d/shapes/kinds";
import { shaftOf } from "../src/bench3d/shapes/mount";
import { stlOf } from "../src/bench3d/shapes/stl";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const bench = (page: Page) => page.getByTestId("bench3d"), panel = (page: Page) => page.getByRole("region", { name: "Selected shape" }), misfit = (page: Page) => page.getByRole("region", { name: "What doesn't fit" });
const view = (page: Page, name: "Breadboard" | "Schematic" | "3D") => page.getByRole("radio", { name, exact: true }).click();
const part = (id: string, type: string, x: number, y: number, props: Part["props"] = {}): Part => ({ id, type, x, y, rotation: 0, props });
const make = (parts: Part[], shapes?: Shape[]): ProjectDoc => ({ version: 1, parts, wires: [], files: [{ name: "sketch.ino", language: "cpp", content: "void setup() {}\nvoid loop() {}\n" }], ...(shapes && { shapes }) });
const start = async (page: Page, doc: ProjectDoc, site = "/") => {
  await page.goto(site); const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Import project" }).click()]);
  await c.setFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ name: "Shapes", doc })) }); await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
};
const open = async (page: Page, doc: ProjectDoc, site?: string) => { await start(page, doc, site); await view(page, "3D"); await expect(bench(page)).toHaveAttribute("data-ready", "yes", { timeout: 15_000 }); };
const saved = async (page: Page): Promise<ProjectDoc> => { const [f] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export" }).click()]); return JSON.parse(await readFile(await f.path(), "utf8")).doc; };
/** Where a place in millimetres is on the screen, seen from the first angle. */
const aim = async (page: Page, doc: ProjectDoc) => {
  const b = (await bench(page).boundingBox())!, c = cameraFor(VIEWS.corner, room(doc), b.width / b.height), cam = new PerspectiveCamera(FOV, b.width / b.height, 1, 3000); cam.position.set(...c.position); cam.lookAt(...c.target); cam.updateMatrixWorld();
  return (x: number, y: number, z: number) => { const v = new Vector3(x / MM, y / MM, z / MM).project(cam); return { x: b.x + ((v.x + 1) / 2) * b.width, y: b.y + ((1 - v.y) / 2) * b.height }; };
};
const set = async (page: Page, label: string, value: string, within = panel(page)) => { const f = within.getByLabel(label, { exact: true }); await f.fill(value); await f.press("Enter"); };
const uno = part("uno", "arduino-uno", 0, 0), AT = [13.5 * MM, 10.5 * MM] as const;

test("add a plate from the breadboard view, size it, turn it, drill it, undo and delete it", async ({ page }) => {
  await start(page, make([uno])); await page.getByRole("button", { name: "Plate", exact: true }).click(); await expect(bench(page)).toBeVisible(); await expect(panel(page)).toContainText("Plate"); await expect(bench(page)).toHaveAttribute("data-ready", "yes", { timeout: 15_000 });
  await set(page, "Width", "80"); await set(page, "Thickness", "4"); await panel(page).getByRole("button", { name: "blue" }).click(); await panel(page).getByRole("button", { name: "Add a hole" }).click(); await panel(page).getByLabel("Size").selectOption("M4"); await set(page, "Across", "-30");
  let [s] = (await saved(page)).shapes!; expect(s).toMatchObject({ kind: "plate", w: 80, h: 4, color: "#4a86d8" }); expect(s.holes).toMatchObject([{ round: true, w: 4.5, x: -30 }]);
  await set(page, "Across", "39"); await expect(panel(page).getByRole("alert")).toContainText("cut through an edge"); [s] = (await saved(page)).shapes!; expect(s.holes[0].x).toBe(-30); await shot(page, "s-plate");
  await page.getByRole("button", { name: "Undo" }).click(); [s] = (await saved(page)).shapes!; expect(s.holes[0].x).toBe(0); await view(page, "Breadboard"); await expect(page.getByTestId("footprints").locator("rect")).toHaveCount(1); await shot(page, "s-outline"); await view(page, "Schematic"); await expect(page.getByTestId("schematic")).toBeVisible(); await expect(page.getByTestId("footprints")).toHaveCount(0);
  await view(page, "3D"); await expect(page.getByTestId("save-status")).toHaveText("Saved in this browser"); await page.reload(); await expect(bench(page)).toHaveAttribute("data-ready", "yes", { timeout: 15_000 }); expect((await saved(page)).shapes).toEqual([s]);
});
test("a shape is picked with a click, dragged, moved with the keys, turned and deleted", async ({ page }) => {
  const doc = make([uno], [makeShape("block", 120, 30)]); await open(page, doc); const at = await aim(page, doc), top = at(120, 20, 30), eye = await bench(page).getAttribute("data-eye");
  await page.mouse.click(top.x, top.y); await expect(panel(page)).toContainText("Block"); const to = at(140, 20, 40); await page.mouse.move(top.x, top.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 6 }); await page.waitForTimeout(100); await page.mouse.up();
  let [s] = (await saved(page)).shapes!; expect(Math.abs(s.x - 140)).toBeLessThanOrEqual(1); expect(Math.abs(s.z - 40)).toBeLessThanOrEqual(1); expect(await bench(page).getAttribute("data-eye")).toBe(eye); const { x } = s;
  await bench(page).getByRole("application").focus(); await page.keyboard.press("ArrowRight"); await page.keyboard.press("Shift+ArrowLeft"); await page.keyboard.press("r"); [s] = (await saved(page)).shapes!; expect(s).toMatchObject({ x: x - 9, spin: 90 });
  await page.keyboard.press("Delete"); expect((await saved(page)).shapes).toEqual([]); await expect(panel(page)).toHaveCount(0); await page.getByRole("button", { name: "Undo" }).click(); expect((await saved(page)).shapes).toHaveLength(1);
});
test("a shape can be dragged out of the list", async ({ page }) => {
  await open(page, make([uno])); await page.getByRole("button", { name: "Wheel", exact: true }).dragTo(bench(page), { targetPosition: { x: 400, y: 600 } }); await expect(panel(page)).toContainText("Wheel"); expect((await saved(page)).shapes).toMatchObject([{ kind: "wheel" }]);
});
test("a box that's too tight says so, and a hole lets the USB port out", async ({ page }) => {
  await open(page, make([uno], [{ ...makeShape("box", AT[0] + 2, AT[1]), w: 78, d: 62, h: 30, lid: "none" }])); await expect(misfit(page)).toContainText("The Arduino Uno R3 goes through the left side of the project box."); await shot(page, "s-misfit");
  await misfit(page).getByRole("button", { name: "Cut a hole for it" }).click(); await expect(misfit(page)).toHaveCount(0); expect((await saved(page)).shapes![0].holes.length).toBeGreaterThan(0); await shot(page, "s-cut");
  const a = await new AxeBuilder({ page }).include("[data-testid=bench3d]").analyze(); expect(a.violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
});
test("wiring still works on a plate and inside a box", async ({ page }) => {
  const { footing, tipOf } = await import("../src/bench3d/models"), { buildNetlist } = await import("../src/circuit/netlist"), doc = make([uno], [{ ...makeShape("box", ...AT), lid: "none", h: 25 }]); await open(page, doc);
  const at = await aim(page, doc), net = buildNetlist(doc), pin = (n: string) => { const [x, y, z] = tipOf(doc, footing(doc), net.pin("uno", n)!); return at(x * MM, y * MM, z * MM); }; for (const n of ["D13", "D8"]) { const p = pin(n); await page.mouse.click(p.x, p.y); }
  expect((await saved(page)).wires).toMatchObject([{ from: { pin: "D13" }, to: { pin: "D8" } }]);
});
test("save an STL, then bring it back in as a model", async ({ page }) => {
  await open(page, make([uno])); await page.getByRole("button", { name: "Project box", exact: true }).click(); await set(page, "Height", "33"); await panel(page).getByLabel("Lid", { exact: true }).selectOption("none");
  const [f] = await Promise.all([page.waitForEvent("download"), panel(page).getByRole("button", { name: "Save as STL" }).click()]); expect(f.suggestedFilename()).toBe("Project box.stl"); const data = await readFile(await f.path());
  const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: /^Import a model/ }).click()]); await c.setFiles({ name: "Case.stl", mimeType: "model/stl", buffer: data }); const box = page.getByRole("dialog", { name: "Import a model" });
  await expect(box).toContainText("110 × 80 × 33 mm"); await shot(page, "s-import"); const a = await new AxeBuilder({ page }).include("dialog").analyze(); expect(a.violations.map((v) => v.id)).toEqual([]); await box.getByRole("button", { name: "Add it" }).click(); await expect(box).toHaveCount(0); await expect(panel(page)).toContainText("Case");
  await set(page, "Width", "55"); const s = (await saved(page)).shapes![1]; expect(s).toMatchObject({ kind: "model", name: "Case", w: 55 }); expect(s.h).toBeCloseTo(16.5, 3); await shot(page, "s-model");
});
test("an OBJ file in inches, and files that can't be used", async ({ page }) => {
  await open(page, make([uno])); const pick = async (name: string, buffer: Buffer) => { const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: /^Import a model/ }).click()]); await c.setFiles({ name, mimeType: "", buffer }); }; const box = page.getByRole("dialog", { name: "Import a model" });
  await pick("bad.stl", Buffer.from("not a model")); await expect(box.getByRole("alert")).toBeVisible(); await box.getByRole("button", { name: "Cancel" }).click();
  await pick("cube.obj", Buffer.from("v 0 0 0\nv 2 0 0\nv 2 1 0\nv 0 1 0\nv 0 0 3\nv 2 0 3\nv 2 1 3\nv 0 1 3\nf 1 4 3 2\nf 5 6 7 8\nf 1 2 6 5\nf 2 3 7 6\nf 3 4 8 7\nf 4 1 5 8\n")); await box.getByLabel(/Inches/).check(); await box.getByRole("button", { name: "Add it" }).click(); const [s] = (await saved(page)).shapes!; expect([s.w, s.h, s.d].map((n) => Math.round(n * 10) / 10)).toEqual([50.8, 25.4, 76.2]);
});
test("shapes work without a mouse", async ({ page }) => {
  await open(page, make([uno], [makeShape("plate", ...AT), makeShape("plate", 150, 20)])); await page.getByRole("button", { name: "Parts and wires list" }).press("Enter"); const list = page.getByRole("region", { name: "Parts and wires" }); await list.getByRole("button", { name: "Plate 2" }).press("Enter");
  await set(page, "Depth", "40", list); expect((await saved(page)).shapes![1].d).toBe(40); await list.getByRole("button", { name: "Delete" }).press("Enter"); expect((await saved(page)).shapes).toHaveLength(1);
});
test("a fix from the Lab TA leaves the shapes alone", async ({ page }) => {
  const w = (id: string, a: string, b: string) => { const r = (s: string) => ({ part: s.split(".")[0], pin: s.split(".")[1] }); return { id, from: r(a), to: r(b), color: "#e5484d", bends: [] }; };
  const doc = { ...make([part("bat", "battery-9v", 0, 0), part("led", "led", 12, 4, { color: "red" })], [makeShape("block", 90, 20)]), wires: [w("1", "bat.+", "led.A"), w("2", "bat.-", "led.K")] }; await open(page, doc);
  await page.getByRole("tab", { name: "Lab TA" }).click(); const fix = page.getByTestId("ta-panel").getByRole("button", { name: /for me|Add|Do it|Fix/ }).first(); await fix.click(); await expect.poll(async () => (await saved(page)).parts.length + (await saved(page)).wires.length).not.toBe(4); expect((await saved(page)).shapes).toEqual(doc.shapes);
});
test("importing works on the public site, under its security rules", async ({ page }) => {
  const bad: string[] = []; page.on("pageerror", (e) => bad.push(e.message)); page.on("console", (m) => { if (m.type() === "error") bad.push(m.text()); }); await open(page, make([uno]), "http://localhost:5198");
  const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: /^Import a model/ }).click()]); await c.setFiles({ name: "Case.stl", mimeType: "model/stl", buffer: Buffer.from(stlOf(makeShape("box", 0, 0))) }); await page.getByRole("dialog").getByRole("button", { name: "Add it" }).click(); await expect(panel(page)).toContainText("Case"); expect(bad).toEqual([]);
});
const ready = (page: Page) => expect(bench(page)).toHaveAttribute("data-ready", "yes", { timeout: 15_000 });
test("the gate template opens in 3D, and its barrier lifts", async ({ page }) => {
  await page.goto("/"); await page.getByRole("button", { name: /^Servo gate/ }).click(); await ready(page); await shot(page, "m-gate"); await expect(bench(page)).toHaveAttribute("data-turned", "0"); await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.waitForTimeout(500); await page.getByRole("button", { name: /^Press / }).press("Enter"); await expect(bench(page)).toHaveAttribute("data-turned", "-90", { timeout: 8000 }); await shot(page, "m-gate-open");
});
test("the wheel template turns its wheel", async ({ page }) => {
  await page.goto("/"); await page.getByRole("button", { name: /^Motor with a wheel/ }).click(); await ready(page); await expect(misfit(page)).toHaveCount(0); await shot(page, "m-wheel"); await page.getByRole("button", { name: "Run", exact: true }).click(); await expect(bench(page)).toHaveAttribute("data-turned", /^-?[1-9]\d*$/, { timeout: 8000 });
});
test("a wheel is put on a motor, turned on it, and taken off", async ({ page }) => {
  await open(page, make([uno, part("m", "dc-motor", 40, 10)])); await page.getByRole("button", { name: "Wheel", exact: true }).click(); await panel(page).getByLabel("Attached to").selectOption({ label: "DC motor" }); await expect(misfit(page)).toContainText(/The wheel goes \d+ mm through the table/); await expect(misfit(page).getByRole("button", { name: "Raise the motor" })).toBeVisible();
  const across = panel(page).getByLabel("Diameter", { exact: true }).first(); await across.fill("16"); await across.press("Enter"); await expect(misfit(page)).toHaveCount(0); await panel(page).getByRole("button", { name: "Turn" }).click(); let [s] = (await saved(page)).shapes!; expect(s).toMatchObject({ mount: { part: "m", hole: "shaft" }, spin: 90 }); await shot(page, "m-mounted");
  const a = await new AxeBuilder({ page }).include("[data-testid=bench3d]").analyze(); expect(a.violations.map((v) => v.id)).toEqual([]);
  await panel(page).getByLabel("Attached to").selectOption({ label: "Nothing" }); [s] = (await saved(page)).shapes!; expect(s.mount).toBeUndefined(); expect(s.x).toBeCloseTo(41 * MM, 1);
});
test("a board fixed to a plate moves and turns with it, and can be let go", async ({ page }) => {
  const doc = make([uno], [{ ...makeShape("plate", ...AT), id: "p" }]); await open(page, doc); const at = await aim(page, doc), on = at(AT[0], 3 + 2.6, AT[1]); await page.mouse.click(on.x, on.y); const part_ = page.getByRole("region", { name: "Selected item" }); await part_.getByRole("button", { name: "Fix to the plate" }).click(); await expect(part_).toContainText("Fixed to the plate");
  await page.getByRole("button", { name: "Parts and wires list" }).click(); await page.getByRole("region", { name: "Parts and wires" }).getByRole("button", { name: "Plate" }).click(); await page.getByRole("button", { name: "Close the list" }).click(); await expect(panel(page)).toContainText("One thing moves with it");
  const edge = at(AT[0] + 46, 3, AT[1] + 31), to = at(AT[0] + 46 + 25.4, 3, AT[1] + 31); await page.mouse.move(edge.x, edge.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 6 }); await page.waitForTimeout(100); await page.mouse.up(); let d = await saved(page); expect(d.parts[0].x).toBe(10); expect(d.shapes![0].x).toBeCloseTo(AT[0] + 25.4, 3);
  await panel(page).getByRole("button", { name: "Turn" }).click(); d = await saved(page); expect(d.parts[0].rotation).toBe(90); expect(d.shapes![0].spin).toBe(90); await expect(misfit(page)).toHaveCount(0); await shot(page, "m-chassis"); await page.getByRole("button", { name: "Undo" }).click(); d = await saved(page); expect([d.parts[0].rotation, d.shapes![0].spin]).toEqual([0, 0]);
});
test("a servo can point sideways", async ({ page }) => {
  await open(page, make([uno, part("s", "servo", 45, 14)])); await page.getByRole("button", { name: "Parts and wires list" }).click(); const list = page.getByRole("region", { name: "Parts and wires" }); await list.getByRole("button", { name: /servo/i }).first().click(); await list.getByLabel("Shaft points (in 3D)").selectOption("sideways"); expect((await saved(page)).parts[1].props.shaft).toBe("sideways"); await shot(page, "m-side");
});
/** Presses at one place on the screen and lets go at another. `during` runs just before letting go. */
const haul = async (page: Page, a: { x: number; y: number }, b: { x: number; y: number }, during?: () => Promise<unknown>) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.waitForTimeout(120); await during?.(); await page.mouse.up(); };
test("an arrow lifts a shape, and so do the keys", async ({ page }) => {
  const doc = make([uno], [{ ...makeShape("block", 110, 20), id: "b" }]); await open(page, doc); const at = await aim(page, doc), on = at(110, 20, 20); await page.mouse.click(on.x, on.y); await expect(panel(page)).toContainText("Drag the arrow above it to lift it"); await shot(page, "l-arrow");
  const from = at(110, 20 + 5.6 * MM, 20), to = at(110, 20 + 5.6 * MM + 30, 20); await haul(page, from, to, async () => { await expect(page.getByText(/^\d+ mm above the table$/)).toBeVisible(); await shot(page, "l-lifting"); });
  let [s] = (await saved(page)).shapes!; expect(Math.abs(s.up - 30)).toBeLessThanOrEqual(2); expect([s.x, s.z]).toEqual([110, 20]); await page.getByRole("button", { name: "Undo" }).click(); [s] = (await saved(page)).shapes!; expect(s.up).toBe(0);
  await page.mouse.click(on.x, on.y); await expect(panel(page)).toBeVisible(); for (const k of ["u", "u", "Shift+U", "d"]) await page.keyboard.press(k); [s] = (await saved(page)).shapes!; expect(s.up).toBe(11); for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+D"); [s] = (await saved(page)).shapes!; expect(s.up).toBe(0);
});
test("an arm is dragged onto a servo, turns with it, and is pulled off again", async ({ page }) => {
  const servo = part("s", "servo", 45, 14), doc = make([uno, servo], [{ ...makeShape("arm", 130, 75), id: "a" }]); await open(page, doc); const at = await aim(page, doc), hub = shaftOf(servo, 0)!.at, shaft = at(...hub), mid = at(130, 4, 75);
  await page.mouse.click(mid.x, mid.y); await haul(page, mid, shaft, async () => { await expect(page.getByText("Let go to attach it to the servo motor.")).toBeVisible(); await shot(page, "l-snap"); });
  let [s] = (await saved(page)).shapes!; expect(s.mount?.part).toBe("s"); expect(s.mount?.hole).toBeTruthy(); await expect(panel(page).getByLabel("Attached to")).toHaveValue("s"); await shot(page, "l-attached");
  await haul(page, at(hub[0], hub[1] + 4, hub[2]), at(130, 0, 80)); [s] = (await saved(page)).shapes!; expect(s.mount).toBeUndefined(); expect(s.up).toBe(0); expect(Math.abs(s.x - 130)).toBeLessThan(4); expect(Math.abs(s.z - 80)).toBeLessThan(4);
  await page.getByRole("button", { name: "Undo" }).click(); [s] = (await saved(page)).shapes!; expect(s.mount?.part).toBe("s");
});
test("a servo's own settings attach an arm and raise it on a block", async ({ page }) => {
  await open(page, make([uno, part("m", "dc-motor", 45, 14)])); const list = page.getByRole("button", { name: "Parts and wires list" }), rows = page.getByRole("region", { name: "Parts and wires" }), close = page.getByRole("button", { name: "Close the list" });
  await list.click(); await rows.getByRole("button", { name: "DC motor" }).click(); await close.click(); await page.getByRole("region", { name: "Selected item" }).getByRole("button", { name: "Wheel" }).click(); await expect(panel(page).getByLabel("Attached to")).toHaveValue("m");
  await misfit(page).getByRole("button", { name: "Raise the motor" }).click(); await expect(misfit(page)).toHaveCount(0); let d = await saved(page); expect(d.shapes!.map((s) => s.kind)).toEqual(["wheel", "block"]); expect(d.shapes![1].carries).toEqual(["m"]); await shot(page, "l-raised");
  await list.click(); await rows.getByRole("button", { name: "Arduino Uno R3" }).click(); await close.click(); await page.getByRole("button", { name: "Raise it on a block" }).click(); await expect(panel(page)).toContainText("One thing moves with it"); d = await saved(page); expect(d.shapes![2].carries).toEqual(["uno"]);
});
test("the page stays usable while a file is being chosen", async ({ page }) => {
  await page.goto("/"); const button = page.getByRole("button", { name: "Import project" }), [c] = await Promise.all([page.waitForEvent("filechooser"), button.click()]); await expect(button).toBeEnabled(); await expect(page.getByRole("button", { name: "New project" })).toBeEnabled();
  await c.setFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("nonsense") }); await expect(page.getByText(/isn't a ProtoLab project/)).toBeVisible();
});
