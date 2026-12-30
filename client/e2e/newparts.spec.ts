import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const template = async (page: Page, name: string) => {
  await page.goto("/"); await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible(); await page.getByRole("button", { name: "Fit to screen" }).click();
};
// A press before the sketch has started listening is lost, as on a real board.
const run = async (page: Page) => { await page.getByRole("button", { name: "Run", exact: true }).click(); await expect(page.getByRole("button", { name: "Stop" })).toBeVisible(); await page.waitForTimeout(500); };
const num = async (page: Page, selector: string, attr: string) => Number(await page.locator(selector).getAttribute(attr));

test("the transistor fan spins", async ({ page }) => {
  await template(page, "Transistor fan"); await shot(page, "fan"); await run(page);
  await expect.poll(() => num(page, "[data-part=fan1] [data-speed]", "data-speed")).toBeGreaterThan(0.4);
});
test("clicking the remote on the bench switches the light, and holding + brightens it", async ({ page }) => {
  await template(page, "Remote-controlled light"); await run(page);
  const light = () => num(page, "[data-part=led1] [data-brightness]", "data-brightness"), key = (code: number) => page.locator(`[data-control=remote1][data-key="key:${code}"]`);
  await expect(key(69)).toBeVisible(); await key(69).click(); await expect.poll(light).toBeGreaterThan(0.1); await shot(page, "remote");
  const was = await light(), b = (await key(70).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await expect.poll(light).toBeGreaterThan(was + 0.2); await page.mouse.up();
  await key(69).click(); await expect.poll(light).toBeLessThan(0.02);
});
test("the remote works from the keyboard too, in Python", async ({ page }) => {
  await template(page, "Remote-controlled light"); await page.getByRole("radio", { name: "Python" }).or(page.getByRole("button", { name: "Python", exact: true })).first().click();
  await run(page); await page.locator("[data-part=remote1] circle").first().click({ force: true });
  const power = page.getByRole("group", { name: "Remote" }).getByRole("button", { name: "power" }); await power.focus(); await page.keyboard.press("Enter");
  await expect.poll(() => num(page, "[data-part=led1] [data-brightness]", "data-brightness")).toBeGreaterThan(0.1); await shot(page, "remote-keys");
});
test("the stepper dial turns to the number pressed", async ({ page }) => {
  await template(page, "Stepper dial"); await shot(page, "dial-still"); await run(page);
  await page.locator('[data-control=remote1][data-key="key:24"]').click();
  await expect.poll(() => num(page, "[data-part=dial1] [data-angle]", "data-angle"), { timeout: 15_000 }).toBe(72); await shot(page, "dial");
});
for (const [part, type] of [["AA battery pack", "battery-aa"], ["Buck converter (LM2596)", "buck"], ["NPN transistor (PN2222)", "npn"], ["Stepper motor (28BYJ-48)", "stepper"], ["ULN2003 stepper driver", "uln2003"], ["IR receiver with remote", "ir-receiver"]]) test(`${part}: its example opens from its page and runs`, async ({ page }) => {
  await template(page, "Blink"); await page.getByRole("button", { name: `Explain ${part}` }).click();
  const card = page.getByTestId("part-page"); await expect(card).toHaveAttribute("data-part", type); await card.getByRole("button", { name: "Try it in a new project" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue(`Try it: ${part}`); await page.getByRole("button", { name: "Fit to screen" }).click(); await run(page);
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible(); await page.waitForTimeout(700); await expect(page.getByTestId("code-error")).toHaveCount(0); await shot(page, `page-${type}`);
});
