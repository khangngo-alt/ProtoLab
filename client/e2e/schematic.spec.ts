import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const template = async (page: Page, name: string) => { await page.goto("/"); await page.getByRole("button", { name: new RegExp(`^${name}`) }).click(); await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible(); };
const view = (page: Page, name: "Breadboard" | "Schematic") => page.getByRole("radio", { name, exact: true }).click();
const spot = async (page: Page, selector: string) => { const b = (await page.locator(selector).first().boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const symbols = (page: Page) => page.locator("[data-symbol]");

test("blink as a schematic, and it stays after a reload", async ({ page }) => {
  await template(page, "Blink"); await view(page, "Schematic"); await expect(symbols(page)).toHaveCount(3); await expect(page.getByTestId("schematic")).toContainText("220 Ω"); await shot(page, "sch-blink");
  await expect(page).toHaveURL(/view=schematic/); await page.reload(); await expect(symbols(page)).toHaveCount(3);
  await page.getByRole("button", { name: "Run", exact: true }).click(); await expect(page.locator("[data-glow]")).toHaveCount(1); await shot(page, "sch-blink-on");
  await view(page, "Breadboard"); await expect(page.getByTestId("workbench")).toBeVisible();
});
test("a part added, wired and deleted in the schematic changes the breadboard, and undo takes it back", async ({ page }) => {
  await template(page, "Blink"); const wires = await page.locator("[data-wire]").count(), parts = await page.locator("[data-part]").count(); await view(page, "Schematic");
  const uno = await spot(page, "[data-terminal$='.D7']"); await page.getByRole("button", { name: "Active buzzer", exact: true }).click(); await expect(symbols(page)).toHaveCount(4);
  expect(await spot(page, "[data-terminal$='.D7']")).toEqual(uno);
  const leg = await spot(page, "[data-terminal^='buzzer-active'][data-terminal$='.P']"), d7 = await spot(page, "[data-terminal$='.D7']");
  await page.mouse.move(d7.x, d7.y); await page.mouse.down(); await page.mouse.move(leg.x, leg.y, { steps: 5 }); await page.mouse.up(); await expect(page.locator("[data-net-wire]")).toHaveCount(3);
  const n = await spot(page, "[data-terminal^='buzzer-active'][data-terminal$='.N']"), gnd = await spot(page, "[data-terminal$='.GND1']"); await page.mouse.click(n.x, n.y); await page.mouse.click(gnd.x, gnd.y); await expect(page.locator("[data-flag=gnd]")).toHaveCount(3); await shot(page, "sch-added");
  await view(page, "Breadboard"); await expect(page.locator("[data-part]")).toHaveCount(parts + 1); await expect(page.locator("[data-wire]")).toHaveCount(wires + 2); await shot(page, "sch-added-bench");
  await view(page, "Schematic"); const mid = await spot(page, "[data-symbol^='buzzer-active']"); await page.mouse.click(mid.x, mid.y); await page.keyboard.press("Delete"); await expect(symbols(page)).toHaveCount(3);
  await page.getByRole("button", { name: "Undo" }).click(); await expect(symbols(page)).toHaveCount(4); await expect(page.locator("[data-net-wire]")).toHaveCount(3);
});
test("dragging a symbol moves only that one, and Tidy up arranges it again", async ({ page }) => {
  await template(page, "Traffic light"); const bench = await page.locator("[data-part]").evaluateAll((all) => all.map((x) => x.outerHTML.length)); await view(page, "Schematic"); await shot(page, "sch-traffic");
  const uno = await spot(page, "[data-terminal$='.D7']"), led = "[data-symbol]:not([data-symbol^=uno]):has-text('D2')", at = await spot(page, led); await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 60, at.y + 90, { steps: 6 }); await page.mouse.up();
  const now = await spot(page, led); expect(Math.abs(now.y - at.y - 90)).toBeLessThan(15); expect(await spot(page, "[data-terminal$='.D7']")).toEqual(uno); await shot(page, "sch-dragged");
  await page.getByRole("button", { name: "Tidy up" }).click(); await expect(page.getByRole("button", { name: "Tidy up" })).toHaveCount(0);
  await view(page, "Breadboard"); expect(await page.locator("[data-part]").evaluateAll((all) => all.map((x) => x.outerHTML.length))).toEqual(bench);
});
test("a wire can be taken out, and two legs in one row say why they can't be parted", async ({ page }) => {
  await template(page, "Blink"); const wires = await page.locator("[data-wire]").count(); await view(page, "Schematic");
  const flag = await spot(page, "[data-flag-of^='uno'] [data-flag], [data-flag-of*='GND1'] [data-flag]"); await page.mouse.click(flag.x, flag.y); await page.getByRole("button", { name: "Disconnect" }).click(); await expect(page.locator("[data-flag=gnd]")).toHaveCount(0);
  const mid = await page.locator("[data-net-wire^='led']").first().evaluate((el) => { const p = el.querySelector("path")!, q = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM()!); return { x: q.x, y: q.y }; });
  await page.mouse.click(mid.x, mid.y); await page.keyboard.press("Delete"); await expect(page.getByTestId("schematic-note")).toContainText("share a row"); await shot(page, "sch-row");
  await view(page, "Breadboard"); expect(await page.locator("[data-wire]").count()).toBeLessThan(wires);
});
test("the button works in the schematic, and the picture saves", async ({ page }) => {
  await template(page, "Button and LED"); await view(page, "Schematic"); await page.getByRole("button", { name: "Run", exact: true }).click(); await page.waitForTimeout(400);
  const b = await spot(page, "[data-symbol]:has-text('SW1')"); await page.mouse.move(b.x, b.y); await page.mouse.down(); await expect(page.locator("[data-glow]")).toHaveCount(1); await page.mouse.up(); await expect(page.locator("[data-glow]")).toHaveCount(0);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save picture" }).click()]); expect(file.suggestedFilename()).toBe("Button and LED schematic.png"); if (process.env.SHOTS) await file.saveAs(`${process.env.SHOTS}/sch-saved.png`);
});
test("busier circuits", async ({ page }) => { test.skip(!process.env.SHOTS, "Only for looking at"); for (const name of ["Stepper dial", "Digit counter", "Pi knob dimmer", "Transistor fan", "Reaction game", "Night light"]) { await template(page, name); await view(page, "Schematic"); await expect(symbols(page).first()).toBeVisible(); await shot(page, `sch-${name.replaceAll(" ", "-")}`); } });
