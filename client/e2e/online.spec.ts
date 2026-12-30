import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const SITE = "http://localhost:5198";
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const saved = (page: Page) => expect(page.getByTestId("save-status")).toHaveText("Saved in this browser");
/** Collects what the page asked for and anything it complained about, including things the security rules blocked. */
const watch = (page: Page) => { const asked: string[] = [], bad: string[] = []; page.on("request", (r) => asked.push(r.url())); page.on("pageerror", (e) => bad.push(e.message)); page.on("console", (m) => { if (m.type() === "error") bad.push(m.text()); }); return { asked, bad }; };

test("a new visitor lands on the dashboard, and one click starts the first lab", async ({ page }) => {
  await page.goto("/"); await expect(page).toHaveURL("/"); const hi = page.getByRole("region", { name: "Welcome" });
  await expect(hi.getByRole("heading", { name: "Make your first wiring mistakes here" })).toBeVisible(); await expect(page.getByText("kept in this browser only")).toHaveCount(0); await shot(page, "on-welcome");
  await hi.getByRole("button", { name: "Remove the resistor" }).click(); await expect(hi.getByRole("button", { name: "Put the resistor back" })).toBeVisible();
  await hi.getByRole("button", { name: "Light your first LED" }).click(); await expect(page.getByTestId("lab-panel")).toContainText("0 of 6 steps"); await saved(page);
  await page.getByRole("button", { name: "My projects" }).click(); await expect(page.getByRole("heading", { name: "My projects" })).toBeVisible(); await expect(hi).toHaveCount(0); await expect(page.getByText("kept in this browser only")).toBeVisible(); await shot(page, "on-dashboard");
});

test("signing in is optional, and logging out goes back to being a guest", async ({ page }) => {
  await page.goto("/"); await page.getByRole("button", { name: "Sign in to save everywhere" }).click(); await shot(page, "on-signin"); await page.getByRole("button", { name: "Back to my projects" }).click(); await expect(page.getByRole("region", { name: "Welcome" })).toBeVisible();
  await page.goto("/login"); await page.getByLabel("Email").fill(`on${crypto.randomUUID()}@example.com`); await page.getByLabel("Password").fill("correct horse"); await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: /^Blink/ }).click(); await expect(page.getByTestId("workbench")).toBeVisible(); await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/"); await expect(page.getByRole("button", { name: "Sign in to save everywhere" })).toBeVisible(); await expect(page.getByRole("link", { name: "Blink" })).toHaveCount(0);
});

test("Download all, then Import, brings everything back in an empty browser", async ({ page, browser }) => {
  await page.goto("/"); await page.getByRole("button", { name: /^Blink/ }).click(); await expect(page.getByTestId("workbench")).toBeVisible(); await page.getByLabel("Project name").fill("My lamp"); await saved(page);
  await page.getByRole("button", { name: "My projects" }).click(); await page.getByRole("button", { name: /^Night light/ }).first().click(); await expect(page.getByTestId("workbench")).toBeVisible(); await page.getByRole("button", { name: "My projects" }).click();
  const one = page.waitForEvent("download"); await page.getByRole("button", { name: "Download My lamp" }).click(); expect((await one).suggestedFilename()).toBe("My lamp.json"); expect(JSON.parse(await readFile(await (await one).path(), "utf8")).name).toBe("My lamp");
  const all = page.waitForEvent("download"); await page.getByRole("button", { name: "Download all" }).click(); const d = await all; expect(d.suggestedFilename()).toMatch(/^ProtoLab backup \d{4}-\d\d-\d\d\.json$/);
  const other = await (await browser.newContext({ baseURL: SITE })).newPage(); await other.goto("/"); const picker = other.waitForEvent("filechooser"); await other.getByRole("button", { name: "Import project" }).click(); await (await picker).setFiles({ name: "b.json", mimeType: "application/json", buffer: await readFile(await d.path()) });
  await expect(other.getByRole("status").filter({ hasText: "2 projects were added" })).toBeVisible(); await shot(other, "on-restored"); await other.getByRole("link", { name: "My lamp" }).click(); await expect(other.locator("[data-type=led]")).toHaveCount(1); await other.context().close();
});

test("the public site works with no server, under its security rules", async ({ page }) => {
  const { asked, bad } = watch(page), r = await page.goto(SITE); expect(r!.headers()["content-security-policy"]).toContain("default-src 'self'"); expect(r!.headers()["x-content-type-options"]).toBe("nosniff");
  await expect(page.getByRole("region", { name: "Welcome" })).toBeVisible(); await expect(page.getByRole("button", { name: "Sign in to save everywhere" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Blink/ }).click(); await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible(); await expect(page.getByTestId("ta-panel")).toContainText("I don't see a problem");
  await page.getByRole("button", { name: "Run", exact: true }).click(); await page.getByRole("tab", { name: "Serial monitor" }).click(); await expect(page.getByTestId("serial")).toContainText("on");
  await page.getByRole("tab", { name: "Terminal" }).click(); await page.getByLabel("Message to the TA").fill("blink the LED twice"); await page.keyboard.press("Enter"); await expect(page.getByRole("button", { name: "Use this code" })).toBeVisible(); await page.getByRole("button", { name: "Stop" }).click();
  // A direct link is answered with the app, which finds the project in this browser.
  await page.getByLabel("Project name").fill("Direct"); await saved(page); expect((await page.reload())!.status()).toBe(200); await expect(page.getByLabel("Project name")).toHaveValue("Direct");
  await page.goto(`${SITE}/login`); await expect(page).toHaveURL(`${SITE}/`); await expect(page.getByRole("link", { name: "Direct" }).last()).toBeVisible();
  expect(asked.filter((u) => u.includes("/api") || !/^(http:\/\/localhost:5198|data:|blob:)/.test(u))).toEqual([]); expect(bad).toEqual([]);
});

test("a tab left open during an update saves its work and loads the new version", async ({ page }) => {
  await page.goto(SITE); await page.getByRole("button", { name: /^Blink/ }).click(); await expect(page.getByTestId("ta-panel")).toContainText("I don't see a problem");
  // The old simulator file is gone: the site answers with its front page, as Cloudflare would.
  let gone = true; await page.context().route(/assets\/worker-.*\.js/, async (r) => (gone ? r.fulfill({ contentType: "text/html", body: "<!doctype html>" }) : r.continue()));
  await page.getByLabel("Project name").fill("Kept"); const again = page.waitForEvent("load"); await page.getByRole("button", { name: "Run", exact: true }).click(); await again; gone = false;
  await expect(page.getByLabel("Project name")).toHaveValue("Kept"); await page.getByRole("button", { name: "Run", exact: true }).click(); await page.getByRole("tab", { name: "Serial monitor" }).click(); await expect(page.getByTestId("serial")).toContainText("on");
});

test("someone who was already a guest keeps their projects", async ({ page }) => {
  await page.goto("/"); await page.getByRole("button", { name: /^Blink/ }).click(); await page.getByLabel("Project name").fill("From before"); await saved(page); await page.evaluate(() => localStorage.setItem("protolab:guest", "1")); await page.goto("/"); await expect(page.getByRole("link", { name: "From before" }).last()).toBeVisible();
});
