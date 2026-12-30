import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
async function to(page: Page, x: number, y: number) {
  const p = await page.evaluate(([gx, gy]) => { const q = new DOMPoint(gx * 10, gy * 10).matrixTransform(document.querySelector<SVGGElement>("[data-testid=workbench] svg > g")!.getScreenCTM()!); return { x: q.x, y: q.y }; }, [x, y]);
  await page.mouse.move(p.x, p.y, { steps: 5 });
}
const template = async (page: Page, name: string) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
};
const brightness = async (page: Page) => Number(await page.locator("[data-part=led1] [data-brightness]").getAttribute("data-brightness"));
const run = (page: Page) => page.getByRole("button", { name: "Run", exact: true }).click();
const hole = (col: number, y: number) => [-2 + col, -26 + y] as const;

test("turning the knob dims the LED, draws on the plotter, and is still there after a reload", async ({ page }) => {
  await template(page, "Dimmer knob");
  await run(page);
  await page.getByRole("tab", { name: "Plotter" }).click();
  await expect.poll(() => brightness(page)).toBeGreaterThan(0.4);
  await expect(page.getByTestId("plotter").locator("polyline")).toHaveCount(1);
  await expect(page.getByTestId("plotter").locator("[data-series]")).toContainText(/5[01]\d/);
  // The dial is centred one hole right of the left leg and 2.7 above it. Start at the top and go clockwise.
  const [x, y] = hole(23, 6 - 2.7);
  await to(page, x, y - 1); await page.mouse.down(); await to(page, x + 1, y); await to(page, x + 0.7, y + 0.7); await to(page, x, y + 1.1);
  await shot(page, "dimmer");
  await page.mouse.up();
  await expect.poll(() => brightness(page)).toBeGreaterThan(0.8);
  await expect(page.getByTestId("plotter").locator("[data-series]")).toContainText("102");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => brightness(page)).toBeLessThan(0.75);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.getByTestId("save-status")).toHaveText("Saved in this browser");
  await page.reload();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  await run(page);
  await expect.poll(() => brightness(page)).toBeGreaterThan(0.8);
  await page.locator("[data-part=knob1]").click({ position: { x: 3, y: 3 } });
  await expect(page.getByRole("slider", { name: "Position" })).toHaveValue("1");
});

test("the night light reacts to the slider on the bench", async ({ page }) => {
  await template(page, "Night light");
  await run(page);
  await expect(page.locator("[data-control]")).toBeVisible();
  await page.waitForTimeout(300);
  expect(await brightness(page)).toBe(0);
  const [x, y] = hole(20, 8 - 4);
  await to(page, x + 1, y); await page.mouse.down(); await to(page, x - 1.2, y);
  await expect.poll(() => brightness(page)).toBeGreaterThan(0.5);
  await shot(page, "night-light");
  await page.mouse.up();
});

test("the counter counts", async ({ page }) => {
  await template(page, "Digit counter");
  await run(page);
  for (const lit of ["abcdef", "bc", "abdeg"]) await expect(page.locator("[data-part] [data-segments]")).toHaveAttribute("data-segments", lit);
  await shot(page, "counter");
});

test("every new part can be placed, and a switch slides on a click", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await page.getByRole("button", { name: "New project" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno" }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  await shot(page, "drawer");
  for (const name of ["Full-size breadboard", "Capacitor", "Slide switch", "Potentiometer", "Light sensor (LDR)", "RGB LED", "7-segment display", "Active buzzer", "Passive buzzer"])
    await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("button", { name: "Mute" })).toBeVisible();
  await page.getByRole("button", { name: "Fit to screen" }).click();
  await shot(page, "all-parts");
  const knob = page.locator("[data-part] [data-slide] rect").nth(2), before = await knob.getAttribute("x");
  await page.keyboard.press("Escape"); // closes the last part's panel
  await page.locator("[data-part] [data-slide]").click();
  await expect(knob).not.toHaveAttribute("x", before!);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(knob).toHaveAttribute("x", before!);
  expect(errors).toEqual([]);
});

test("a Nano on a breadboard mixes a colour and plays a note, which can be muted", async ({ page }) => {
  const part = (id: string, type: string, x: number, y: number, props = {}) => ({ id, type, x, y, rotation: 0, props });
  const wire = (id: string, a: string, b: string, color: string) => { const ref = (s: string) => ({ part: s.split(".")[0], pin: s.split(".")[1] }); return { id, from: ref(a), to: ref(b), color, bends: [] }; };
  const doc = {
    version: 1,
    parts: [part("bb", "breadboard-full", 0, 0), part("nano", "arduino-nano", 5, 8), part("rgb", "rgb-led", 32, 9, { common: "cathode" }), part("rr", "resistor", 28, 6, { ohms: 220 }), part("rb", "resistor", 35, 6, { ohms: 220 }), part("buz", "buzzer-passive", 46, 9)],
    wires: [wire("1", "bb.i7", "bb.a27", "#e5484d"), wire("2", "bb.i10", "bb.a38", "#3e9bff"), wire("3", "bb.e32", "bb.bn20", "#24282d"), wire("4", "bb.j15", "bb.bn12", "#24282d"), wire("5", "bb.i11", "bb.a45", "#f5b83d"), wire("6", "bb.a48", "bb.bn37", "#24282d")],
    files: [{ name: "sketch.ino", language: "cpp", content: "void setup() { analogWrite(9, 255); analogWrite(6, 255); tone(5, 440); }\nvoid loop() {}\n" }],
  };
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Import project" }).click()]);
  await c.setFiles({ name: "nano.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "protolab", version: 1, name: "Nano", doc })) });
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  await run(page);
  await shot(page, "nano");
  await expect(page.locator("[data-part=buz] [data-hz]")).toHaveAttribute("data-hz", "440");
  await expect(page.locator("[data-part=rgb] [data-rgb]")).toHaveAttribute("data-rgb", /^0\.\d+ 0\.00 0\.\d+$/);
  await shot(page, "nano");
  await page.getByRole("button", { name: "Mute" }).click();
  await expect(page.getByRole("button", { name: "Turn sound on" })).toBeVisible();
});

test("the terminal writes a sketch for the knob, and it runs", async ({ page }) => {
  await template(page, "Dimmer knob");
  await page.getByRole("tab", { name: "Terminal" }).click();
  await page.getByRole("textbox", { name: /TA/ }).fill("print the knob every 50 ms");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/prints the knob's position every 50 ms/).first()).toBeVisible();
  await shot(page, "knob-terminal");
  await page.getByRole("button", { name: "Use this code" }).click();
  await run(page);
  await page.getByRole("tab", { name: "Plotter" }).click();
  await expect(page.getByTestId("plotter").locator("[data-series]")).toContainText(/5[01]\d/);
});
