import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const guest = async (page: Page) => { await page.goto("/"); await page.getByRole("button", { name: "Continue as guest" }).click(); };
const ready = (page: Page) => expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
const template = async (page: Page, name: string) => { await guest(page); await page.getByRole("button", { name: new RegExp(`^${name}`) }).click(); await ready(page); await page.getByRole("button", { name: "Fit to screen" }).click(); };
const fresh = async (page: Page, board: string) => { await guest(page); await page.getByRole("button", { name: "New project" }).click(); await page.getByRole("dialog").getByRole("button", { name: board }).click(); await ready(page); };
const run = (page: Page) => page.getByRole("button", { name: "Run", exact: true }).click();
const at = (page: Page, x: number, y: number) => page.evaluate(([gx, gy]) => { const q = new DOMPoint(gx * 10, gy * 10).matrixTransform(document.querySelector<SVGGElement>("[data-testid=workbench] svg > g")!.getScreenCTM()!); return { x: q.x, y: q.y }; }, [x, y]);
const click = async (page: Page, x: number, y: number) => { const p = await at(page, x, y); await page.mouse.move(p.x, p.y, { steps: 5 }); await page.mouse.down(); await page.mouse.up(); };
/** A hole on the starter breadboard, which sits at (-3, -26). */
const hole = (col: number, row: string) => [-3 + 1 + col, -26 + { a: 5, b: 6, c: 7, d: 8, e: 9, f: 12, g: 13, h: 14, i: 15, j: 16 }[row]!] as const;
const place = async (page: Page, name: string, x: number, y: number) => { const p = await at(page, x, y), b = (await page.getByTestId("workbench").boundingBox())!; await page.getByRole("button", { name, exact: true }).dragTo(page.getByTestId("workbench"), { targetPosition: { x: p.x - b.x, y: p.y - b.y } }); };
const bright = async (page: Page) => Number(await page.locator("[data-type=led] [data-brightness]").first().getAttribute("data-brightness"));
const editor = (page: Page) => page.locator(".monaco-editor .view-lines");

test("a new Pico project: choose the board, wire an LED by hand, and match the code to it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await guest(page);
  await page.getByRole("button", { name: "New project" }).click();
  await expect(page.getByRole("dialog", { name: "Choose a board" })).toBeVisible(); await shot(page, "pico-choose");
  await page.getByRole("dialog").getByRole("button", { name: "Raspberry Pi Pico" }).click(); await ready(page);
  await expect(editor(page)).toContainText("from machine import Pin"); await expect(page.getByRole("button", { name: "Save .py" })).toBeVisible();
  await run(page); await expect(page.getByTestId("serial")).toContainText("off", { timeout: 6000 });
  await page.getByRole("button", { name: "Stop" }).click();
  await place(page, "Resistor", hole(22, "h")[0] + 2, hole(22, "h")[1]);
  await place(page, "LED", hole(26, "g")[0] + 0.5, hole(26, "g")[1] - 1.15);
  await click(page, ...hole(20, "j")); await click(page, ...hole(22, "j")); await click(page, ...hole(27, "j")); await click(page, ...hole(18, "j"));
  await expect(page.locator("[data-wire]")).toHaveCount(2);
  await page.getByRole("tab", { name: /Lab TA/ }).click();
  await expect(page.getByTestId("ta-panel")).toContainText("the board's own LED"); await shot(page, "pico-own-led");
  await page.getByRole("button", { name: "Change the code to GP15" }).click();
  await expect(editor(page)).toContainText("Pin(15, Pin.OUT)");
  await run(page); await expect.poll(() => bright(page), { intervals: [50] }).toBeGreaterThan(0.2);
  await shot(page, "pico-hand"); expect(errors).toEqual([]);
});

test("swapping boards swaps the code, and swapping back returns it", async ({ page }) => {
  await fresh(page, "Arduino Uno");
  await page.getByRole("button", { name: "Raspberry Pi Pico", exact: true }).click();
  await expect(page.getByTestId("swap-note")).toContainText("your Arduino code comes back"); await expect(editor(page)).toContainText("from machine"); await expect(page.locator("[data-type=raspberry-pi-pico]")).toHaveCount(1); await expect(page.locator("[data-type=arduino-uno]")).toHaveCount(0);
  await shot(page, "pico-swapped");
  await editor(page).click(); await page.keyboard.press("ControlOrMeta+A"); await page.keyboard.type("# mine");
  await page.getByRole("button", { name: "Arduino Uno R3", exact: true }).click(); await expect(editor(page)).toContainText("pinMode");
  await page.getByRole("button", { name: "Raspberry Pi Pico", exact: true }).click(); await expect(editor(page)).toContainText("# mine");
  await page.getByRole("button", { name: "Undo" }).click(); await expect(editor(page)).toContainText("pinMode");
});

test("imports a .py file, points at a mistake, and turns an .ino away", async ({ page }) => {
  await fresh(page, "Raspberry Pi Pico");
  const choose = async (name: string, text: string) => { const c = page.waitForEvent("filechooser"); await page.getByRole("button", { name: "Import", exact: true }).click(); await (await c).setFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) }); };
  await choose("old.ino", "void setup() {}"); await expect(page.getByText("this board runs Python")).toBeVisible();
  await choose("mine.py", "print('imported')\nx = 1\nx.y()\n"); await expect(editor(page)).toContainText("imported"); await expect(page.getByText("this board runs Python")).toHaveCount(0);
  await run(page); await expect(page.getByTestId("code-error")).toContainText("Line 3."); await expect(page.getByTestId("serial")).toContainText("imported"); await shot(page, "pico-error");
  const saved = page.waitForEvent("download"); await page.getByRole("button", { name: "Save .py" }).click(); expect((await saved).suggestedFilename()).toMatch(/\.py$/);
});

test("5V on a pin: warned first, damaged if run anyway, and fixed with two resistors", async ({ page }) => {
  await template(page, "Safe distance sensor");
  // Take the two divider resistors out and join Echo straight to GP15.
  for (const id of ["r1", "r2"]) { const b = (await page.locator(`[data-part=${id}]`).boundingBox())!; await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await page.keyboard.press("Delete"); await expect(page.locator(`[data-part=${id}]`)).toHaveCount(0); }
  await click(page, ...hole(26, "d")); await click(page, ...hole(26, "g"));
  await page.getByRole("tab", { name: /Lab TA/ }).click();
  await expect(page.getByTestId("ta-panel")).toContainText("Stop! GP15 would get 5 V"); await shot(page, "pico-5v");
  await run(page);
  await expect(page.getByTestId("ta-panel")).toContainText("GP15 is damaged", { timeout: 6000 }); await shot(page, "pico-damaged");
  await page.getByRole("button", { name: "Stop" }).click();
  await page.getByRole("button", { name: "Add the two resistors" }).click(); await expect(page.getByTestId("ta-panel")).not.toContainText("GP15"); await expect(page.locator("[data-type=resistor]")).toHaveCount(3);
  await page.getByRole("button", { name: "Fit to screen" }).click(); await shot(page, "pico-fixed");
  await run(page); await page.getByRole("tab", { name: "Serial monitor" }).click(); await expect(page.getByTestId("serial")).toContainText(/\n(49|50|51)\n/, { timeout: 6000 });
});

test("the terminal writes Python for a Pico", async ({ page }) => {
  await template(page, "Pico dimmer");
  await page.getByRole("tab", { name: "Terminal" }).click();
  await page.getByLabel("Message to the TA").fill("blink the LED twice, then wait a second"); await page.keyboard.press("Enter");
  await expect(page.getByTestId("chat-ta").last()).toContainText("on pin GP15. This program blinks", { timeout: 15_000 });
  await page.getByRole("button", { name: "Show the code" }).click(); await shot(page, "pico-terminal");
  await page.getByRole("button", { name: "Use this code" }).click(); await expect(editor(page)).toContainText("for i in range(2)");
  await run(page); await expect.poll(() => bright(page), { intervals: [50] }).toBeGreaterThan(0.2);
});

for (const [name, check] of [
  ["Pico blink", async (p: Page) => { await expect.poll(() => bright(p), { intervals: [50] }).toBeGreaterThan(0.2); }],
  ["Pico dimmer", async (p: Page) => { await expect.poll(() => bright(p), { intervals: [50] }).toBeGreaterThan(0.1); }],
  ["Safe distance sensor", async (p: Page) => { await expect(p.getByTestId("serial")).toContainText(/\d+\n\d+/); }],
  ["Pico weather screen", async (p: Page) => { await expect(p.locator("[data-part=screen1] image")).toHaveAttribute("href", /^data:image/); }],
] as const) test(`template runs: ${name}`, async ({ page }) => {
  await template(page, name); await expect(page.getByTestId("ta-panel")).toContainText("I don't see a problem");
  await run(page); await check(page); await shot(page, `t-${name.replaceAll(" ", "-").toLowerCase()}`);
});
