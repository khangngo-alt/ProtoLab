import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const guest = async (page: Page) => { await page.goto("/"); await page.getByRole("button", { name: "Continue as guest" }).click(); };
const ready = (page: Page) => expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
const fit = (page: Page) => page.getByRole("button", { name: "Fit to screen" }).click();
const template = async (page: Page, name: string) => { await guest(page); await page.getByRole("button", { name: new RegExp(`^${name}`) }).click(); await ready(page); await fit(page); };
const fresh = async (page: Page, board: string) => { await guest(page); await page.getByRole("button", { name: "New project" }).click(); await page.getByRole("dialog").getByRole("button", { name: board }).click(); await ready(page); };
const run = (page: Page) => page.getByRole("button", { name: "Run", exact: true }).click();
const at = (page: Page, x: number, y: number) => page.evaluate(([gx, gy]) => { const q = new DOMPoint(gx * 10, gy * 10).matrixTransform(document.querySelector<SVGGElement>("[data-testid=workbench] svg > g")!.getScreenCTM()!); return { x: q.x, y: q.y }; }, [x, y]);
const click = async (page: Page, x: number, y: number) => { const p = await at(page, x, y); await page.mouse.move(p.x, p.y, { steps: 5 }); await page.mouse.down(); await page.mouse.up(); };
/** A hole on the starter breadboard, which sits at (-3, -26). */
const hole = (col: number, row: string) => [-3 + 1 + col, -26 + { a: 5, b: 6, c: 7, d: 8, e: 9, f: 12, g: 13, h: 14, i: 15, j: 16 }[row]!] as const;
const place = async (page: Page, name: string, x: number, y: number) => { const p = await at(page, x, y), b = (await page.getByTestId("workbench").boundingBox())!; await page.getByRole("button", { name, exact: true }).dragTo(page.getByTestId("workbench"), { targetPosition: { x: p.x - b.x, y: p.y - b.y } }); };
const brightest = async (page: Page) => Math.max(...(await page.locator("[data-type=led] [data-brightness]").evaluateAll((all) => all.map((e) => Number(e.getAttribute("data-brightness"))))));
const editor = (page: Page) => page.locator(".monaco-editor .view-lines");
const replaceCode = async (page: Page, text: string) => { await editor(page).click(); await page.keyboard.press("ControlOrMeta+A"); await page.keyboard.insertText(text); };
const choose = async (page: Page, name: string, text: string) => { const c = page.waitForEvent("filechooser"); await page.getByRole("button", { name: "Import", exact: true }).click(); await (await c).setFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) }); };

test("a new Raspberry Pi project: wire an LED by hand, mix up the two pin numbers, and fix it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await guest(page); await page.getByRole("button", { name: "New project" }).click(); await expect(page.getByRole("dialog", { name: "Choose a board" })).toBeVisible(); await shot(page, "pi-choose");
  await page.getByRole("dialog").getByRole("button", { name: "Raspberry Pi 4" }).click(); await ready(page); await expect(editor(page)).toContainText("from gpiozero import LED"); await expect(page.getByRole("button", { name: "Save .py" })).toBeVisible();
  await place(page, "Resistor", hole(7, "h")[0] + 2, hole(7, "h")[1]); await place(page, "LED", hole(11, "g")[0] + 0.5, hole(11, "g")[1] - 1.15);
  await click(page, ...hole(7, "j")); await click(page, 5, 1); await click(page, ...hole(12, "j")); await click(page, 6, 0); await expect(page.locator("[data-wire]")).toHaveCount(2);
  await run(page); await expect.poll(() => brightest(page), { intervals: [50] }).toBeGreaterThan(0.2); await expect(page.getByTestId("serial")).toContainText("off", { timeout: 6000 }); await shot(page, "pi-hand"); await page.getByRole("button", { name: "Stop" }).click();
  await replaceCode(page, "from gpiozero import LED\nfrom signal import pause\n\nled = LED(11)\nled.on()\npause()\n"); await page.getByRole("tab", { name: /Lab TA/ }).click();
  await expect(page.getByTestId("ta-panel")).toContainText("Pin 11 on the header is GPIO17"); await shot(page, "pi-mixup");
  await page.getByRole("button", { name: "Change the numbers in the code" }).click(); await expect(editor(page)).toContainText("LED(17)"); await run(page); await expect.poll(() => brightest(page), { intervals: [50] }).toBeGreaterThan(0.2); expect(errors).toEqual([]);
});

test("a program that ends lets go of its pins, and the TA says why", async ({ page }) => {
  await template(page, "Pi blink"); await replaceCode(page, "from gpiozero import LED\nled = LED(17)\nled.on()\n"); await run(page);
  await page.getByRole("tab", { name: /Lab TA/ }).click(); await expect(page.getByTestId("ta-panel")).toContainText("Your program reached its end"); await expect(page.getByTestId("ta-panel")).toContainText("pause()"); await shot(page, "pi-ended");
});

test("swapping from a Pico keeps the program, explains it, and offers a first program", async ({ page }) => {
  await fresh(page, "Raspberry Pi Pico"); await replaceCode(page, "from machine import Pin\nled = Pin(15, Pin.OUT)\n");
  await page.getByRole("button", { name: "Raspberry Pi 4", exact: true }).click(); await expect(page.locator("[data-type=raspberry-pi-4]")).toHaveCount(1); await expect(editor(page)).toContainText("from machine");
  await page.getByRole("tab", { name: /Lab TA/ }).click(); await expect(page.getByTestId("ta-panel")).toContainText("This Python is for a small board like the Pico"); await fit(page); await shot(page, "pi-swapped");
  await page.getByRole("button", { name: "Replace it with a first program" }).click(); await expect(editor(page)).toContainText("gpiozero"); await page.getByRole("button", { name: "Undo" }).click();
  await expect(editor(page)).toContainText("Pin(15, Pin.OUT)"); await expect(page.locator("[data-type=raspberry-pi-4]")).toHaveCount(1);
});

test("imports a .py file and points at a mistake", async ({ page }) => {
  await fresh(page, "Raspberry Pi 4"); await choose(page, "old.ino", "void setup() {}"); await expect(page.getByText("this board runs Python")).toBeVisible();
  await choose(page, "mine.py", "from gpiozero import LED\nprint('imported')\nLED(1)\n"); await expect(editor(page)).toContainText("imported"); await run(page);
  await expect(page.getByTestId("code-error")).toContainText("Line 3."); await expect(page.getByTestId("code-error")).toContainText("GPIO2 to GPIO27"); await expect(page.getByTestId("serial")).toContainText("imported");
});

test("builds the analog chip circuit by hand, guided by the TA", async ({ page }) => {
  await fresh(page, "Raspberry Pi 4"); await choose(page, "knob.py", "from gpiozero import MCP3008\nfrom time import sleep\nknob = MCP3008(0)\nwhile True:\n    print(knob.raw_value)\n    sleep(0.1)\n"); await fit(page);
  const [x, y] = hole(9, "e"); await place(page, "Analog chip (MCP3008)", x + 3.5, y + 1.5); await expect(page.locator("[data-type=mcp3008]")).toHaveCount(1); await shot(page, "pi-chip-placed");
  await place(page, "Potentiometer", hole(22, "b")[0] + 1, hole(22, "b")[1] - 2.2); await expect(page.locator("[data-type=potentiometer]")).toHaveCount(1);
  // Notch on the left: power and data along the top, channels along the bottom.
  const wire = async (a: readonly [number, number], b: readonly [number, number]) => { await click(page, ...a); await click(page, ...b); };
  await wire(hole(9, "a"), [0, 1]); await wire(hole(9, "b"), hole(10, "a")); await wire(hole(11, "a"), [2, 0]); await wire(hole(11, "b"), hole(16, "a"));
  await wire(hole(12, "a"), [11, 1]); await wire(hole(13, "a"), [10, 1]); await wire(hole(14, "a"), [9, 1]);
  await page.getByRole("tab", { name: /Lab TA/ }).click(); await expect(page.getByTestId("ta-panel")).toContainText("The analog chip still needs its CS wire"); await wire(hole(15, "a"), [11, 0]);
  await wire(hole(22, "e"), [6, 0]); await wire(hole(24, "e"), [8, 1]); await expect(page.getByTestId("ta-panel")).toContainText("middle leg isn't connected"); await page.getByRole("button", { name: "Wire it to CH0" }).click();
  await expect(page.locator("[data-wire]")).toHaveCount(11); await run(page); await page.getByRole("tab", { name: /Serial/ }).first().click(); await expect(page.getByTestId("serial")).toContainText(/51[0-3]/); await shot(page, "pi-chip");
});

test("the terminal writes gpiozero and puts it in the editor", async ({ page }) => {
  await template(page, "Pi knob dimmer"); await page.getByRole("tab", { name: "Terminal" }).click(); await page.getByLabel("Message to the TA").fill("dim the LED with the knob"); await page.keyboard.press("Enter");
  await expect(page.getByTestId("chat-ta").last()).toContainText("it did just that", { timeout: 15_000 }); await page.getByRole("button", { name: "Show the code" }).last().click(); await shot(page, "pi-terminal"); await page.getByRole("button", { name: "Use this code" }).last().click(); await expect(editor(page)).toContainText("green_led.source = knob");
});

for (const [name, seen] of [["Pi blink", 0.2], ["Pi traffic light", 0.1], ["Pi parking helper", null], ["Pi knob dimmer", 0.05]] as const) test(`${name} opens and runs`, async ({ page }) => {
  await template(page, name); await expect(page.getByRole("tab", { name: /Lab TA/ })).toBeVisible(); await run(page);
  if (seen !== null) await expect.poll(() => brightest(page), { intervals: [50] }).toBeGreaterThan(seen); else await expect(page.getByTestId("serial")).toContainText(/\d+/, { timeout: 8000 });
  await expect(page.getByTestId("code-error")).toHaveCount(0); await shot(page, name.toLowerCase().replaceAll(" ", "-"));
});
