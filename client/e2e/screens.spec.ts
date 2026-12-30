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
const click = async (page: Page, x: number, y: number) => { await to(page, x, y); await page.mouse.down(); await page.mouse.up(); };
const lcd = (page: Page) => page.locator("[data-part=lcd1] [data-screen]");
const picture = (page: Page) => page.locator("[data-part=screen1] image").getAttribute("href");

test("templates are grouped by how hard they are to set up", async ({ page }) => {
  await guest(page);
  for (const [level, name] of [["Beginner", "Blink"], ["Intermediate", "Weather screen"], ["Advanced", "Reaction game"]]) {
    const group = page.getByRole("region", { name: `${level} templates` });
    await expect(group.getByRole("button", { name: new RegExp(`^${name}`) })).toContainText(new RegExp(`${level}, \\d+ wires`));
  }
  await expect(page.locator("[data-level]")).toHaveCount(29);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/levels.png`, fullPage: true });
});

test("weather screen: shows the reading, and follows the slider", async ({ page }) => {
  await template(page, "Weather screen");
  await run(page);
  await expect(lcd(page)).toHaveAttribute("data-screen", "Temp: 22.0°C\nHumidity: 45%");
  await shot(page, "weather");
  const t = (await page.locator("[data-key=temp]").boundingBox())!;
  await page.mouse.move(t.x + t.width * 0.4, t.y + t.height / 2); await page.mouse.down(); await page.mouse.move(t.x + t.width * 0.6, t.y + t.height / 2, { steps: 4 }); await page.mouse.up();
  await expect(lcd(page)).toHaveAttribute("data-screen", /^Temp: [34]\d\.0°C/, { timeout: 8000 });
});

test("distance display: draws a new picture as the object moves", async ({ page }) => {
  await template(page, "Distance display");
  await run(page);
  await expect(page.locator("[data-part=screen1] image")).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, "distance");
  const before = await picture(page), b = (await page.locator("[data-key=cm]").boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y - 60, { steps: 4 }); await page.mouse.up();
  await expect.poll(() => picture(page)).not.toBe(before);
});

test("tilt level: dragging the pad tilts the sensor and moves the bubble, from the keyboard too", async ({ page }) => {
  await template(page, "Tilt level");
  await run(page);
  await expect(page.locator("[data-part=screen1] image")).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, "tilt-flat");
  const flat = await picture(page), b = (await page.locator("[data-key=tilt]").boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + b.width * 0.25, y - b.height * 0.15, { steps: 4 });
  await expect(page.locator("[data-part=sensor1] [data-tilt]")).toHaveAttribute("data-tilt", /^[3-6]\d,[1-4]\d$/);
  await expect.poll(() => picture(page)).not.toBe(flat);
  await page.waitForTimeout(150);
  await shot(page, "tilt");
  await page.mouse.up();
  const s = (await page.locator("[data-part=sensor1] [data-tilt]").boundingBox())!; await page.mouse.click(s.x + s.width / 2, s.y + s.height / 2);
  await page.getByRole("slider", { name: "Tilt right" }).focus(); await page.keyboard.press("Home");
  await expect(page.locator("[data-part=sensor1] [data-tilt]")).toHaveAttribute("data-tilt", /^-90,/);
});

test("reaction game: a whole round, and the knob sets the contrast", async ({ page }) => {
  await template(page, "Reaction game");
  await run(page);
  await expect(lcd(page)).toHaveAttribute("data-screen", "Press to start\n");
  await shot(page, "game");
  const b = (await page.locator("[data-part=button1]").boundingBox())!;
  const press = async () => { await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up(); };
  await press();
  await expect(lcd(page)).toHaveAttribute("data-screen", "Wait for it...\n");
  await expect(lcd(page)).toHaveAttribute("data-screen", "NOW!\n", { timeout: 6000 });
  await press();
  await expect(lcd(page)).toHaveAttribute("data-screen", /^Your time:\n\d+ ms$/);
  const contrast = async () => Number(await lcd(page).getAttribute("data-contrast"));
  expect(await contrast()).toBeGreaterThan(0.9);
  const k = (await page.locator("[data-part=knob1] [data-dial]").boundingBox())!; await page.mouse.click(k.x + k.width / 2, k.y + k.height / 2);
  await page.getByRole("slider", { name: "Position" }).focus(); await page.keyboard.press("End");
  await expect.poll(contrast).toBeLessThan(0.05);
});

test("wired by hand: swapped I2C wires are found and fixed, then the terminal writes to the screen", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await guest(page);
  await page.getByRole("button", { name: "New project" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno" }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  await page.getByRole("button", { name: "LCD screen (I2C)", exact: true }).click();
  await page.getByRole("button", { name: "Fit to screen" }).click();
  const m = await page.locator("[data-type=lcd-i2c]").evaluate((g) => { const [, x, y] = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.getAttribute("transform")!)!; return { x: Number(x) / 10, y: Number(y) / 10 }; });
  // GND, 5V, then A4 and A5 the wrong way round.
  for (const [pin, leg] of [[16, 0], [15, 1], [25, 2], [24, 3]]) { await click(page, pin, 20); await click(page, m.x, m.y + leg); }
  await expect(page.locator("[data-wire]")).toHaveCount(4);
  await page.getByRole("tab", { name: /Lab TA/ }).click();
  await expect(page.getByTestId("ta-panel")).toContainText("SDA and SCL are swapped");
  await shot(page, "swapped");
  await page.getByRole("button", { name: "Swap them for me" }).click();
  await expect(page.getByTestId("ta-panel")).not.toContainText("SDA and SCL are swapped");
  await page.getByRole("tab", { name: "Terminal" }).click();
  await page.getByLabel("Message to the TA").fill("write Hello there on the screen"); await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Use this code" }).click();
  await run(page);
  await expect(page.locator("[data-type=lcd-i2c] [data-screen]")).toHaveAttribute("data-screen", "Hello there\n");
  await shot(page, "by-hand");
  expect(errors).toEqual([]);
});

test("every new part can be placed", async ({ page }) => {
  await guest(page);
  await page.getByRole("button", { name: "New project" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno" }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  for (const name of ["LCD screen (I2C)", "LCD screen (16 pins)", "OLED screen", "Tilt sensor (MPU6050)"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("region", { name: "Selected item" })).toContainText(name);
  }
  await page.getByRole("button", { name: "Fit to screen" }).click();
  await shot(page, "all-screens");
});
