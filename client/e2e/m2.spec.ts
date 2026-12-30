import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
async function pin(page: Page, x: number, y: number) {
  const p = await page.evaluate(([gx, gy]) => { const q = new DOMPoint(gx * 10, gy * 10).matrixTransform(document.querySelector<SVGGElement>("[data-testid=workbench] svg > g")!.getScreenCTM()!); return { x: q.x, y: q.y }; }, [x, y]);
  await page.mouse.move(p.x, p.y); await page.mouse.click(p.x, p.y);
}
async function guest(page: Page) { await page.goto("/"); await page.getByRole("button", { name: "Continue as guest" }).click(); }
const ready = (page: Page) => expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
const saved = (page: Page) => expect(page.getByTestId("save-status")).toHaveText("Saved in this browser");
const V5 = [15, 20] as const, GND1 = [16, 20] as const;

test("a running project can be left at once, by button or by Back", async ({ page }) => {
  await guest(page);
  const leave = async (how: () => Promise<unknown>) => { await page.getByRole("button", { name: /^Traffic light/ }).click(); await ready(page); await page.getByRole("button", { name: "Run", exact: true }).click(); await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible(); await how(); await expect(page.getByRole("heading", { name: "My projects" })).toBeVisible({ timeout: 2500 }); };
  await leave(() => page.getByRole("button", { name: "My projects" }).click()); await leave(() => page.goBack());
});

test("dashboard: template, rename, duplicate, delete", async ({ page }) => {
  await guest(page);
  await page.getByRole("button", { name: /^Traffic light/ }).click();
  await ready(page);
  await page.getByRole("button", { name: "Run" }).click();
  await expect.poll(async () => Number(await page.locator("[data-part=green] [data-brightness]").getAttribute("data-brightness"))).toBeGreaterThan(0.5);
  await shot(page, "m2-traffic");
  await page.getByRole("button", { name: "My projects" }).click();
  await page.getByRole("button", { name: "Rename Traffic light" }).click();
  await page.getByLabel("Project name").fill("Crossing"); await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Duplicate Crossing" }).click();
  await expect(page.getByRole("link", { name: "Crossing copy" })).toBeVisible();
  await shot(page, "m2-dashboard");
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete Crossing", exact: true }).click();
  await expect(page.getByRole("link", { name: "Crossing", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Crossing copy" })).toBeVisible();
});

test("export, then import the same project; bad files are explained", async ({ page }) => {
  await guest(page);
  await page.getByRole("button", { name: /^Button and LED/ }).click();
  await ready(page);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export" }).click()]);
  expect(file.suggestedFilename()).toBe("Button and LED.json");
  const body = await readFile(await file.path());
  await page.getByRole("button", { name: "My projects" }).click();
  const choose = async (name: string, buffer: Buffer) => {
    const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Import project" }).click()]);
    await c.setFiles({ name, mimeType: "application/json", buffer });
  };
  await choose("notes.json", Buffer.from("{}"));
  await expect(page.getByText("This file isn't a ProtoLab project")).toBeVisible();
  await choose("lamp.json", body);
  await ready(page);
  await expect(page.locator("[data-wire]")).toHaveCount(5);
  await expect(page.locator("[data-type=pushbutton]")).toHaveCount(1);
});

test("import a sketch, and get the old code back with undo", async ({ page }) => {
  await guest(page);
  await page.getByRole("button", { name: "New project" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno" }).click();
  await ready(page);
  const choose = async (name: string, text: string) => {
    const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Import", exact: true }).click()]);
    await c.setFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
  };
  const editor = page.locator(".monaco-editor .view-lines");
  await choose("robot.py", "print(1)");
  await expect(page.getByText("this board runs Arduino C++")).toBeVisible();
  await choose("mine.ino", "void setup() {}\nvoid loop() { int imported = 1; }");
  await expect(editor).toContainText("imported");
  await expect(page.getByText("this board runs Arduino C++")).toHaveCount(0);
  await editor.click(); await page.keyboard.press("ControlOrMeta+Z");
  await expect(editor).toContainText("Blink");
});

test("a checkpoint brings back wiring and code, and keeps what it replaced", async ({ page }) => {
  await guest(page);
  await page.getByRole("button", { name: /^Blink/ }).click();
  await ready(page);
  await page.getByRole("button", { name: "Checkpoints" }).click();
  await page.getByLabel("Checkpoint name").fill("Working"); await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Checkpoint saved" })).toBeVisible();
  await page.keyboard.press("Escape");
  await pin(page, ...V5); await pin(page, 24, 20);
  await expect(page.locator("[data-wire]")).toHaveCount(3);
  await page.getByRole("button", { name: "Checkpoints" }).click();
  await page.getByRole("button", { name: "Restore Working", exact: true }).click();
  await expect(page.locator("[data-wire]")).toHaveCount(2);
  await expect(page.getByText("Before restoring Working", { exact: true })).toBeVisible();
  await shot(page, "m2-checkpoints");
  await saved(page);
  await page.reload(); await ready(page);
  await expect(page.locator("[data-wire]")).toHaveCount(2);
});

test("multimeter reads volts live and refuses ohms on a powered circuit", async ({ page }) => {
  await guest(page);
  await page.getByRole("button", { name: /^Blink/ }).click();
  await ready(page);
  await page.getByRole("button", { name: "Multimeter" }).click();
  const meter = page.getByTestId("meter");
  await pin(page, ...V5); await pin(page, ...GND1);
  await expect(meter).toHaveText(/^5\.00 V$/);
  await page.getByRole("button", { name: /Red probe/ }).click();
  await pin(page, 11.4, 1);
  await page.getByRole("button", { name: "Run" }).click();
  await expect(meter).toHaveText(/^4\.\d\d V$/);
  await shot(page, "m2-meter");
  await expect(meter).toHaveText(/^0\.00 V$/);
  await page.getByRole("button", { name: "Ohms" }).click();
  await expect(page.getByText("Stop the simulation first")).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await page.getByRole("button", { name: /Red probe/ }).click(); await pin(page, -3 + 1 + 9, -26 + 5);
  await page.getByRole("button", { name: /Black probe/ }).click(); await pin(page, -3 + 1 + 13, -26 + 5);
  await expect(meter).toHaveText(/^220\.0 Ω$/);
});

test("9V into the 5V pin: the TA steps in and moves it to VIN", async ({ page }) => {
  await guest(page);
  await page.getByRole("button", { name: "New project" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno" }).click();
  await ready(page);
  await page.getByRole("button", { name: "9V battery", exact: true }).click();
  const at = await page.locator("[data-type=battery-9v]").getAttribute("transform");
  const [x, y] = /translate\((\S+) (\S+)\)/.exec(at!)!.slice(1).map((n) => Number(n) / 10);
  await page.getByRole("button", { name: "Fit to screen" }).click();
  await pin(page, x + 3, y); await pin(page, ...GND1);
  await pin(page, x, y); await pin(page, ...V5);
  const ta = page.getByTestId("ta-panel");
  await expect(ta).toContainText("9 V is too much for the 5V pin");
  await shot(page, "m2-battery");
  await ta.getByRole("button", { name: "Move it to VIN" }).click();
  await expect(page.getByTestId("ta-reply")).toBeVisible();
  await expect(page.locator("[data-rule=overvoltage]")).toHaveCount(0);
});
