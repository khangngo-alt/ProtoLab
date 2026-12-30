import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const guest = async (page: Page) => { await page.goto("/"); await page.getByRole("button", { name: "Continue as guest" }).click(); };
const template = async (page: Page, name: string) => {
  await guest(page);
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
};
const run = (page: Page) => page.getByRole("button", { name: "Run", exact: true }).click();
async function to(page: Page, x: number, y: number) {
  const p = await page.evaluate(([gx, gy]) => { const q = new DOMPoint(gx * 10, gy * 10).matrixTransform(document.querySelector<SVGGElement>("[data-testid=workbench] svg > g")!.getScreenCTM()!); return { x: q.x, y: q.y }; }, [x, y]);
  await page.mouse.move(p.x, p.y, { steps: 5 });
}
const middle = async (page: Page, selector: string) => { const b = (await page.locator(selector).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const num = async (page: Page, selector: string, attr: string) => Number(await page.locator(selector).getAttribute(attr));

test("parking sensor: dragging the object closer changes the reading and the beeps", async ({ page }) => {
  await template(page, "Parking sensor");
  await run(page);
  await page.getByRole("tab", { name: "Plotter" }).click();
  await expect(page.locator("[data-series]")).toContainText(/^(49|50)$/);
  await shot(page, "parking");
  const at = await middle(page, "[data-key=cm]");
  await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x, at.y - 400, { steps: 6 });
  await expect(page.locator("[data-key=cm]")).toContainText("Nothing");
  await expect(page.locator("[data-series]")).toContainText("400");
  await expect(page.locator("[data-part=buzzer1] [data-hz]")).toHaveCount(0);
  await page.mouse.move(at.x, at.y + 300, { steps: 6 }); await page.mouse.up();
  await expect(page.locator("[data-key=cm]")).toContainText("2 cm");
  await expect(page.locator("[data-part=buzzer1] [data-hz]")).toHaveAttribute("data-hz", "1000");
});

test("servo: the arm follows the knob, from the keyboard too", async ({ page }) => {
  await template(page, "Knob-controlled servo");
  await run(page);
  await expect.poll(() => num(page, "[data-part=servo1] [data-angle]", "data-angle")).toBeGreaterThan(80);
  const k = await middle(page, "[data-part=knob1] [data-dial]");
  await page.mouse.click(k.x, k.y);
  await page.getByRole("slider", { name: "Position" }).focus(); await page.keyboard.press("Home");
  await expect.poll(() => num(page, "[data-part=servo1] [data-angle]", "data-angle")).toBeLessThan(3);
  await shot(page, "servo");
  await page.keyboard.press("End");
  await expect.poll(() => num(page, "[data-part=servo1] [data-angle]", "data-angle")).toBeGreaterThan(176);
});

test("motion alarm: waits for the warm-up, then a wave sets it off", async ({ page }) => {
  await template(page, "Motion alarm");
  await run(page);
  await expect(page.locator("[data-key=wave]")).toContainText("Warming up");
  await expect(page.locator("[data-key=wave]")).toContainText("Wave at it", { timeout: 8000 });
  const w = await middle(page, "[data-key=wave]"); await page.mouse.click(w.x, w.y);
  await expect(page.locator("[data-part=sensor1] [data-motion]")).toHaveAttribute("data-motion", "1");
  await expect.poll(() => num(page, "[data-part=led1] [data-brightness]", "data-brightness")).toBeGreaterThan(0.5);
  await shot(page, "alarm");
});

test("temperature fan: starts when the room gets hot", async ({ page }) => {
  await template(page, "Temperature fan");
  await run(page);
  await page.waitForTimeout(300);
  expect(await num(page, "[data-part=fan1] [data-speed]", "data-speed")).toBe(0);
  const t = (await page.locator("[data-key=temp]").boundingBox())!;
  await page.mouse.move(t.x + t.width * 0.4, t.y + t.height / 2); await page.mouse.down(); await page.mouse.move(t.x + t.width * 0.6, t.y + t.height / 2, { steps: 4 }); await page.mouse.up();
  await expect.poll(() => num(page, "[data-part=fan1] [data-speed]", "data-speed"), { timeout: 8000 }).toBeGreaterThan(0.4);
  await shot(page, "fan");
});

test("wired by hand: a motor on 5V restarts the board, and the TA says why", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await guest(page);
  await page.getByRole("button", { name: "New project" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno" }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  await page.getByRole("button", { name: "DC motor", exact: true }).click();
  await page.getByRole("button", { name: "Fit to screen" }).click();
  const m = await page.locator("[data-type=dc-motor]").evaluate((g) => { const [, x, y] = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.getAttribute("transform")!)!; return { x: Number(x) / 10, y: Number(y) / 10 }; });
  await run(page);
  // 5V is the fifth hole of the lower header's first block, and GND is beside it.
  const five = await page.evaluate(() => { const t = [...document.querySelectorAll("[data-type=arduino-uno] text")].find((e) => e.textContent === "5V")!.getBoundingClientRect(); return { x: t.x + t.width / 2, y: t.y + t.height / 2 }; });
  expect(five.x).toBeGreaterThan(0);
  const { x: px, y: py } = await page.evaluate(() => ({ x: 15, y: 20 }));
  await to(page, px, py); await page.mouse.down(); await page.mouse.up(); await to(page, m.x, m.y); await page.mouse.down(); await page.mouse.up();
  await to(page, px + 1, py); await page.mouse.down(); await page.mouse.up(); await to(page, m.x + 2, m.y); await page.mouse.down(); await page.mouse.up();
  await expect(page.locator("[data-wire]")).toHaveCount(2);
  await expect(page.getByTestId("restarting")).toBeVisible();
  await page.getByRole("tab", { name: /Lab TA/ }).click();
  await expect(page.getByTestId("ta-panel")).toContainText("needs more than the board can give");
  await shot(page, "restart");
  expect(errors).toEqual([]);
});

test("every new part can be placed", async ({ page }) => {
  await guest(page);
  await page.getByRole("button", { name: "New project" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno" }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  for (const name of ["Servo motor", "DC motor", "L298N motor driver", "Distance sensor (HC-SR04)", "Temperature sensor (DHT11/22)", "Motion sensor (PIR)"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("region", { name: "Selected item" })).toContainText(name);
  }
  await page.getByRole("button", { name: "Fit to screen" }).click();
  await shot(page, "all-motion");
});
