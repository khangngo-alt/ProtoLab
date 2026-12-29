import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const template = async (page: Page, name: string) => {
  await page.goto("/"); await page.getByRole("button", { name: "Continue as guest" }).click();
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
};
const run = (page: Page) => page.getByRole("button", { name: "Run", exact: true }).click();
const panel = (page: Page) => page.getByTestId("signals");
const open = (page: Page) => page.getByRole("tab", { name: "Signals" }).click();
/** Zooms until one square is this many microseconds. */
async function square(page: Page, us: number) {
  for (let i = 0; i < 20; i++) {
    const now = Number(await panel(page).getAttribute("data-square"));
    if (now === us) return;
    await page.getByRole("button", { name: now > us ? "Zoom in in time" : "Zoom out in time" }).click();
  }
}
const lines = (page: Page) => page.getByRole("group", { name: /^Signals over time/ });
const reading = (page: Page) => page.getByTestId("signal-reading");
const point = async (page: Page, share: number, y: number) => { const b = (await lines(page).boundingBox())!; await page.mouse.move(b.x + b.width * share, b.y + y); };

test("PWM explorer: the pulses can be seen, paused, measured and scrolled", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await template(page, "PWM explorer");
  await open(page);
  await expect(panel(page)).toContainText("Press Run");
  await run(page);
  await expect(panel(page).getByRole("button", { name: /^9/ })).toContainText("yellow LED");
  await page.waitForTimeout(500); await shot(page, "pwm-wide");
  await square(page, 1000);
  await page.waitForTimeout(200);
  await panel(page).getByRole("button", { name: "Pause" }).click();
  await point(page, 0.12, 16);
  await expect(reading(page)).toContainText(/(HIGH|LOW) for \d+(\.\d+)? (µs|ms), 490 Hz, HIGH (25|50)% of the time/);
  await shot(page, "pwm");
  const from = Number(await panel(page).getAttribute("data-from")), b = (await lines(page).boundingBox())!;
  await page.waitForTimeout(150); expect(Number(await panel(page).getAttribute("data-from"))).toBe(from);
  await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.62, b.y + 16, { steps: 4 }); await page.mouse.up();
  expect(from - Number(await panel(page).getAttribute("data-from"))).toBeGreaterThan(4000);
  await panel(page).getByRole("button", { name: "Resume" }).click();
  // Picking a row rings its pin on the bench.
  await panel(page).getByRole("button", { name: /^9/ }).click(); await expect(page.locator("[data-marked=D9]")).toBeVisible();
  await shot(page, "marked");
  await page.getByRole("tab", { name: "Plotter" }).click(); await expect(page.locator("[data-marked]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("I2C detective: messages are readable, and pins can be hidden", async ({ page }) => {
  await template(page, "I2C detective");
  await run(page); await page.waitForTimeout(1500);
  await open(page); // opened late, it still has the start
  await expect(panel(page).getByRole("button", { name: /^A4/ })).toBeVisible();
  await shot(page, "bus-wide");
  await panel(page).getByLabel("Pin to wait for").selectOption("A4"); await panel(page).getByLabel("Change to wait for").selectOption("0");
  await expect(panel(page).getByRole("status")).toContainText(/Caught at/);
  await square(page, 200); await shot(page, "bus");
  await square(page, 50); await shot(page, "bus-near");
  await lines(page).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
  await expect(reading(page)).toContainText(/A\d|\d/);
  await panel(page).getByRole("button", { name: /^Pins/ }).click(); await panel(page).getByRole("checkbox", { name: /^A5/ }).uncheck();
  await expect(panel(page).getByRole("button", { name: /^A5/ })).toHaveCount(0); await expect(panel(page).getByRole("button", { name: /^Pins/ })).toContainText("/");
  await shot(page, "pins");
});

test("the trigger catches a ten microsecond ping, and the keyboard works", async ({ page }) => {
  await template(page, "Parking sensor");
  await open(page); await run(page);
  await expect(panel(page).getByRole("button", { name: /Trig/ })).toBeVisible();
  await square(page, 5);
  const trig = (await panel(page).getByRole("button", { name: /Trig/ }).locator(".font-mono").innerText()).trim();
  await panel(page).getByLabel("Pin to wait for").selectOption(`D${trig}`);
  await expect(panel(page).getByRole("status")).toContainText("Caught at");
  await shot(page, "ping");
  await lines(page).focus();
  const row = (await panel(page).getByRole("button").filter({ has: page.locator("span.font-mono") }).allInnerTexts()).findIndex((t) => t.startsWith(trig));
  for (let i = 0; i < row; i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight");
  await expect(reading(page)).toContainText(/HIGH for 1\d(\.\d+)? µs/);
  await page.keyboard.press("-"); await expect(panel(page)).toHaveAttribute("data-square", "10");
  await page.keyboard.press("Space"); await expect(panel(page).getByRole("button", { name: "Pause" })).toBeVisible();
});

test("a narrow window still reaches every tab", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await template(page, "Weather screen"); await run(page); await open(page);
  await expect(panel(page).getByRole("button", { name: /^2/ })).toBeVisible();
  await page.waitForTimeout(400); await shot(page, "narrow");
  await page.getByRole("tab", { name: /Lab TA/ }).click(); await expect(page.getByTestId("ta-panel")).toBeVisible();
});

test("the terminal explains a pin, and the tab goes on after a stop", async ({ page }) => {
  await template(page, "PWM explorer");
  await page.getByRole("tab", { name: "Terminal" }).click();
  await page.getByLabel("Message to the TA").fill("what is pin 9 doing?"); await page.keyboard.press("Enter");
  await expect(page.getByRole("tabpanel")).toContainText("Pin 9 (yellow LED) uses PWM");
  await shot(page, "terminal");
  await open(page); await run(page); await expect(panel(page).getByRole("button", { name: /^9/ })).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(panel(page).getByRole("button", { name: /^9/ })).toBeVisible(); // still there to look at
  await panel(page).getByRole("button", { name: "Pause" }).click(); await run(page);
  await expect(panel(page).getByRole("button", { name: "Pause" })).toBeVisible(); // a new run is live again
});
