import { expect, test, type Page } from "@playwright/test";

test.use({ baseURL: "http://localhost:5197" });
const CLOUD = "http://localhost:8798";
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const who = () => `e2e${crypto.randomUUID()}@example.com`;
const box = (page: Page) => page.getByRole("dialog", { name: "Save your projects everywhere" }), saved = (page: Page, where = "to your account") => expect(page.getByTestId("save-status")).toHaveText(`Saved ${where}`);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function google(page: Page, email: string, open = "Sign in to save everywhere") { await button(page, open).click(); await box(page).getByRole("button", { name: "Continue with Google" }).click(); await expect(page).toHaveTitle("Stand-in for Google"); await page.getByLabel("Email").fill(email); await page.getByRole("button", { name: "Continue" }).click(); await expect(button(page, "Your account")).toBeVisible(); }
const template = async (page: Page, name: RegExp) => { await page.getByRole("button", { name }).first().click(); await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible(); };
const watch = (page: Page) => { const bad: string[] = [], cloud: string[] = []; page.on("pageerror", (e) => bad.push(e.message)); page.on("console", (m) => { if (m.type() === "error") bad.push(m.text()); }); page.on("request", (r) => { if (r.url().startsWith(CLOUD)) cloud.push(r.url()); }); return { bad, cloud }; };

test("from a guest's project to Google and back into the same project, now in the account", async ({ page, browser }) => {
  const { bad, cloud } = watch(page), email = who(); const first = await page.goto("/"); expect(first!.headers()["content-security-policy"]).toContain(`connect-src 'self' ${CLOUD};`);
  await template(page, /^Blink/); await page.getByLabel("Project name").fill("My lamp"); await saved(page, "in this browser"); expect(cloud).toEqual([]);
  await button(page, "Sign in to save everywhere").click(); await shot(page, "si-window"); await page.keyboard.press("Escape"); await expect(box(page)).toHaveCount(0);
  await page.getByLabel("Project name").fill("My lamp 2"); await google(page, email); await expect(page).toHaveURL(/\/project\//); await expect(page.getByLabel("Project name")).toHaveValue("My lamp 2"); expect(page.url()).not.toContain("code="); await saved(page); await shot(page, "si-project");
  await page.getByLabel("Project name").fill("My lamp 3"); await saved(page); await page.reload(); await expect(page.getByLabel("Project name")).toHaveValue("My lamp 3"); await button(page, "My projects").click(); await expect(page.getByRole("link", { name: "My lamp 3" })).toHaveCount(1); await expect(button(page, "Move to my account")).toHaveCount(0); await expect(page.getByText("kept in this browser only")).toHaveCount(0); expect(bad).toEqual([]);
  // Another computer.
  const other = await (await browser.newContext({ baseURL: "http://localhost:5197" })).newPage(); await other.goto("/"); await google(other, email); await expect(other.getByRole("link", { name: "My lamp 3" }).last()).toBeVisible(); await other.context().close();
});

test("lab progress and other guest projects come along", async ({ page }) => {
  await page.goto("/"); await template(page, /^Night light/); await saved(page, "in this browser"); await button(page, "My projects").click(); await page.locator("[data-lab=blink]").getByRole("button").first().click(); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno R3" }).click(); await expect(page.getByTestId("lab-panel")).toBeVisible();
  await google(page, who()); await expect(page.getByTestId("lab-panel")).toBeVisible(); const lab = page.url(); await button(page, "My projects").click(); await expect(page.getByText("One guest project is still stored only in this browser.")).toBeVisible(); await shot(page, "si-move"); await button(page, "Move to my account").click(); await expect(button(page, "Move to my account")).toHaveCount(0); await expect(page.locator("a[tabindex='-1']")).toHaveCount(2); await expect(page.locator(`a[href="${new URL(lab).pathname}"]`).first()).toBeVisible();
});

test("changing your mind at Google leaves everything as it was", async ({ page }) => {
  await page.goto("/"); await template(page, /^Blink/); await saved(page, "in this browser"); const at = page.url(); await button(page, "Sign in to save everywhere").click(); await button(page, "Continue with Google").click(); await button(page, "Cancel").click();
  await expect(page).toHaveURL(at); await expect(page.getByLabel("Project name")).toHaveValue("Blink"); await expect(button(page, "Sign in to save everywhere")).toBeVisible();
  await page.goto("/?code=made-up"); await expect(page.getByRole("alert")).toContainText("Signing in didn't finish"); await expect(page).toHaveURL("/"); await expect(page.getByRole("link", { name: "Blink" }).last()).toBeVisible();
});

test("logging out goes back to guest, and deleting the account removes it all", async ({ page }) => {
  const email = who(); await page.goto("/"); await google(page, email); await template(page, /^Blink/); await saved(page); await button(page, "Your account").click(); await expect(page.getByRole("dialog", { name: "Your account" })).toContainText(email); await shot(page, "si-account"); await button(page, "Log out").click();
  await expect(page).toHaveURL("/"); await expect(page.getByRole("region", { name: "Welcome" })).toBeVisible(); await page.reload(); await expect(button(page, "Sign in to save everywhere")).toBeVisible();
  await google(page, email); await expect(page.getByRole("link", { name: "Blink" }).last()).toBeVisible(); await button(page, "Your account").click(); await button(page, "Delete my account").click(); await expect(button(page, "Keep my account")).toBeFocused(); await shot(page, "si-delete"); await button(page, "Keep my account").click(); await button(page, "Delete my account").click(); await button(page, "Delete everything").click(); await expect(button(page, "Sign in to save everywhere")).toBeVisible();
  await google(page, email); await expect(page.getByRole("region", { name: "Welcome" })).toBeVisible();
});

test("a sign-in that ends while working loses nothing", async ({ page }) => {
  const email = who(); await page.goto("/"); await google(page, email); await template(page, /^Blink/); await saved(page); await page.request.get(`${CLOUD}/test/end?email=${email}`);
  await page.getByLabel("Project name").fill("Typed after"); await expect(page.getByRole("alert").filter({ hasText: "You've been signed out" })).toBeVisible(); await shot(page, "si-lost");
  await google(page, email, "Sign in again"); await expect(page.getByLabel("Project name")).toHaveValue("Typed after (recovered)"); await saved(page); await button(page, "My projects").click(); await expect(page.getByRole("link", { name: "Blink" }).last()).toBeVisible();
});

test("when Supabase can't be reached, work waits and is saved later", async ({ page, context }) => {
  await page.goto("/"); await google(page, who()); await template(page, /^Blink/); await saved(page); await context.route(`${CLOUD}/**`, (r) => r.abort()); await page.getByLabel("Project name").fill("Offline name"); await expect(page.getByTestId("save-status")).toHaveText("Couldn't save. Retrying…");
  await context.unroute(`${CLOUD}/**`); await expect(page.getByTestId("save-status")).toHaveText("Saved to your account", { timeout: 10_000 });
  await context.route(`${CLOUD}/**`, (r) => r.abort()); await button(page, "My projects").click(); await expect(page.getByRole("alert").filter({ hasText: "Can't reach your account right now" })).toHaveCount(1); await shot(page, "si-offline");
  await context.unroute(`${CLOUD}/**`); await button(page, "Try again").click(); await expect(page.getByRole("link", { name: "Offline name" }).last()).toBeVisible(); await context.route(`${CLOUD}/**`, (r) => r.abort());
  // Logging out still works, and guest use carries on.
  await button(page, "Your account").click(); await button(page, "Log out").click(); await expect(page.getByRole("region", { name: "Welcome" })).toBeVisible(); await template(page, /^Blink/); await saved(page, "in this browser");
});

test("an old sign-in that can't be renewed offers guest use at once", async ({ page, context }) => {
  await page.goto("/"); await google(page, who()); await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("protolab:session")!); s.expires_at = 1; localStorage.setItem("protolab:session", JSON.stringify(s)); }); await context.route(`${CLOUD}/**`, (r) => r.abort());
  await page.reload(); await expect(page.getByRole("alert")).toContainText("you can work as a guest until it's back", { timeout: 15_000 }); await context.unroute(`${CLOUD}/**`); await button(page, "Try again").click(); await expect(button(page, "Your account")).toBeVisible();
});

test("two tabs can't overwrite each other, and one logging out tells the other", async ({ page, context }) => {
  await page.goto("/"); await google(page, who()); await template(page, /^Blink/); await saved(page); const other = await context.newPage(); await other.goto(page.url()); await expect(other.getByLabel("Project name")).toHaveValue("Blink"); await page.getByLabel("Project name").fill("One"); await saved(page); await other.getByLabel("Project name").fill("Two"); await expect(other.getByText("changed in another tab")).toBeVisible(); await other.getByRole("button", { name: "Keep this version" }).click(); await saved(other);
  await button(page, "Your account").click(); await button(page, "Log out").click(); await expect(button(page, "Sign in to save everywhere")).toBeVisible(); await expect(button(other, "Sign in again")).toBeVisible();
});

test("the privacy page is one click away and says how to delete everything", async ({ page }) => { await page.goto("/"); await page.getByRole("link", { name: "Privacy" }).click(); await expect(page.getByRole("heading", { name: "Privacy", exact: true })).toBeInViewport(); await expect(page.getByText("Delete my account")).toBeVisible(); await shot(page, "si-privacy"); await page.getByRole("link", { name: "Back to ProtoLab" }).click(); await expect(page).toHaveURL("/"); });
