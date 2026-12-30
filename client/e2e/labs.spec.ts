import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const guest = async (page: Page) => { await page.goto("/"); await page.getByRole("button", { name: "Continue as guest" }).click(); };
const ready = async (page: Page) => { await expect(page.getByTestId("lab-panel")).toBeVisible(); await page.getByRole("button", { name: "Fit to screen" }).click(); };
const start = async (page: Page, lab: string, board: string) => { await page.getByRole("button", { name: `Start: ${lab}` }).click(); await page.getByRole("dialog").getByRole("button", { name: board, exact: true }).click(); await ready(page); };
const run = (page: Page) => page.getByRole("button", { name: "Run", exact: true }).click();
const at = (page: Page, x: number, y: number) => page.evaluate(([gx, gy]) => { const q = new DOMPoint(gx * 10, gy * 10).matrixTransform(document.querySelector<SVGGElement>("[data-testid=workbench] svg > g")!.getScreenCTM()!); return { x: q.x, y: q.y }; }, [x, y]);
const click = async (page: Page, x: number, y: number) => { const p = await at(page, x, y); await page.mouse.move(p.x, p.y, { steps: 5 }); await page.mouse.down(); await page.mouse.up(); };
const hole = (col: number, row: string) => [-3 + 1 + col, -26 + { a: 5, b: 6, c: 7, d: 8, e: 9, f: 12, g: 13, h: 14, i: 15, j: 16 }[row]!] as const;
const place = async (page: Page, name: string, x: number, y: number) => { const p = await at(page, x, y), b = (await page.getByTestId("workbench").boundingBox())!; await page.getByRole("button", { name, exact: true }).dragTo(page.getByTestId("workbench"), { targetPosition: { x: p.x - b.x, y: p.y - b.y } }); };
const editor = (page: Page) => page.locator(".monaco-editor .view-lines");
const write = async (page: Page, name: string, text: string) => { const c = page.waitForEvent("filechooser"); await page.getByRole("button", { name: "Import", exact: true }).click(); await (await c).setFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) }); };
const step = (page: Page, id: string) => page.locator(`[data-step=${id}]`);
const ticked = (page: Page, id: string, yes = true) => expect(step(page, id)).toHaveAttribute("data-done", String(yes), { timeout: 8000 });
/** Asks for both hints, then for the drawing. */
const showMe = async (page: Page, id: string) => { const s = step(page, id); for (const b of ["Hint", "Another hint"]) if (await s.getByRole("button", { name: b, exact: true }).count()) await s.getByRole("button", { name: b, exact: true }).click(); await s.getByRole("button", { name: "Show me where" }).click(); await expect(page.getByTestId("ghost")).toBeVisible(); };
/** Does what the drawing shows, when it shows a wire. */
const follow = async (page: Page) => { const spots = page.getByTestId("ghost").locator("[data-spot]"); await expect(spots).toHaveCount(2); const p = await spots.evaluateAll((all) => all.map((e) => { const b = e.querySelector("circle")!.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })); for (const q of p) { await page.mouse.move(q.x, q.y, { steps: 5 }); await page.mouse.down(); await page.mouse.up(); } };

test("Lab 1 by hand on an Uno, from the dashboard to the last tick and on to Lab 2", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await guest(page); await page.getByRole("region", { name: "Guided Labs" }).scrollIntoViewIfNeeded(); await shot(page, "labs-dashboard");
  await page.getByRole("button", { name: "Start: Light an LED" }).click(); await shot(page, "labs-board"); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno R3" }).click(); await ready(page);
  await expect(page.getByRole("tab", { name: "Lab", exact: true })).toHaveAttribute("aria-selected", "true"); await expect(page.getByRole("button", { name: "Show code" })).toBeVisible(); await ticked(page, "led", false); await shot(page, "lab1-start");
  await place(page, "LED", hole(14, "g")[0] + 0.5, hole(14, "g")[1] - 1.15); await ticked(page, "led");
  await step(page, "resistor").getByRole("button", { name: "Hint", exact: true }).click(); await expect(step(page, "resistor").locator("[data-hint]")).toHaveCount(1); await step(page, "resistor").getByRole("button", { name: "Another hint" }).click(); await step(page, "resistor").getByRole("button", { name: "Show me where" }).click(); await expect(page.getByTestId("ghost")).toBeVisible(); await shot(page, "lab1-ghost");
  await place(page, "Resistor", hole(10, "i")[0] + 2, hole(10, "i")[1]); await ticked(page, "resistor"); await expect(page.getByTestId("ghost")).toHaveCount(0);
  await showMe(page, "power"); await follow(page); await ticked(page, "power"); await showMe(page, "ground"); await follow(page); await ticked(page, "ground"); await ticked(page, "lit", false);
  await run(page); await ticked(page, "lit"); await expect(page.getByTestId("lab-saw")).toContainText("as bright as before"); await shot(page, "lab1-lit");
  await page.locator("[data-type=resistor]").click({ force: true }); await page.getByLabel("Resistance").fill("1k"); await page.keyboard.press("Enter"); await expect(page.getByTestId("lab-done")).toBeVisible({ timeout: 8000 }); await expect(page.getByTestId("lab-panel")).toContainText("6 of 6 steps"); await shot(page, "lab1-done");
  await page.getByRole("button", { name: /^Lab 2: Make it blink/ }).click(); await expect(page.getByLabel("Project name")).toHaveValue("Lab 2: Make it blink"); await expect(page.getByTestId("lab-panel")).toContainText("0 of 4 steps"); await expect(editor(page)).toContainText("Lab 2"); await expect(page.locator("[data-wire]")).toHaveCount(2); await shot(page, "lab2-start");
  await page.getByRole("button", { name: "My projects" }).click(); await expect(page.locator("[data-lab=light]")).toContainText("Finished"); expect(errors).toEqual([]);
});

test("Lab 2 on a Pico: move the wire, write code in stages, reload halfway and continue", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await guest(page); await start(page, "Make it blink", "Raspberry Pi Pico"); await showMe(page, "pin"); await shot(page, "lab2-pico-ghost");
  const wire = page.locator("[data-wire]").first(); await wire.click({ force: true });
  const ghost = await page.getByTestId("ghost").locator("[data-spot]").first().evaluate((e) => { const b = e.querySelector("circle")!.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
  const doc = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("protolab:project:")).map(([, v]) => JSON.parse(v as string).doc)[0]); const w = doc.wires[0];
  const end = [w.from, w.to].find((r: { part: string; pin: string }) => r.part === "breadboard" && Number(r.pin.slice(1)) <= 20)!, from = await at(page, ...hole(Number(end.pin.slice(1)), end.pin[0]));
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(ghost.x, ghost.y, { steps: 8 }); await page.mouse.up(); await ticked(page, "pin");
  await write(page, "a.py", "from machine import Pin\nled = Pin(15, Pin.OUT)\nled.on()\n"); await ticked(page, "on", false); await run(page); await ticked(page, "on"); await expect(page.getByTestId("lab-saw")).toContainText("never went off"); await shot(page, "lab2-saw");
  await expect(page.getByTestId("save-status")).toContainText("Saved in this browser"); await page.reload(); await ready(page); await ticked(page, "on"); await ticked(page, "blink", false);
  await page.getByRole("button", { name: "My projects" }).click(); await expect(page.locator("[data-lab=blink]")).toContainText("2 of 4 steps"); await page.getByRole("button", { name: "Continue Make it blink" }).click(); await ready(page);
  for (const b of ["Hint", "Another hint", "Show me the code"]) await step(page, "blink").getByRole("button", { name: b, exact: true }).click(); await expect(page.getByTestId("lab-code")).toContainText("time.sleep(1)"); await shot(page, "lab2-code");
  const own = "led.on()", help = step(page, "blink"); await help.getByRole("button", { name: "Add to my code" }).click(); await expect(editor(page)).toContainText("led.off()"); await expect(help).toContainText("Now press Run"); await shot(page, "lab2-added");
  await help.getByRole("button", { name: "Put my code back" }).click(); await expect(editor(page)).not.toContainText("led.off()"); await expect(editor(page)).toContainText(own);
  await help.getByRole("button", { name: "Copy", exact: true }).click(); await expect(help.getByRole("button", { name: "Copied" })).toBeVisible(); expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("time.sleep(1)");
  await help.getByRole("button", { name: "Add to my code" }).click(); await run(page); await ticked(page, "blink"); await ticked(page, "fast", false); await page.getByRole("button", { name: "Stop", exact: true }).click();
  await write(page, "b.py", "from machine import Pin\nimport time\nled = Pin(15, Pin.OUT)\nwhile True:\n    led.toggle()\n    time.sleep(0.2)\n"); await run(page); await ticked(page, "blink"); await expect(page.getByTestId("lab-done")).toBeVisible();
});

test("swapping boards halfway changes the steps and checks them again", async ({ page }) => {
  await guest(page); await start(page, "Dimmer knob", "Arduino Uno R3"); await expect(page.getByTestId("lab-panel")).toContainText("0 of 6 steps");
  await place(page, "Potentiometer", hole(20, "b")[0] + 1, hole(20, "b")[1] - 2.2); await ticked(page, "knob"); await page.getByRole("button", { name: "Raspberry Pi 4", exact: true }).click();
  await expect(page.getByTestId("lab-panel")).toContainText("of 9 steps"); await ticked(page, "knob"); await expect(step(page, "chip")).toBeVisible(); await expect(editor(page)).toContainText("# Lab 4"); await shot(page, "lab4-pi");
});

test("a dangerous mistake still brings up the Lab TA, and the lab is one click away", async ({ page }) => {
  await guest(page); await start(page, "Light an LED", "Arduino Uno R3"); await place(page, "LED", hole(14, "g")[0] + 0.5, hole(14, "g")[1] - 1.15); await ticked(page, "led");
  await expect(page.getByRole("tab", { name: "Lab", exact: true })).toHaveAttribute("aria-selected", "true");
  await click(page, 15, 20); await click(page, 16, 20); // 5V straight to GND
  await expect(page.getByRole("tab", { name: /Lab TA/ })).toHaveAttribute("aria-selected", "true"); await expect(page.getByTestId("ta-panel")).toBeVisible();
  await page.getByRole("tab", { name: "Lab", exact: true }).click(); await expect(page.getByTestId("lab-panel")).toContainText("1 of 6 steps");
});

test("progress made as a guest moves into a new account", async ({ page }) => {
  await guest(page); await start(page, "Button light", "ESP32 DevKit"); await place(page, "Pushbutton", hole(24, "e")[0] + 1, hole(24, "e")[1] + 1.5); await ticked(page, "button"); await expect(page.getByTestId("save-status")).toContainText("Saved in this browser");
  await page.getByRole("button", { name: "Create account" }).click(); await expect(page).toHaveURL(/login/);
  await page.getByLabel("Email").fill(`lab${crypto.randomUUID()}@example.com`); await page.getByLabel("Password").fill("correct horse"); await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Move to my account" }).click(); await expect(page.locator("[data-lab=button]")).toContainText("1 of 5 steps"); await page.getByRole("button", { name: "Continue Button light" }).click(); await ready(page); await ticked(page, "button");
});

test("deleting something takes the lab back to that step, and undo or the help brings it forward", async ({ page }) => {
  await guest(page); await start(page, "Light an LED", "Arduino Uno R3"); await place(page, "LED", hole(14, "g")[0] + 0.5, hole(14, "g")[1] - 1.15); await ticked(page, "led");
  await place(page, "Resistor", hole(10, "i")[0] + 2, hole(10, "i")[1]); await ticked(page, "resistor"); await expect(page.getByTestId("lab-panel")).toContainText("2 of 6 steps");
  await page.locator("[data-type=led]").click({ force: true }); await page.keyboard.press("Delete"); await ticked(page, "led", false); await ticked(page, "resistor", false);
  await expect(step(page, "led").getByTestId("lab-back")).toContainText("The LED is missing. Put it back, or undo your last change."); await shot(page, "lab-back");
  await page.getByRole("button", { name: /^Undo/ }).click(); await ticked(page, "led"); await ticked(page, "resistor"); await expect(page.getByTestId("lab-back")).toHaveCount(0);
});

test("losing a wire while the board runs reopens the code steps too, and moving one doesn't flicker", async ({ page }) => {
  await guest(page); await start(page, "Make it blink", "Raspberry Pi Pico"); await showMe(page, "pin"); await page.locator("[data-wire]").first().click({ force: true }); await page.keyboard.press("Delete");
  await showMe(page, "pin"); await follow(page); await ticked(page, "pin");
  await write(page, "a.py", "from machine import Pin\nimport time\nled = Pin(15, Pin.OUT)\nwhile True:\n    led.toggle()\n    time.sleep(1)\n"); await run(page); await ticked(page, "blink");
  const flips = await page.evaluate(() => { const w = window as unknown as { flips: number }; w.flips = 0; new MutationObserver((all) => { w.flips += all.length; }).observe(document.querySelector("[data-step=pin]")!, { attributes: true, attributeFilter: ["data-done"] }); return w.flips; }); expect(flips).toBe(0);
  // The black wire's end goes from j24 to h24, the same row, and is held in the air for a moment on the way.
  const a = await at(page, ...hole(24, "j")), b = await at(page, ...hole(24, "h")), away = await at(page, ...hole(28, "c"));
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(away.x, away.y, { steps: 6 }); await page.waitForTimeout(400); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(1500);
  await expect(page.locator("[data-wire]")).toHaveCount(2); await shot(page, "lab-moved"); expect(await page.evaluate(() => (window as unknown as { flips: number }).flips)).toBe(0);
  await page.locator("[data-wire]").last().click({ force: true }); await page.keyboard.press("Delete"); await ticked(page, "pin", false); await ticked(page, "on", false); await ticked(page, "blink", false); await expect(step(page, "pin").getByTestId("lab-back")).toContainText("Nothing joins the resistor to GP15."); await shot(page, "lab-back-running");
  await showMe(page, "pin"); await follow(page); await ticked(page, "pin"); await ticked(page, "blink"); expect(await page.evaluate(() => (window as unknown as { flips: number }).flips)).toBe(2);
});
