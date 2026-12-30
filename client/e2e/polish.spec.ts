import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const PUBLIC = "http://localhost:5198", SIGN_IN = "http://localhost:5197";
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** An automatic accessibility check. It finds missing names, low contrast and broken structure, not everything. */
const clean = async (page: Page, what: string) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${what}: ${v.id} at ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
};
const blink = async (page: Page) => { await page.goto("/"); await page.getByRole("button", { name: /^Blink/ }).click(); await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible(); await expect(page.getByTestId("ta-panel")).toContainText("I don't see a problem"); };

test("the dashboard and its windows pass the accessibility check", async ({ page }) => {
  await page.goto("/"); await expect(page.getByRole("region", { name: "Parts library" })).toBeVisible(); await clean(page, "welcome");
  await button(page, "A night light").click(); await expect(page.getByTestId("plan")).toBeVisible(); await clean(page, "plan"); await page.keyboard.press("Escape");
  await page.getByRole("region", { name: "Parts library" }).getByRole("button", { name: "Capacitor" }).click(); await expect(page.getByTestId("part-page")).toBeVisible(); await clean(page, "part page"); await page.keyboard.press("Escape");
  await blink(page); await button(page, "My projects").click(); await expect(page.getByRole("link", { name: "Blink" })).toBeVisible(); await clean(page, "projects");
  await page.goto("/login"); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await clean(page, "local sign-in");
});

test("the bench and every tab pass the accessibility check", async ({ page }) => {
  await blink(page); await expect(page).toHaveTitle("Blink - ProtoLab"); await clean(page, "bench");
  await button(page, "Explain LED").click(); await expect(page.getByTestId("part-page")).toBeVisible(); await clean(page, "Explain tab"); await shot(page, "po-explain"); await button(page, "Close this page").click();
  await button(page, "Hide code").click(); await clean(page, "code hidden"); await button(page, "Show code").click();
  await button(page, "Run").click();
  for (const t of ["Terminal", "Serial monitor", "Plotter", "Signals", "Shopping"]) { await page.getByRole("tab", { name: t }).click(); await clean(page, t); }
  await button(page, "Stop").click(); await button(page, "Ask Gemini").click(); await clean(page, "Gemini"); await page.keyboard.press("Escape");
  await button(page, "Checkpoints").click(); await clean(page, "checkpoints"); await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "3D" }).click(); await expect(page.getByTestId("bench3d")).toHaveAttribute("data-ready", "yes", { timeout: 15_000 }); await clean(page, "3D view");
});

test("the sign-in window and privacy page pass the accessibility check", async ({ page }) => {
  await page.goto(SIGN_IN); await button(page, "Sign in to save everywhere").click(); await expect(page.getByRole("dialog")).toBeVisible(); await clean(page, "sign-in");
  await page.goto(`${SIGN_IN}/privacy`); await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible(); await clean(page, "privacy");
});

test("the first lab can be wired and run without a mouse", async ({ page }) => {
  await page.goto("/"); const press = async (name: string) => { await button(page, name).focus(); await page.keyboard.press("Enter"); };
  await press("Light your first LED"); await expect(page.getByTestId("lab-panel")).toContainText("0 of 6 steps");
  await press("Parts and wires list"); const list = page.getByRole("region", { name: "Parts and wires" }); await expect(button(page, "Close the list")).toBeFocused();
  await press("LED"); await list.getByLabel(/^Put .* in hole/).selectOption({ label: "e13" }); await expect(list.getByRole("list", { name: "Where its legs are" })).toContainText("Cathode (-), short leg: e14");
  await press("Resistor"); await list.getByLabel(/^Put .* in hole/).selectOption({ label: "a9" }); await expect(list.getByRole("list", { name: "Where its legs are" })).toContainText("a13");
  const connect = async (a: [string, string], b: [string, string]) => {
    for (const [side, [part, pin]] of [["From", a], ["To", b]] as const) { await list.getByLabel(`${side}: part`).selectOption({ label: part }); await list.getByLabel(`${side}: pin`).selectOption({ label: pin }); }
    await button(page, "Connect").focus(); await page.keyboard.press("Enter"); await expect(list.getByRole("status")).toHaveText(`Connected ${a.join(" ")} to ${b.join(" ")}.`);
  };
  await connect(["Arduino Uno R3", "5V"], ["Half-size breadboard", "b9"]); await connect(["Half-size breadboard", "b14"], ["Arduino Uno R3", "GND"]);
  await clean(page, "list"); await shot(page, "po-list"); await press("Run"); await expect(page.getByTestId("lab-panel")).toContainText("5 of 6 steps");
  await press("Close the list"); await expect(button(page, "Parts and wires list")).toBeFocused();
});

test("arrow keys go along the tabs and leave the selected part alone", async ({ page }) => {
  await blink(page); await button(page, "Parts and wires list").click(); await button(page, "Red LED").click(); const legs = page.getByRole("list", { name: "Where its legs are" }), was = await legs.textContent();
  await page.getByRole("tab", { name: "Lab TA" }).focus(); await page.keyboard.press("ArrowRight"); await expect(page.getByRole("tab", { name: "Terminal" })).toBeFocused(); await expect(page.getByRole("tab", { name: "Terminal" })).toHaveAttribute("aria-selected", "true"); expect(await legs.textContent()).toBe(was);
  await button(page, "Red LED").focus(); await page.keyboard.press("ArrowRight"); await expect(legs).not.toHaveText(was!); await page.keyboard.press("ControlOrMeta+z"); await button(page, "Red LED").click(); await expect(legs).toHaveText(was!);
});

test("a held button works from the keyboard", async ({ page }) => {
  await page.goto("/"); await page.getByRole("button", { name: /^Button and LED/ }).click(); await expect(page.getByTestId("workbench")).toBeVisible(); await button(page, "Parts and wires list").click(); await page.getByRole("region", { name: "Parts and wires" }).getByRole("button", { name: "Pushbutton", exact: true }).click(); await button(page, "Run").click();
  const hold = button(page, "Hold down to press it"), bright = async () => Number(await page.locator("[data-type=led] [data-brightness]").first().getAttribute("data-brightness")); await hold.focus(); await expect.poll(bright).toBe(0);
  await page.keyboard.down("Space"); await expect.poll(bright).toBeGreaterThan(0.2); await page.keyboard.up("Space"); await expect.poll(bright).toBe(0);
});

test("on a phone the dashboard fits, and the bench says it needs more room", async ({ browser }) => {
  const page = await (await browser.newContext({ baseURL: "http://localhost:5199", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(), wide = () => page.evaluate(() => document.documentElement.scrollWidth);
  await page.goto("/"); await expect(page.getByRole("heading", { name: "Start from a template" })).toBeAttached(); expect(await wide()).toBe(390); await clean(page, "phone dashboard");
  await page.getByRole("region", { name: "Parts library" }).getByRole("button", { name: "Capacitor" }).tap(); await expect(page.getByTestId("part-page")).toBeVisible(); expect(await wide()).toBe(390); await page.keyboard.press("Escape");
  await button(page, "Light your first LED").tap(); await expect(page.getByRole("heading", { name: "The bench needs a bigger screen" })).toBeVisible(); await clean(page, "phone bench"); await shot(page, "po-phone");
  await button(page, "Open it here anyway").tap(); await expect(page.getByTestId("workbench")).toBeVisible();
});

test("a tablet has room for the whole bench", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 }); await page.goto("/"); await button(page, "Light your first LED").click(); await expect(page.getByTestId("workbench")).toBeVisible();
  const box = await page.getByRole("main").evaluate((m) => [m.scrollWidth, m.clientWidth]); expect(box[0]).toBe(box[1]); await expect(button(page, "Multimeter")).toBeInViewport({ ratio: 1 }); await shot(page, "po-tablet");
});

test("a wrong address says so, and leads back", async ({ page }) => {
  await page.goto("/no/such/page"); await expect(page.getByRole("heading", { name: "This page isn't here" })).toBeVisible(); await expect(page).toHaveTitle("Page not found - ProtoLab"); await clean(page, "missing page");
  await page.getByRole("link", { name: "Go to the dashboard" }).click(); await expect(page).toHaveURL("/");
  await page.goto("/project/nothing"); await expect(page.getByRole("heading", { name: "This project didn't open" })).toBeVisible();
});

test("a shared link has a picture and a description", async ({ page, request }) => {
  await page.goto(PUBLIC); const meta = (p: string) => page.locator(`meta[property="${p}"]`).getAttribute("content");
  expect(await meta("og:image")).toMatch(/^https:\/\/.+\/share\.png$/); expect(await meta("og:description")).toContain("free electronics lab");
  const r = await request.get(`${PUBLIC}/share.png`); expect(r.headers()["content-type"]).toBe("image/png"); expect((await r.body()).length).toBeLessThan(300_000);
});

test("the first page doesn't wait for the simulator, the editor or the code writer", async ({ page }) => {
  let main = 0; page.on("response", async (r) => { if (/index-[^/]+\.js$/.test(r.url())) main = (await r.body()).length; });
  await page.route(/(simulation|rules)-[^/]+\.js$/, (r) => r.abort()); await page.goto(PUBLIC); await expect(page.getByRole("button", { name: "Light your first LED" })).toBeVisible();
  // It was 1,018 kB before the simulator was split off. A jump back means something pulled it in again.
  await expect.poll(() => main).toBeGreaterThan(0); expect(main).toBeLessThan(700_000);
});
