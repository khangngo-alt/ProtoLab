import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const SITE = "http://localhost:5198", ACCOUNTS = "http://localhost:5197", CLOUD = "http://localhost:8798";
/** While the site is being updated, a file can be missing, and Cloudflare answers with the front page instead. Gives back a way to end that. */
async function missing(on: BrowserContext, file: RegExp) {
  let gone = true;
  await on.route(file, (r) => (gone ? r.fulfill({ contentType: "text/html", headers: { "x-content-type-options": "nosniff" }, body: "<!doctype html>" }) : r.continue()));
  return () => { gone = false; };
}
const welcome = (page: Page) => page.getByRole("region", { name: "Welcome" });

test("a visitor who arrives during an update gets the page as soon as it's there", async ({ page, context }) => {
  const back = await missing(context, /assets\/index-.*\.js/);
  await page.goto(SITE); await expect(page.getByRole("status")).toContainText("being updated"); back();
  await expect(welcome(page)).toBeVisible({ timeout: 10_000 });
});

test("a missing style sheet is fetched again too", async ({ page, context }) => {
  const back = await missing(context, /assets\/index-.*\.css/); const again = page.waitForEvent("framenavigated", { predicate: () => true });
  await page.goto(SITE); await again; back();
  await expect(async () => expect(await page.evaluate(() => getComputedStyle(document.querySelector("header")!).display)).toBe("flex")).toPass({ timeout: 10_000 });
});

test("if the site stays broken it says so, stops reloading, and Try again works", async ({ page, context }) => {
  const back = await missing(context, /assets\/index-.*\.js/); let loads = 0; page.on("load", () => loads++);
  await page.goto(SITE); await expect(page.getByRole("alert")).toContainText("ProtoLab didn't load", { timeout: 20_000 }); const n = loads; await page.waitForTimeout(3000); expect(loads).toBe(n);
  back(); await page.getByRole("button", { name: "Try again" }).click(); await expect(welcome(page)).toBeVisible();
});

test("when a project can't load, there is a message and a way back", async ({ page, context }) => {
  const back = await missing(context, /assets\/Bench-.*\.js/);
  await page.goto(SITE); await page.getByRole("button", { name: /^Blink/ }).click(); await expect(page.getByRole("alert")).toContainText("didn't load"); await page.waitForTimeout(1500); await expect(page.getByRole("alert")).toContainText("didn't load");
  await expect(page.getByRole("link", { name: "My projects" })).toBeVisible(); back(); await page.getByRole("button", { name: "Try again" }).click(); await expect(page.getByLabel("Project name")).toHaveValue("Blink");
});

test("when the 3D view can't load, the rest of the project stays and nothing is lost", async ({ page, context }) => {
  const back = await missing(context, /assets\/View3D-.*\.js/), three = page.getByRole("radio", { name: "3D" }), name = page.getByLabel("Project name");
  await page.goto(SITE); await page.getByRole("button", { name: /^Blink/ }).click(); await name.fill("Kept"); const again = page.waitForEvent("load"); await three.click(); await again;
  await expect(page.getByRole("alert").filter({ hasText: "The 3D view didn't load" })).toBeVisible(); await expect(name).toHaveValue("Kept");
  await page.getByRole("radio", { name: "Breadboard" }).click(); await expect(page.locator("[data-type=led]")).toHaveCount(1); await name.fill("Kept too");
  await three.click(); await expect(page.getByRole("alert").filter({ hasText: "The 3D view didn't load" })).toBeVisible(); back(); await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("bench3d")).toBeVisible({ timeout: 15_000 }); await expect(name).toHaveValue("Kept too");
});

test("a browser that blocks site storage gets an explanation", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Access is denied", "SecurityError"); } }));
  await page.goto(SITE); await expect(page.getByRole("alert")).toContainText("blocking storage"); await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("coming back from Google doesn't wait forever for an account service that never answers", async ({ page, context }) => {
  await context.route(`${CLOUD}/**`, () => {});
  await page.goto(`${ACCOUNTS}/privacy`); await page.evaluate(() => localStorage.setItem("protolab:session-code-verifier", JSON.stringify("x".repeat(60))));
  await page.goto(`${ACCOUNTS}/?code=waiting`); await expect(page.getByRole("alert")).toContainText("Signing in didn't finish", { timeout: 12_000 }); await expect(welcome(page)).toBeVisible();
});

test("the dashboard says so when a signed-in student's projects never arrive", async ({ page, context }) => {
  await page.goto(ACCOUNTS); await page.getByRole("button", { name: "Sign in to save everywhere" }).click(); await page.getByRole("button", { name: "Continue with Google" }).click(); await page.getByLabel("Email").fill(`e2e${crypto.randomUUID()}@example.com`); await page.getByRole("button", { name: "Continue" }).click(); await expect(page.getByRole("button", { name: "Your account" })).toBeVisible();
  await context.route(`${CLOUD}/**`, () => {}); await page.reload();
  await expect(page.getByRole("alert").filter({ hasText: "Can't reach your account right now" })).toBeVisible({ timeout: 12_000 }); await expect(page.getByRole("button", { name: /^Blink/ })).toBeVisible();
  await context.unroute(`${CLOUD}/**`); await page.getByRole("button", { name: "Try again" }).click(); await expect(page.getByText("Nothing here yet")).toBeVisible();
});
