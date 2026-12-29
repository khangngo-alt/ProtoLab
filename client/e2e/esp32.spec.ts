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

const language = (page: Page, name: "C++" | "Python") => page.getByRole("radio", { name, exact: true });
const choose = async (page: Page, name: string, text: string) => { const c = page.waitForEvent("filechooser"); await page.getByRole("button", { name: "Import", exact: true }).click(); await (await c).setFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) }); };
const replaceCode = async (page: Page, text: string) => { await editor(page).click(); await page.keyboard.press("ControlOrMeta+A"); await page.keyboard.insertText(text); };

test("a new ESP32 project: wire an LED by hand, run it in C++, then in Python", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await guest(page); await page.getByRole("button", { name: "New project" }).click(); await expect(page.getByRole("dialog", { name: "Choose a board" })).toBeVisible(); await shot(page, "esp-choose");
  await page.getByRole("dialog").getByRole("button", { name: "ESP32 DevKit" }).click(); await ready(page);
  await expect(editor(page)).toContainText("const int LED = 2;"); await expect(language(page, "C++")).toBeChecked();
  await run(page); await expect(page.getByTestId("serial")).toContainText("off", { timeout: 6000 }); await shot(page, "esp-own-led"); await page.getByRole("button", { name: "Stop" }).click();
  await place(page, "Resistor", hole(20, "h")[0] + 2, hole(20, "h")[1]); await place(page, "LED", hole(24, "g")[0] + 0.5, hole(24, "g")[1] - 1.15);
  await click(page, ...hole(15, "j")); await click(page, ...hole(20, "j")); await click(page, ...hole(25, "j")); await click(page, ...hole(2, "j"));
  await expect(page.locator("[data-wire]")).toHaveCount(2);
  await page.getByRole("tab", { name: /Lab TA/ }).click(); await page.getByRole("button", { name: /Change the code to (GPIO)?23/ }).click(); await expect(editor(page)).toContainText("LED = 23");
  await run(page); await expect.poll(() => bright(page), { intervals: [50] }).toBeGreaterThan(0.1); await shot(page, "esp-hand");
  await language(page, "Python").click(); await expect(editor(page)).toContainText("from machine import Pin"); await expect(page.getByRole("button", { name: "Save .py" })).toBeVisible(); await expect(page.getByRole("button", { name: "Run", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Change the code to GPIO23/ }).click(); await expect(editor(page)).toContainText("Pin(23, Pin.OUT)");
  await run(page); await expect.poll(() => bright(page), { intervals: [50] }).toBeGreaterThan(0.1); await shot(page, "esp-python"); expect(errors).toEqual([]);
});

test("each language keeps its own code, undo switches back, and a reload remembers both", async ({ page }) => {
  await fresh(page, "ESP32 DevKit");
  await replaceCode(page, "// my c"); await language(page, "Python").click(); await replaceCode(page, "# my python");
  await language(page, "C++").click(); await expect(editor(page)).toContainText("// my c");
  await page.getByRole("button", { name: "Undo" }).click(); await expect(language(page, "Python")).toBeChecked(); await expect(editor(page)).toContainText("# my python");
  await page.getByRole("button", { name: "Redo" }).click(); await expect(editor(page)).toContainText("// my c");
  await expect(page.getByTestId("save-status")).toContainText("Saved in this browser"); await page.reload(); await ready(page);
  await expect(editor(page)).toContainText("// my c"); await language(page, "Python").click(); await expect(editor(page)).toContainText("# my python");
});

test("swapping boards keeps a language the new board knows", async ({ page }) => {
  await fresh(page, "Raspberry Pi Pico"); await replaceCode(page, "# shared");
  await page.getByRole("button", { name: "ESP32 DevKit", exact: true }).click(); await expect(language(page, "Python")).toBeChecked(); await expect(editor(page)).toContainText("# shared"); await expect(page.getByTestId("swap-note")).not.toContainText("comes back");
  await page.getByRole("button", { name: "Arduino Uno R3", exact: true }).click(); await expect(editor(page)).toContainText("pinMode"); await expect(page.getByRole("radiogroup", { name: "Code language" })).toHaveCount(0); await expect(page.getByTestId("swap-note")).toContainText("your Python code comes back");
});

test("importing a file switches to its language, and Ctrl+Z brings the old code back", async ({ page }) => {
  await fresh(page, "ESP32 DevKit");
  await choose(page, "mine.py", "print('imported')\n"); await expect(language(page, "Python")).toBeChecked(); await expect(editor(page)).toContainText("imported");
  await editor(page).click(); await page.keyboard.press("ControlOrMeta+Z"); await expect(editor(page)).toContainText("from machine import Pin");
  await choose(page, "old.ino", "void setup() { int x = ; }\nvoid loop() {}\n"); await expect(language(page, "C++")).toBeChecked(); await run(page); await expect(page.getByTestId("code-error")).toContainText("Line 1.");
  await language(page, "Python").click(); await expect(page.getByTestId("code-error")).toHaveCount(0);
});

test("a pin that can only read is explained, and fixed with one click", async ({ page }) => {
  await template(page, "ESP32 blink");
  await page.locator("[data-wire=wire-1]").first().click({ force: true }); await page.keyboard.press("Delete"); await expect(page.locator("[data-wire]")).toHaveCount(2);
  await click(page, ...hole(12, "a")); await click(page, ...hole(20, "j")); await replaceCode(page, "void setup() { pinMode(34, OUTPUT); }\nvoid loop() { digitalWrite(34, HIGH); }");
  await page.getByRole("tab", { name: /Lab TA/ }).click(); await expect(page.getByTestId("ta-panel")).toContainText("GPIO34"); await shot(page, "esp-input-only");
  await page.getByRole("button", { name: /Move it to GPIO23/ }).click(); await expect(editor(page)).toContainText("digitalWrite(23"); await run(page); await expect.poll(() => bright(page), { intervals: [50] }).toBeGreaterThan(0.1); await shot(page, "esp-input-fixed");
});

test("the terminal writes in the language that is showing, and code goes back to its own", async ({ page }) => {
  await template(page, "Touch lamp"); await page.getByRole("tab", { name: "Terminal" }).click();
  const say = async (t: string) => { await page.getByLabel("Message to the TA").fill(t); await page.keyboard.press("Enter"); };
  await say("turn on the LED when I touch the pad"); await expect(page.getByTestId("chat-ta").last()).toContainText("while you touch the pad", { timeout: 15_000 });
  await language(page, "Python").click(); await page.getByRole("button", { name: "Use this code" }).click();
  await expect(language(page, "C++")).toBeChecked(); await expect(editor(page)).toContainText("touchRead(PAD) < LIMIT"); await say("undo"); await expect(editor(page)).toContainText("Touch the pad to switch the lamp on");
  await language(page, "Python").click(); await say("toggle the LED when I touch the pad"); await expect(page.getByTestId("chat-ta").last()).toContainText("This program switches", { timeout: 15_000 }); await page.getByRole("button", { name: "Show the code" }).last().click(); await shot(page, "esp-terminal");
  await page.getByRole("button", { name: "Use this code" }).last().click(); await expect(editor(page)).toContainText("TouchPad(Pin(4))");
});

/** Presses the touch pad for a moment. */
const touch = async (page: Page) => { const b = (await page.locator("[data-part=pad1]").boundingBox())!; await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(300); await page.mouse.up(); };
/** Drags the light above the sensor all the way down. */
const sunset = async (page: Page) => { const [x, y] = [hole(20, "d")[0], -26 + 4], from = await at(page, x + 1, y), to = await at(page, x - 1.2, y); await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 5 }); await page.mouse.up(); };
for (const [name, check] of [
  ["ESP32 blink", async (p: Page) => { await expect.poll(() => bright(p), { intervals: [50] }).toBeGreaterThan(0.2); }],
  ["Touch lamp", async (p: Page) => { await expect(p.getByTestId("serial")).toContainText("62"); expect(await bright(p)).toBeLessThan(0.05); await touch(p); await expect.poll(() => bright(p)).toBeGreaterThan(0.2); }],
  ["Smart night light", async (p: Page) => { await expect(p.getByTestId("serial")).toContainText(/light:\d+,level:\d+/); await sunset(p); await expect.poll(() => bright(p)).toBeGreaterThan(0.3); }],
  ["Climate alarm", async (p: Page) => { await expect(p.locator("[data-part=screen1] image")).toHaveAttribute("href", /^data:image/); }],
] as const) test(`template runs: ${name}`, async ({ page }) => {
  await template(page, name); await expect(page.getByTestId("ta-panel")).toContainText("I don't see a problem"); await shot(page, `e-${name.replaceAll(" ", "-").toLowerCase()}-idle`);
  await run(page); await check(page); await shot(page, `e-${name.replaceAll(" ", "-").toLowerCase()}`);
});

test("the touch lamp still works after switching to Python", async ({ page }) => {
  await template(page, "Touch lamp"); await language(page, "Python").click(); await expect(editor(page)).toContainText("TouchPad(Pin(4))");
  await expect(page.getByTestId("ta-panel")).toContainText("I don't see a problem"); await page.waitForTimeout(2500); await expect(page.getByTestId("ta-panel")).not.toContainText("Your code uses");
  await run(page); await expect(page.getByTestId("serial")).toContainText(/4\d\d/); await touch(page); await expect.poll(() => bright(page)).toBeGreaterThan(0.2); await shot(page, "e-touch-lamp-python");
});
