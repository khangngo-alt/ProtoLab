import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
async function to(page: Page, [x, y]: readonly [number, number]) {
  const p = await page.evaluate(([gx, gy]) => { const q = new DOMPoint(gx * 10, gy * 10).matrixTransform(document.querySelector<SVGGElement>("[data-testid=workbench] svg > g")!.getScreenCTM()!); return { x: q.x, y: q.y }; }, [x, y]);
  await page.mouse.move(p.x, p.y, { steps: 6 });
}
async function drag(page: Page, a: readonly [number, number], b: readonly [number, number]) { await to(page, a); await page.mouse.down(); await to(page, b); await page.mouse.up(); }
async function click(page: Page, a: readonly [number, number]) { await to(page, a); await page.mouse.down(); await page.mouse.up(); }
const hole = (col: number, row: string) => [-2 + col, -26 + { a: 5, b: 6, c: 7 }[row]!] as const;
const D13 = [11.4, 1] as const, D12 = [12.4, 1] as const, GND = [10.4, 1] as const, EMPTY = [-20, -10] as const;
const wires = (page: Page) => page.locator("[data-wire]");

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await page.getByRole("button", { name: /^Blink/ }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  await expect(wires(page)).toHaveCount(2);
});

test("dragging the black wire over a row moves it, and the TA follows along", async ({ page }) => {
  const ta = page.getByTestId("ta-panel");
  await to(page, hole(14, "b")); await page.mouse.down(); await to(page, hole(15, "b"));
  await shot(page, "wire-drag");
  await page.mouse.up();
  await expect(wires(page)).toHaveCount(2);
  await expect(ta).toContainText("Your black wire is one row off");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(ta).toContainText("I don't see a problem");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(ta).toContainText("one row off");
  await drag(page, hole(15, "b"), hole(14, "b"));
  await expect(page.getByTestId("ta-reply")).toContainText("That's it.");
  await expect(wires(page)).toHaveCount(2);
});

test("a slip or Esc puts the wire back, with nothing to undo", async ({ page }) => {
  const undo = page.getByRole("button", { name: "Undo" });
  await to(page, hole(14, "b")); await page.mouse.down(); await to(page, EMPTY);
  await expect(page.getByTestId("moving-wire")).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText("Esc cancels")).toHaveCount(0);
  await expect(wires(page)).toHaveCount(2); await expect(undo).toBeDisabled();
  await to(page, hole(14, "b")); await page.mouse.down(); await to(page, hole(20, "b")); await page.keyboard.press("Escape"); await page.mouse.up();
  await expect(wires(page)).toHaveCount(2); await expect(undo).toBeDisabled();
  await expect(page.getByText("Esc cancels")).toHaveCount(0);
});

test("clicking a used pin still starts a second wire, and dragging from an empty hole draws one", async ({ page }) => {
  await click(page, GND); await click(page, hole(25, "a"));
  await expect(wires(page)).toHaveCount(3);
  await drag(page, hole(27, "a"), hole(29, "a"));
  await expect(wires(page)).toHaveCount(4);
  await expect(page.getByText("Esc cancels")).toHaveCount(0);
  await drag(page, hole(22, "a"), EMPTY);
  await expect(wires(page)).toHaveCount(4);
  await expect(page.getByText("Esc cancels")).toHaveCount(0);
});

test("moving a wire while the sketch runs changes the circuit straight away", async ({ page }) => {
  const led = async () => Number(await page.locator("[data-type=led] [data-brightness]").getAttribute("data-brightness"));
  await page.getByRole("button", { name: "Run" }).click();
  await expect.poll(led).toBeGreaterThan(0.5);
  await drag(page, D13, D12);
  await expect(wires(page)).toHaveCount(2);
  await expect.poll(led).toBe(0);
  await page.waitForTimeout(1500); // longer than one blink, so it would have lit again
  expect(await led()).toBe(0);
  await drag(page, D12, D13);
  await expect.poll(led).toBeGreaterThan(0.5);
});
