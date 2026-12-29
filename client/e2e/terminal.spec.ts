import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const brightness = (page: Page, id: string) => async () => Number(await page.locator(`[data-part=${id}] [data-brightness]`).getAttribute("data-brightness"));
async function open(page: Page, template: RegExp) {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await page.getByRole("button", { name: template }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  await page.getByRole("tab", { name: "Terminal" }).click();
}
const say = async (page: Page, text: string) => { await page.getByLabel("Message to the TA").fill(text); await page.keyboard.press("Enter"); };
const last = (page: Page) => page.getByTestId("chat-ta").last();
const editor = (page: Page) => page.locator(".monaco-editor .view-lines");

test("ask for code, use it, run it, adjust it, undo it", async ({ page }) => {
  await open(page, /^Traffic light/);
  await expect(page.getByLabel("Message to the TA")).toBeFocused();
  await say(page, "turn on the red LED");
  await expect(last(page)).toContainText("Your red LED is on pin 12");
  await expect(editor(page)).toContainText("Green, yellow, red"); // nothing changes until asked
  await last(page).getByRole("button", { name: "Use this code" }).click();
  await expect(editor(page)).toContainText("Written by the Lab TA");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect.poll(brightness(page, "red")).toBeGreaterThan(0.5);
  expect(await brightness(page, "green")()).toBe(0);
  await expect(page.getByLabel("Message to the TA")).toBeVisible(); // running doesn't hide the conversation

  await say(page, "blink the red LED twice, then wait a second");
  await expect(last(page)).toContainText("blinks the red LED twice");
  await say(page, "faster");
  await expect(last(page)).toContainText("250 ms");
  await last(page).getByRole("button", { name: "Show the code" }).click();
  await expect(last(page).locator("pre")).toContainText("delay(250);");
  await last(page).getByRole("button", { name: "Explain it" }).click();
  await shot(page, "terminal");
  await last(page).getByRole("button", { name: "Use this code" }).click();
  await expect(editor(page)).toContainText("delay(250);");
  await say(page, "undo");
  await expect(last(page)).toContainText("put back");
  await expect(editor(page)).not.toContainText("delay(250);");
});

test("the conversation survives switching tabs, and the up arrow brings back what you typed", async ({ page }) => {
  await open(page, /^Blink/);
  await say(page, "fade the led");
  await expect(last(page)).toContainText("Fading needs a pin");
  await page.getByRole("tab", { name: "Serial monitor" }).click(); await page.getByRole("tab", { name: "Terminal" }).click();
  await expect(last(page)).toContainText("Fading needs a pin");
  await page.getByLabel("Message to the TA").press("ArrowUp");
  await expect(page.getByLabel("Message to the TA")).toHaveValue("fade the led");
});

test("rewiring after an answer: the code is tested again before it's used", async ({ page }) => {
  await open(page, /^Blink/);
  await say(page, "blink the led 3 times");
  const answer = page.getByTestId("chat-ta").filter({ hasText: "3 times" });
  await expect(answer.getByRole("button", { name: "Use this code" })).toBeVisible();
  const spot = (x: number, y: number) => page.evaluate(([gx, gy]) => { const q = new DOMPoint(gx * 10, gy * 10).matrixTransform(document.querySelector<SVGGElement>("[data-testid=workbench] svg > g")!.getScreenCTM()!); return { x: q.x, y: q.y }; }, [x, y]);
  const a = await spot(11.4, 1), b = await spot(12.4, 1);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
  await page.getByRole("tab", { name: "Terminal" }).click();
  await answer.getByRole("button", { name: "Use this code" }).click();
  await expect(last(page)).toContainText("wiring has changed");
  await expect(editor(page)).toContainText("Blink: pin 13");
});

test("hide the code to focus on the bench; mistakes in it still show", async ({ page }) => {
  await open(page, /^Blink/);
  await page.getByRole("button", { name: "Hide code" }).click();
  await expect(editor(page)).not.toBeInViewport();
  await shot(page, "terminal-focus");
  await page.reload();
  await page.getByRole("tab", { name: "Terminal" }).click();
  await expect(page.getByRole("button", { name: "Show code" })).toBeVisible();
  await say(page, "blink the led every 200ms");
  await last(page).getByRole("button", { name: "Use this code" }).click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect.poll(brightness(page, "led1")).toBeGreaterThan(0.5);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.getByRole("button", { name: "Show code" }).click();
  await expect(editor(page)).toBeInViewport();
  await expect(editor(page)).toContainText("delay(100);");
  await editor(page).click(); await page.keyboard.press("ControlOrMeta+A"); await page.keyboard.insertText("void setup() {\n  pinMode(13, OUTPUT)\n}\nvoid loop() {}");
  await page.getByRole("button", { name: "Hide code" }).click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByTestId("code-error-bar")).toContainText("line 2");
});
