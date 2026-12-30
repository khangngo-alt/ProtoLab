import { expect, test, type Page } from "@playwright/test";

const guest = async (page: Page) => { await page.goto("/"); await page.getByRole("button", { name: "Continue as guest" }).click(); };
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const plan = (page: Page) => page.getByTestId("plan"), says = (page: Page) => page.getByTestId("plan-says"), tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true }), panel = (page: Page) => page.getByTestId("lab-panel");
const watch = (page: Page) => { const seen: string[] = []; page.on("pageerror", (e) => seen.push(e.message)); page.on("console", (m) => { if (m.type() === "error") seen.push(m.text()); }); return seen; };
const ask = async (page: Page, goal: string) => { await page.getByRole("textbox", { name: "What do you want to make?" }).fill(goal); await page.keyboard.press("Enter"); await expect(page.getByRole("dialog", { name: "Project plan" })).toBeVisible(); };
const step = (page: Page, id: string) => page.locator(`[data-step=${id}]`), fit = (page: Page) => page.getByRole("button", { name: "Fit to screen" }).click();
const ticked = (page: Page, id: string, yes = true) => expect(step(page, id)).toHaveAttribute("data-done", String(yes), { timeout: 8000 });
const showMe = async (page: Page, id: string) => { const s = step(page, id), show = s.getByRole("button", { name: "Show me where" }); if (await page.getByTestId("ghost").count()) return; for (const b of ["Hint", "Another hint"]) if (await s.getByRole("button", { name: b, exact: true }).count()) await s.getByRole("button", { name: b, exact: true }).click(); await show.click(); await expect(page.getByTestId("ghost")).toBeVisible(); };
/** Draws the wire that the ghost shows. */
const follow = async (page: Page, id: string) => {
  const n = await page.locator("[data-wire]").count(); await showMe(page, id); const spots = page.getByTestId("ghost").locator("[data-spot]"); await expect(spots).toHaveCount(2);
  const p = await spots.evaluateAll((all) => all.map((e) => { const b = e.querySelector("circle")!.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }));
  for (const q of p) { await page.mouse.move(q.x, q.y, { steps: 5 }); await page.mouse.down(); await page.mouse.up(); } await expect(page.locator("[data-wire]")).toHaveCount(n + 1);
};
/** Drops a part with its middle at a spot on the bench. */
const place = async (page: Page, name: string, x: number, y: number) => { const p = await page.evaluate(([gx, gy]) => { const q = new DOMPoint(gx * 10, gy * 10).matrixTransform(document.querySelector<SVGGElement>("[data-testid=workbench] svg > g")!.getScreenCTM()!); return { x: q.x, y: q.y }; }, [x, y]), b = (await page.getByTestId("workbench").boundingBox())!; await page.getByRole("button", { name, exact: true }).dragTo(page.getByTestId("workbench"), { targetPosition: { x: p.x - b.x, y: p.y - b.y } }); };
const ohms = async (page: Page, value: string) => { await page.getByLabel("Resistance").fill(value); await page.keyboard.press("Enter"); };

test("a goal becomes a plan, and opens as a finished project", async ({ page }) => {
  const bad = watch(page); await guest(page); await shot(page, "plan-dashboard"); await ask(page, "a lamp that turns on when it gets dark");
  await expect(page.getByRole("heading", { name: "When it gets dark, the light comes on." })).toBeVisible(); await expect(plan(page)).toContainText("10 kΩ resistor"); await expect(plan(page)).toContainText("How it's wired with an Arduino Uno"); await shot(page, "plan-page");
  await page.getByRole("list", { name: "Parts you need" }).getByRole("button", { name: /light sensor/i }).click(); await expect(page.getByTestId("part-page")).toHaveAttribute("data-part", "ldr"); await shot(page, "plan-part"); await page.getByRole("button", { name: "Back to the plan" }).click();
  await page.getByLabel("Do", { exact: true }).selectOption("both"); await expect(plan(page)).toHaveAttribute("data-plan", "dark-both"); await page.getByLabel("Do", { exact: true }).selectOption("light");
  await page.getByRole("button", { name: "Open it finished" }).click(); await expect(page.getByLabel("Project name")).toHaveValue(/dark/); await expect(tab(page, "Plan")).toHaveCount(0); await fit(page);
  await page.getByRole("button", { name: "Run", exact: true }).click(); await expect(page.getByRole("button", { name: "Stop" })).toBeVisible(); await shot(page, "plan-finished"); expect(bad).toEqual([]);
});

test("step by step, by hand: reload halfway, step back when a wire goes, and finish with one click of code", async ({ page }) => {
  test.setTimeout(90_000); const bad = watch(page); await guest(page); await ask(page, "a night light"); await page.getByRole("button", { name: "Build it step by step" }).click();
  await expect(tab(page, "Plan")).toHaveAttribute("aria-selected", "true"); await expect(panel(page)).toContainText("0 of 5 steps"); await fit(page); await shot(page, "plan-steps");
  await step(page, "code").getByRole("button").first().click(); await expect(page.getByTestId("plan-waits")).toBeVisible(); await step(page, "light").getByRole("button").first().click();
  await showMe(page, "light"); await shot(page, "plan-ghost"); await place(page, "Light sensor (LDR)", 9, -14.1); await place(page, "Resistor", 12, -11); await ohms(page, "10k"); await ticked(page, "light");
  for (let i = 0; i < 3; i++) await follow(page, "lightWires"); await ticked(page, "lightWires"); await expect(page.getByTestId("ghost")).toHaveCount(0);
  await expect(page.getByText("Saved in this browser")).toBeVisible(); await page.reload(); await expect(tab(page, "Plan")).toHaveAttribute("aria-selected", "true"); await expect(panel(page)).toContainText("2 of 5 steps"); await fit(page); await shot(page, "plan-halfway");
  await page.locator("[data-wire]").first().click({ force: true }); await page.keyboard.press("Delete"); await ticked(page, "lightWires", false); await page.keyboard.press("ControlOrMeta+z"); await ticked(page, "lightWires");
  await place(page, "LED", 5.5, -13.15); await place(page, "Resistor", 3, -11); await ohms(page, "220"); await ticked(page, "lamp"); for (let i = 0; i < 2; i++) await follow(page, "lampWires"); await ticked(page, "lampWires");
  await expect(page.getByTestId("lab-code")).toContainText("analogRead"); await shot(page, "plan-code"); await page.getByRole("button", { name: "Add to my code" }).click(); await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByTestId("lab-done")).toBeVisible({ timeout: 15_000 }); await expect(panel(page)).toContainText("5 of 5 steps"); await shot(page, "plan-done");
  await page.getByRole("button", { name: "Plan something else" }).click(); await expect(page.getByRole("heading", { name: "What do you want to make?" })).toBeVisible(); await expect(page.locator("[data-lab]").filter({ hasText: "Finished" })).toHaveCount(0); expect(bad).toEqual([]);
});

test("what the planner can't do, it says, and the menus take over", async ({ page }) => {
  await guest(page); await ask(page, "water my plants automatically"); await expect(says(page)).toContainText("doesn't have a water pump yet"); await expect(plan(page)).toHaveAttribute("data-plan", "dry-light"); await shot(page, "plan-lacks"); await page.keyboard.press("Escape"); await expect(plan(page)).toHaveCount(0);
  await ask(page, "banana"); await expect(says(page)).toContainText("I can't tell from that"); await expect(page.getByRole("button", { name: "Build it step by step" })).toHaveCount(0); await shot(page, "plan-unknown");
  await page.getByLabel("Notice", { exact: true }).selectOption("temperature"); await expect(plan(page)).toHaveAttribute("data-plan", "temperature-screen"); await expect(says(page)).toHaveCount(0); await shot(page, "plan-screen"); await page.keyboard.press("Escape");
  await ask(page, "something for my plant"); await expect(says(page)).toContainText("What should it do then?"); await page.getByLabel("Do", { exact: true }).selectOption("buzz"); await expect(plan(page)).toHaveAttribute("data-plan", "dry-buzz"); await page.keyboard.press("Escape");
  await ask(page, "a light when it's dark and something moves"); await expect(says(page)).toContainText("one of those at a time"); await page.getByRole("dialog").getByRole("button", { name: "When it gets dark, the light comes on." }).click(); await expect(plan(page)).toHaveAttribute("data-plan", "dark-light"); await shot(page, "plan-two");
});

test("the board is shared with the parts library, and touch needs an ESP32", async ({ page }) => {
  await guest(page); await ask(page, "a touch lamp"); await expect(says(page)).toContainText("Only an ESP32 can feel a touch"); await expect(plan(page)).toHaveAttribute("data-plan", "pressed-light");
  await page.getByLabel("Board for this plan").selectOption("raspberry-pi-4"); await expect(plan(page)).toContainText("How it's wired with a Raspberry Pi 4"); await page.keyboard.press("Escape");
  await page.reload(); await expect(page.getByLabel("Your board", { exact: true })).toHaveValue("raspberry-pi-4"); await page.getByLabel("Your board", { exact: true }).selectOption("esp32-devkit");
  await ask(page, "a touch lamp"); await expect(plan(page)).toHaveAttribute("data-plan", "touched-light"); await expect(says(page)).toHaveCount(0); await page.getByRole("button", { name: "Open it finished" }).click(); await expect(page.getByLabel("Project name")).toHaveValue(/touch/);
});

test("the Terminal opens a plan for the board on the bench, and the open project stays", async ({ page }) => {
  const bad = watch(page); await guest(page); await page.getByRole("button", { name: /^Pico dimmer/ }).click(); await tab(page, "Terminal").click(); await page.getByLabel("Message to the TA").fill("I want to make a fan that starts when it's hot"); await page.keyboard.press("Enter");
  await expect(page.getByText("When it gets hot, a fan spins.")).toBeVisible(); await shot(page, "plan-terminal"); await page.getByRole("button", { name: "Open the plan" }).click(); await expect(plan(page)).toContainText("How it's wired with a Raspberry Pi Pico"); await expect(page.getByLabel("Board for this plan")).toHaveCount(0); await shot(page, "plan-bench");
  await page.getByRole("button", { name: "Build it step by step" }).click(); await expect(tab(page, "Plan")).toBeVisible(); await expect(page.getByLabel("Project name")).toHaveValue(/hot/); await expect(plan(page)).toHaveCount(0);
  await page.goBack(); await expect(page.getByLabel("Project name")).toHaveValue("Pico dimmer"); await expect(tab(page, "Plan")).toHaveCount(0); expect(bad).toEqual([]);
});

test("a plan can be made and opened from the keyboard", async ({ page }) => {
  await guest(page); await page.getByRole("button", { name: "A burglar alarm" }).focus(); await page.keyboard.press("Enter"); await expect(plan(page)).toHaveAttribute("data-plan", "moved-buzz");
  await page.getByLabel("Notice", { exact: true }).focus(); await page.keyboard.press("Tab"); await expect(page.getByLabel("Do", { exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Build it step by step" }).focus(); await page.keyboard.press("Enter"); await expect(tab(page, "Plan")).toBeVisible();
});
