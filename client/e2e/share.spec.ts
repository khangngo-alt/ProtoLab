import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";

const SITE = "http://localhost:5198", ACCOUNTS = "http://localhost:5197";
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const box = (page: Page) => page.getByRole("dialog", { name: "Share this project" });
const clean = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
const open = async (page: Page, template: RegExp, site = SITE) => { await page.goto(site); await page.getByRole("button", { name: template }).first().click(); await expect(page.getByLabel("Project name")).toBeVisible(); };
const share = async (page: Page) => { await button(page, "Share").click(); return box(page).getByLabel("Link", { exact: true }).inputValue(); };
const fresh = async (browser: Browser, more = {}) => (await browser.newContext(more)).newPage();
const stored = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("protolab:project:")).length);

test("a shared project opens in another browser, and a copy leaves the original alone", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]); await open(page, /^Blink/); await page.getByLabel("Project name").fill("My lamp"); const link = await share(page);
  await expect(page.getByTestId("qr")).toBeVisible(); await shot(page, "sh-window"); await clean(page); await button(page, "Copy link").click(); await expect(button(page, "Copied")).toBeVisible(); expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  const other = await fresh(browser), asked: string[] = [], bad: string[] = []; other.on("request", (r) => asked.push(r.url())); other.on("pageerror", (e) => bad.push(e.message)); other.on("console", (m) => { if (m.type() === "error") bad.push(m.text()); });
  await other.goto(link); await expect(other.getByRole("heading", { name: "My lamp" })).toBeVisible(); await expect(other.getByText(/^Arduino Uno R3, \d+ parts, \d+ wires$/)).toBeVisible(); await other.getByText("Parts", { exact: true }).click(); await expect(other.getByText(/1 × LED/)).toBeVisible(); await other.getByText("Code", { exact: true }).click(); await expect(other.locator("pre")).toContainText("digitalWrite"); await shot(other, "sh-page"); await clean(other); expect(await stored(other)).toBe(0);
  // The project itself is never sent anywhere.
  const secret = link.split("#")[1]!.slice(2, 60); expect(asked.filter((u) => u.split("#")[0]!.includes(secret) || !u.startsWith(SITE) && !/^(data|blob):/.test(u))).toEqual([]);
  await button(other, "Make my own copy").dblclick(); await expect(other.getByLabel("Project name")).toHaveValue("My lamp"); expect(await stored(other)).toBe(1); await expect(other.locator("[data-type=led]")).toHaveCount(1); await other.getByLabel("Project name").fill("Their lamp"); await expect(other.getByTestId("save-status")).toHaveText("Saved in this browser"); expect(bad).toEqual([]);
  await page.keyboard.press("Escape"); await expect(page.getByLabel("Project name")).toHaveValue("My lamp");
  // A change needs a new link.
  await page.getByLabel("Project name").fill("My lamp 2"); expect(await share(page)).not.toBe(link); await other.context().close();
});

test("someone signed in gets the copy in their account", async ({ page, browser }) => {
  await open(page, /^Blink/, ACCOUNTS); const link = await share(page), other = await fresh(browser); await other.goto(ACCOUNTS); await button(other, "Sign in to save everywhere").click(); await button(other, "Continue with Google").click(); await other.getByLabel("Email").fill(`e2e${crypto.randomUUID()}@example.com`); await button(other, "Continue").click(); await expect(button(other, "Your account")).toBeVisible();
  await other.goto(link); await expect(other.getByText("saved to your account")).toBeVisible(); await button(other, "Make my own copy").click(); await expect(other.getByLabel("Project name")).toHaveValue("Blink"); await other.getByLabel("Project name").fill("Copied"); await expect(other.getByTestId("save-status")).toHaveText("Saved to your account"); expect(await stored(other)).toBe(0); await other.context().close();
});

test("the shared page fits a phone", async ({ page, browser }) => {
  await open(page, /^Climate alarm/); const link = await share(page); const phone = await fresh(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await phone.goto(link);
  await expect(button(phone, "Make my own copy")).toBeInViewport({ ratio: 1 }); await phone.getByText("Code", { exact: true }).tap(); expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390); await shot(phone, "sh-phone"); await button(phone, "Make my own copy").tap(); await expect(phone.getByText("The bench needs a bigger screen")).toBeVisible(); await phone.context().close();
});

test("a broken link says so, and an old one doesn't stay on the page", async ({ page }) => {
  await open(page, /^Blink/); const link = await share(page); await page.goto("about:blank"); await page.goto(link.slice(0, -20)); await expect(page.getByRole("alert")).toContainText("damaged or incomplete"); await shot(page, "sh-broken"); await page.goto(link); await expect(page.getByRole("heading", { name: "Blink" })).toBeVisible();
  await page.goto(`${SITE}/share`); await expect(page.getByRole("alert")).toContainText("no project in this link"); await page.getByRole("link", { name: "Go to ProtoLab" }).click(); await expect(page).toHaveURL(`${SITE}/`);
});

test("a long link has no QR code, and a project too big for a link is offered as a file", async ({ page }) => {
  await open(page, /^Climate alarm/); expect((await share(page)).length).toBeGreaterThan(1700); await expect(box(page)).toContainText("too detailed for a QR code"); await expect(page.getByTestId("qr")).toHaveCount(0); await page.keyboard.press("Escape");
  const c = page.waitForEvent("filechooser"); await button(page, "Import").click(); let noise = "", n = 1; while (noise.length < 30_000) noise += (n = (n * 48271) % 2147483647).toString(36);
  await (await c).setFiles({ name: "a.ino", mimeType: "text/plain", buffer: Buffer.from(`// ${noise}\nvoid setup() {}\nvoid loop() {}`) }); await expect(page.locator(".monaco-editor .view-lines").first()).toContainText("//"); await button(page, "Share").click(); await expect(box(page)).toContainText("too big for a link"); const d = page.waitForEvent("download"); await button(page, "Download the file").click(); expect((await d).suggestedFilename()).toBe("Climate alarm.json");
});

test("if the browser won't copy, the link is selected", async ({ page }) => {
  await open(page, /^Blink/); await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("no")); }); const link = await share(page); await button(page, "Copy link").click(); await expect(box(page)).toContainText("didn't allow copying"); expect(await box(page).getByLabel("Link", { exact: true }).evaluate((i: HTMLInputElement) => i.selectionEnd! - i.selectionStart!)).toBe(link.length);
});
