import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const watch = (page: Page) => { const seen: string[] = []; page.on("pageerror", (e) => seen.push(e.message)); page.on("console", (m) => { if (m.type() === "error") seen.push(m.text()); }); return seen; };
/** A stand-in for Gemini's page, so these tests never reach the real one. */
const ready = async (page: Page, context: BrowserContext, template: RegExp) => { await context.route("https://gemini.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>Stand-in</title>" })); await context.grantPermissions(["clipboard-read", "clipboard-write"]); await page.goto("/"); await page.getByRole("button", { name: "Continue as guest" }).click(); await page.getByRole("button", { name: template }).click(); await expect(page.getByTestId("workbench")).toBeVisible(); };
const box = (page: Page) => page.getByRole("dialog", { name: "Ask Gemini" }), result = (page: Page) => page.getByTestId("gemini-result"), top = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Ask Gemini" });
const clip = (page: Page) => page.evaluate(() => navigator.clipboard.readText()), editor = (page: Page) => page.locator(".monaco-editor .view-lines").first();
const paste = (page: Page, text: string) => page.getByLabel("Paste Gemini's whole answer here").fill(text);
const FAST = "void setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(150);\n  digitalWrite(13, LOW);\n  delay(150);\n}", reply = (code: string) => `Sure!\n\n\`\`\`cpp\n${code}\n\`\`\`\n\nI made it blink faster.`;

test("there and back: ask, open Gemini, paste the answer, use it, and undo it", async ({ page, context }) => {
  const bad = watch(page); await ready(page, context, /^Blink/); await page.getByLabel("Project name").fill("Sam Lee sam@example.com"); await top(page).click();
  await expect(page.getByRole("radio", { name: "Add or change something" })).toBeChecked(); await expect(page.getByRole("button", { name: "Copy and open Gemini" })).toBeDisabled(); await shot(page, "gem-ask");
  await page.getByLabel("What should it do?").fill("Blink much faster"); await page.getByText("See what will be copied").click(); await expect(page.getByLabel("What will be copied")).toHaveValue(/Blink much faster[\s\S]*220 Ω resistor: lead 1 to pin 13/); await shot(page, "gem-text");
  const opened = context.waitForEvent("page"); await page.getByRole("button", { name: "Copy and open Gemini" }).click(); const other = await opened; await expect(other).toHaveURL("https://gemini.google.com/app"); await expect(page.getByTestId("copy-status")).toContainText("Paste it into Gemini");
  await other.close(); await page.bringToFront(); const text = await clip(page); expect(text).toContain("MY BOARD\nArduino Uno R3"); expect(text).not.toMatch(/Sam|example\.com/);
  await page.evaluate(() => { dispatchEvent(new Event("blur")); dispatchEvent(new Event("focus")); }); await expect(page.getByRole("tab", { name: "2. Paste the answer" })).toHaveAttribute("aria-selected", "true"); await expect(page.getByLabel("Paste Gemini's whole answer here")).toBeFocused();
  await paste(page, reply(FAST)); await expect(result(page)).toContainText("It runs on your circuit"); await expect(result(page)).toContainText(/red LED.*blinks/); await expect(editor(page)).toContainText("1000"); await shot(page, "gem-runs");
  await page.getByRole("button", { name: "Add to my code" }).click(); await expect(editor(page)).toContainText("150"); await expect(result(page)).toContainText("In your code"); await shot(page, "gem-added");
  await page.getByRole("button", { name: "Put my code back" }).click(); await expect(editor(page)).toContainText("1000"); await page.getByRole("button", { name: "Add to my code" }).click(); await page.getByRole("button", { name: "Run it" }).click(); await expect(box(page)).toHaveCount(0); await expect(page.getByRole("button", { name: "Stop" })).toBeVisible(); await expect(editor(page)).toContainText("150"); expect(bad).toEqual([]);
});

test("answers that don't work are explained, with a follow-up to copy", async ({ page, context }) => {
  await ready(page, context, /^Blink/); await top(page).click(); await page.getByRole("tab", { name: "2. Paste the answer" }).click();
  await paste(page, reply(FAST.replace("OUTPUT);", "OUTPUT)"))); await expect(result(page)).toContainText("It has a mistake on line"); await shot(page, "gem-mistake"); await page.getByRole("button", { name: "Copy a follow-up for Gemini" }).click(); await expect(result(page)).toContainText("same Gemini chat"); expect(await clip(page)).toMatch(/doesn't run in my simulator/);
  await paste(page, reply(FAST.replaceAll("13", "7"))); await expect(result(page)).toContainText("there's something to look at"); await shot(page, "gem-wiring"); await page.getByRole("button", { name: "Copy a follow-up for Gemini" }).click(); await expect(result(page)).toContainText("same Gemini chat"); expect(await clip(page)).toMatch(/doesn't match my wiring/);
  await paste(page, "Your LED needs a resistor."); await expect(result(page)).toContainText("There's no code in that"); await paste(page, "```python\nimport time\nprint(1)\n```"); await expect(result(page)).toContainText("Your Arduino Uno R3 runs Arduino C++"); await paste(page, "```cpp\nvoid loop() {\n}\n```"); await expect(result(page)).toContainText("only part of a program");
  await paste(page, ""); await expect(result(page)).toBeEmpty(); await page.keyboard.press("Escape"); await expect(box(page)).toHaveCount(0); await expect(editor(page)).toContainText("1000");
});

test("a code error and a stuck Terminal both lead there with the question started", async ({ page, context }) => {
  await ready(page, context, /^Blink/); const file = page.waitForEvent("filechooser"); await page.getByRole("button", { name: "Import", exact: true }).click(); await (await file).setFiles({ name: "a.ino", mimeType: "text/plain", buffer: Buffer.from(FAST.replace("OUTPUT);", "OUTPUT)")) });
  await page.getByRole("button", { name: "Run", exact: true }).click(); await expect(page.getByTestId("code-error")).toBeVisible(); await shot(page, "gem-error-bar"); await page.getByTestId("code-error").getByRole("button", { name: "Ask Gemini" }).click();
  await expect(page.getByRole("radio", { name: "Fix a problem" })).toBeChecked(); await expect(box(page)).toContainText("Your code error on line"); await page.getByRole("button", { name: "Just copy" }).click(); await expect(page.getByTestId("copy-status")).toContainText("any AI you like"); expect(await clip(page)).toMatch(/WHAT MY SIMULATOR SAYS\n- The code stops on line/); await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Terminal" }).click(); await page.getByLabel("Message to the TA").fill("blink SOS in morse code"); await page.keyboard.press("Enter"); await page.getByRole("button", { name: "Ask Gemini instead" }).click(); await expect(page.getByLabel("What should it do?")).toHaveValue("blink SOS in morse code"); await expect(page.getByRole("radio", { name: "Add or change something" })).toBeChecked(); await page.getByRole("button", { name: "Close" }).click(); await shot(page, "gem-terminal");
  await page.getByLabel("Message to the TA").fill("blink the LED"); await page.keyboard.press("Enter"); await expect(page.getByRole("button", { name: "Use this code" })).toBeVisible(); await expect(page.getByRole("button", { name: "Ask Gemini instead" })).toHaveCount(1);
});

test("a browser that blocks copying or new tabs still gets the student there", async ({ page, context }) => {
  await ready(page, context, /^Blink/); await page.evaluate(() => { window.open = () => null; }); await top(page).click(); await page.getByRole("radio", { name: "Explain my project" }).check(); await page.getByRole("button", { name: "Copy and open Gemini" }).click(); await expect(page.getByTestId("copy-status")).toContainText("didn't open the new tab"); await expect(page.getByRole("link", { name: "Open Gemini" })).toHaveAttribute("href", "https://gemini.google.com/app");
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("no")); }); await page.getByRole("button", { name: "Just copy" }).click(); await expect(page.getByTestId("copy-status")).toContainText("didn't allow copying"); await expect(page.getByLabel("What will be copied")).toBeFocused(); expect(await page.evaluate(() => { const t = document.activeElement as HTMLTextAreaElement; return t.selectionEnd - t.selectionStart; })).toBeGreaterThan(200); await shot(page, "gem-blocked");
});

test("an ESP32 takes an answer in its other language, and can go back", async ({ page, context }) => {
  await ready(page, context, /^ESP32 blink/); await top(page).click(); await page.getByRole("tab", { name: "2. Paste the answer" }).click(); await paste(page, "```python\nfrom machine import Pin\nimport time\nled = Pin(23, Pin.OUT)\nwhile True:\n    led.value(not led.value())\n    time.sleep(0.3)\n```"); await expect(result(page)).toContainText("It runs on your circuit");
  await page.getByRole("button", { name: "Add to my code" }).click(); await expect(page.getByRole("radio", { name: "Python", includeHidden: true })).toHaveAttribute("aria-checked", "true"); await expect(editor(page)).toContainText("0.3"); await page.getByRole("button", { name: "Put my code back" }).click(); await expect(page.getByRole("radio", { name: "C++", includeHidden: true })).toHaveAttribute("aria-checked", "true"); await expect(editor(page)).toContainText("digitalWrite");
});

test("the whole trip works from the keyboard", async ({ page, context }) => {
  await ready(page, context, /^Blink/); await top(page).focus(); await page.keyboard.press("Enter"); await expect(page.getByLabel("What should it do?")).toBeFocused(); await page.keyboard.type("Fade it"); await page.getByRole("radio", { name: "Add or change something" }).focus(); await page.keyboard.press("ArrowDown"); await expect(page.getByRole("radio", { name: "My own question" })).toBeChecked();
  await page.getByRole("button", { name: "Just copy" }).focus(); await page.keyboard.press("Enter"); await expect(page.getByTestId("copy-status")).toContainText("Copied"); expect(await clip(page)).toContain("Fade it"); await page.keyboard.press("Escape"); await expect(box(page)).toHaveCount(0); await expect(top(page)).toBeFocused();
  // A question is on its way, so the window opens where the answer goes.
  await page.keyboard.press("Enter"); await expect(page.getByRole("tab", { name: "2. Paste the answer" })).toHaveAttribute("aria-selected", "true");
});

test("signed in, with a personal project name, neither is copied", async ({ page, context }) => {
  await ready(page, context, /^Blink/); await page.getByRole("button", { name: "Create account" }).click(); await expect(page).toHaveURL(/login/); const email = `riley${crypto.randomUUID()}@example.com`;
  await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("correct horse"); await page.getByRole("button", { name: "Create account" }).click(); await page.getByRole("button", { name: /^Night light/ }).first().click(); await page.getByLabel("Project name").fill("Riley Park's lamp"); await expect(page.getByText("Saved to your account")).toBeVisible();
  for (const kind of ["Fix a problem", "Explain my project"]) { await top(page).click(); if (await page.getByRole("tab", { name: "1. Ask" }).getAttribute("aria-selected") !== "true") await page.getByRole("tab", { name: "1. Ask" }).click(); await page.getByRole("radio", { name: kind }).check(); await page.getByRole("button", { name: "Just copy" }).click(); await expect(page.getByTestId("copy-status")).toContainText("Copied"); const text = await clip(page); expect(text).toContain("Light sensor"); expect(text).not.toMatch(/riley|park|example\.com|lamp/i); await page.keyboard.press("Escape"); }
});
