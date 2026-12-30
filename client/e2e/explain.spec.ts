import { expect, test, type Page } from "@playwright/test";

const guest = async (page: Page) => { await page.goto("/"); await page.getByRole("button", { name: "Continue as guest" }).click(); };
const open = async (page: Page, name: string) => { await guest(page); await page.getByRole("button", { name: new RegExp(`^${name}`) }).click(); await expect(page.getByTestId("workbench")).toBeVisible(); };
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const card = (page: Page) => page.getByTestId("part-page"), tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const errors = (page: Page) => { const seen: string[] = []; page.on("pageerror", (e) => seen.push(e.message)); page.on("console", (m) => { if (m.type() === "error") seen.push(m.text()); }); return seen; };

test("a page opens from the parts list, closes to the tab it came from, and its example runs without touching the project", async ({ page }) => {
  const bad = errors(page); await open(page, "Pico dimmer"); await tab(page, "Serial monitor").click();
  await page.getByRole("button", { name: "Explain Servo motor" }).click(); await expect(tab(page, "Explain")).toHaveAttribute("aria-selected", "true");
  await expect(card(page)).toContainText("How to wire it with a Raspberry Pi Pico"); await expect(card(page)).toContainText("GP15"); await shot(page, "explain-bench");
  await page.getByRole("button", { name: "Hide code" }).click(); await shot(page, "explain-tall"); await page.getByRole("button", { name: "Show code" }).click();
  await page.getByRole("button", { name: "Close this page" }).click(); await expect(tab(page, "Serial monitor")).toHaveAttribute("aria-selected", "true"); await expect(tab(page, "Explain")).toHaveCount(0);

  await page.getByRole("button", { name: "Explain Servo motor" }).click(); const before = page.url();
  await card(page).getByText("Every pin").click(); await expect(card(page)).toContainText("Takes a pulse 50 times a second");
  await card(page).getByRole("button", { name: "Try it in a new project" }).click(); await expect(page.getByLabel("Project name")).toHaveValue("Try it: Servo motor"); expect(page.url()).not.toBe(before);
  await expect(card(page)).toContainText("This is the finished example"); await page.getByRole("button", { name: "Fit to screen" }).click(); await shot(page, "explain-example");
  await page.getByRole("button", { name: "Run", exact: true }).click(); await expect(page.getByRole("button", { name: "Stop" })).toBeVisible(); await page.waitForTimeout(800); await expect(page.getByTestId("code-error")).toHaveCount(0);
  await page.getByRole("button", { name: "Stop" }).click(); await page.goBack(); await expect(page.getByLabel("Project name")).toHaveValue("Pico dimmer"); await expect(card(page)).toHaveCount(0);
  await page.getByRole("button", { name: "My projects" }).click(); await expect(page.getByRole("link", { name: "Try it: Servo motor" })).toBeVisible(); expect(bad).toEqual([]);
});

test("the card of a selected part, a lab step and the Terminal all open the same page", async ({ page }) => {
  await guest(page); await page.getByRole("button", { name: "Start: Light an LED" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno" }).click();
  await page.getByRole("button", { name: "What is an LED?" }).click(); await expect(card(page)).toHaveAttribute("data-part", "led");
  await page.getByRole("button", { name: "Close this page" }).click(); await expect(tab(page, "Lab")).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Resistor", exact: true }).click(); await page.getByRole("button", { name: "Explain this" }).click(); await expect(card(page)).toHaveAttribute("data-part", "resistor"); await shot(page, "explain-card");
  await tab(page, "Terminal").click(); await page.getByLabel("Message to the TA").fill("how do I wire a servo?"); await page.keyboard.press("Enter");
  await expect(page.getByTestId("chat-ta").last()).toContainText("Red: 5V"); await shot(page, "explain-terminal");
  await page.getByRole("button", { name: "Open its page" }).click(); await expect(card(page)).toHaveAttribute("data-part", "servo"); await page.getByRole("button", { name: "Close this page" }).click(); await expect(tab(page, "Terminal")).toHaveAttribute("aria-selected", "true");
});

test("something dangerous still brings up the Lab TA", async ({ page }) => {
  await open(page, "Blink"); await page.getByRole("button", { name: "Explain LED", exact: true }).click(); await expect(card(page)).toBeVisible();
  // Taking the resistor's value down to almost nothing burns the LED.
  await page.locator("[data-part=r1], [data-id=r1]").first().click({ force: true }); await page.getByLabel("Resistance").fill("1"); await page.getByLabel("Resistance").press("Enter");
  await expect(page.getByRole("tab", { name: /Lab TA/ })).toHaveAttribute("aria-selected", "true");
});

test("the parts library searches, remembers the board, and works from the keyboard", async ({ page }) => {
  const bad = errors(page); await guest(page); const lib = page.getByRole("region", { name: "Parts library" }); await lib.scrollIntoViewIfNeeded(); await shot(page, "library");
  await lib.getByLabel("Show wiring for").selectOption({ label: "ESP32 DevKit" }); await lib.getByRole("searchbox").fill("weather"); await expect(lib.getByRole("listitem")).toHaveCount(1); await lib.getByRole("searchbox").fill("zzz"); await expect(lib).toContainText('No part matches "zzz"');
  await lib.getByRole("searchbox").fill("touch"); await lib.getByRole("button", { name: "Touch pad" }).focus(); await page.keyboard.press("Enter"); await expect(page.getByRole("dialog", { name: "Touch pad" })).toContainText("GPIO4"); await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(lib.getByRole("button", { name: "Touch pad" })).toBeFocused();
  await page.reload(); await expect(lib.getByLabel("Show wiring for")).toHaveValue("esp32-devkit");
  await lib.getByRole("button", { name: "OLED screen" }).click(); await expect(page.getByRole("dialog")).toContainText("GPIO21"); await shot(page, "library-page");
  await page.getByRole("dialog").getByRole("button", { name: "Try it in a new project" }).click(); await expect(page.getByLabel("Project name")).toHaveValue("Try it: OLED screen"); await expect(card(page)).toContainText("This is the finished example"); expect(bad).toEqual([]);
});

test("a part that needs another board says so", async ({ page }) => {
  await open(page, "Blink"); await page.getByRole("button", { name: "Explain Touch pad" }).click(); await expect(card(page)).toContainText("This one uses an ESP32 DevKit. Of the boards here, only an ESP32 can feel a touch.");
  await card(page).getByRole("button", { name: "Try it in a new project" }).click(); await expect(page.getByLabel("Project name")).toHaveValue("Try it: Touch pad"); await expect(page.getByRole("radio", { name: "C++" })).toBeChecked();
});

test("every page fits its panel", async ({ page }) => {
  test.skip(!process.env.SHOTS, "Only for looking at"); await guest(page); await page.setViewportSize({ width: 1200, height: 1800 });
  const lib = page.getByRole("region", { name: "Parts library" });
  for (const name of [/^Arduino Uno/, /^Raspberry Pi 4/, "LCD screen (16 pins)", "Distance sensor (HC-SR04)", "Half-size breadboard", "L298N motor driver"]) {
    await lib.getByRole("button", { name, exact: true }).click(); await page.getByRole("dialog").locator("summary").evaluateAll((all) => all.forEach((s) => (s as HTMLElement).click()));
    await page.getByRole("dialog").screenshot({ path: `${process.env.SHOTS}/page-${String(name).replace(/\W+/g, "-")}.png` }); await page.keyboard.press("Escape");
  }
});
