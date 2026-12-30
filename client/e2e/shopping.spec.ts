import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("the shopping list follows the bench and saves as a spreadsheet", async ({ page }) => {
  await page.goto("/"); await page.getByRole("button", { name: /^Blink/ }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  await expect(page.getByRole("tab", { name: "Shopping" })).toBeInViewport({ ratio: 1 }); // without scrolling
  await page.getByRole("tab", { name: "Signals" }).focus(); await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Shopping" })).toBeInViewport({ ratio: 1 });
  const list = page.getByTestId("shopping-list"), row = (name: string) => list.getByRole("row", { name });
  await expect(row("Resistor, 220 Ω")).toContainText("1x"); await expect(row("Arduino Uno")).toContainText("$10-28");
  const total = await page.getByTestId("shopping-total").textContent();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/shopping.png` });

  await page.getByRole("button", { name: "Resistor", exact: true }).click();
  await expect(row("Resistor, 220 Ω")).toContainText("2x"); await expect(page.getByTestId("shopping-total")).not.toHaveText(total!);
  await page.getByLabel("Resistance").fill("10k"); await page.keyboard.press("Enter");
  await expect(row("Resistor, 220 Ω")).toContainText("1x"); await expect(row("Resistor, 10 kΩ")).toContainText("1x");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row("Resistor, 10 kΩ")).toHaveCount(0); await expect(page.getByTestId("shopping-total")).toHaveText(total!);

  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
  expect(file.suggestedFilename()).toBe("Blink parts.csv");
  const text = await readFile(await file.path(), "utf8");
  expect(text).toContain('1,"Resistor, 220 Ω"'); expect(text).toContain("Estimated total");
});
