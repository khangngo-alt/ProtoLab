import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
/** Screen position of a spot on the bench, in breadboard-hole units. */
const at = (page: Page, x: number, y: number) => page.evaluate(([gx, gy]) => {
  const g = document.querySelector<SVGGElement>("[data-testid=workbench] svg > g")!;
  const p = new DOMPoint(gx * 10, gy * 10).matrixTransform(g.getScreenCTM()!);
  return { x: p.x, y: p.y };
}, [x, y]);
async function click(page: Page, x: number, y: number) { const p = await at(page, x, y); await page.mouse.move(p.x, p.y); await page.mouse.click(p.x, p.y); }
async function place(page: Page, name: string, x: number, y: number) {
  const p = await at(page, x, y), b = (await page.getByTestId("workbench").boundingBox())!;
  await page.getByRole("button", { name, exact: true }).dragTo(page.getByTestId("workbench"), { targetPosition: { x: p.x - b.x, y: p.y - b.y } });
}
/** Breadboard hole on the starter project's board, which sits at (-3, -26). */
const hole = (col: number, row: string) => [-3 + 1 + col, -26 + { a: 5, b: 6, c: 7, d: 8, e: 9, f: 12 }[row]!] as const;
const D13 = [11.4, 1] as const, GND = [10.4, 1] as const, V5 = [15, 20] as const;
const led = (page: Page) => page.locator("[data-type=led] [data-brightness]");
const bright = async (page: Page) => Number(await led(page).getAttribute("data-brightness"));

async function register(page: Page) {
  const email = `e2e-${crypto.randomUUID()}@example.com`;
  await page.goto("/login");
  await shot(page, "signin");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct horse");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "My projects" })).toBeVisible();
  return email;
}
async function newProject(page: Page) {
  await page.getByRole("button", { name: "New project" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Arduino Uno" }).click();
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
}
async function buildBlink(page: Page) {
  // The resistor's box is centred on its body; its first lead lands two holes to the left.
  await place(page, "Resistor", hole(9, "a")[0] + 2, hole(9, "a")[1]);
  await place(page, "LED", hole(13, "e")[0] + 0.5, hole(13, "e")[1] - 1.15);
  await click(page, ...D13); await click(page, ...hole(9, "c"));
  await click(page, ...hole(14, "b")); await click(page, ...GND);
}

test("a new student wires Blink, sees the resistor warning, and finds everything saved", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await register(page);
  await newProject(page);
  await buildBlink(page);
  await expect(page.locator("[data-wire]")).toHaveCount(2);
  await expect(page.getByTestId("ta-panel")).toContainText("I don't see a problem");
  const rail = await at(page, 10, -26 + 2);
  await page.mouse.move(rail.x, rail.y);
  await expect(page.getByRole("tooltip")).toContainText("Every hole along this + rail");
  await shot(page, "rail");

  await page.getByRole("button", { name: "Run" }).click();
  await expect.poll(() => bright(page), { intervals: [50] }).toBeGreaterThan(0.5);
  await expect(page.locator("[data-live-pin=D13]")).toBeVisible();
  await expect(page.locator("[data-wire][data-live]")).toHaveCount(1);
  await shot(page, "running");
  await expect.poll(() => bright(page), { intervals: [50] }).toBe(0);
  await expect(page.getByTestId("serial")).toContainText(/on\s+off/);
  await page.getByRole("button", { name: "Stop" }).click();

  // Swap the resistor for a plain wire.
  await click(page, hole(9, "a")[0] + 2, hole(9, "a")[1]);
  await page.keyboard.press("Delete");
  await click(page, ...hole(9, "b")); await click(page, ...hole(13, "a"));
  await page.getByRole("tab", { name: "Lab TA" }).click();
  const card = page.locator("[data-rule=led-no-resistor]");
  await expect(card).toContainText("Whoa!");
  await card.getByRole("button", { name: "Show me Ohm's Law" }).click();
  await shot(page, "warning");
  await page.getByRole("button", { name: "Run" }).click();
  await expect(led(page)).toHaveAttribute("data-burned", "true");
  await shot(page, "burned");
  await page.getByRole("button", { name: "Stop" }).click();
  await card.getByRole("button", { name: /Add a 220/ }).click();
  await expect(page.getByTestId("ta-panel")).toContainText("I don't see a problem");
  await shot(page, "fixed");

  await page.getByLabel("Project name").fill("My first blink");
  await expect(page.getByTestId("save-status")).toHaveText("Saved to your account");
  const wires = await page.locator("[data-wire]").count();
  await page.reload();
  await expect(page.getByLabel("Project name")).toHaveValue("My first blink");
  await expect(page.locator("[data-wire]")).toHaveCount(wires);
  await expect(page.locator("[data-type=resistor]")).toHaveCount(1);
  await page.getByRole("button", { name: "My projects" }).click();
  await expect(page.getByRole("link", { name: /My first blink/ })).toBeVisible();
  await shot(page, "dashboard");
  expect(errors).toEqual([]);
});

test("a short circuit pauses the simulation and can be undone", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await newProject(page);
  await click(page, ...V5); await click(page, 16, 20);
  await expect(page.locator("[data-rule=short-circuit]")).toBeVisible();
  await page.getByRole("button", { name: "Run" }).click();
  await expect(page.getByTestId("ta-panel")).toContainText("I paused the simulation");
  await shot(page, "short");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("[data-wire]")).toHaveCount(0);
  await expect(page.locator("[data-rule=short-circuit]")).toHaveCount(0);
});

test("pressing a button on the bench changes what the code reads, and code errors show their line", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await newProject(page);
  await place(page, "Pushbutton", hole(20, "e")[0] + 1, -26 + 10.5);
  await click(page, 18 + 5, 1); await click(page, ...hole(20, "a"));      // pin 2
  await click(page, ...hole(22, "a")); await click(page, ...GND);
  const type = async (code: string) => {
    await page.locator(".monaco-editor .view-lines").click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(code);
  };
  await type("void setup() {\n  pinMode(2, INPUT_PULLUP);\n  Serial.begin(9600)\n}\nvoid loop() { Serial.println(digitalRead(2)); delay(50); }");
  await page.getByRole("button", { name: "Run" }).click();
  await expect(page.getByTestId("code-error")).toContainText("Line 3.");
  await shot(page, "code-error");
  await type("void setup() { pinMode(2, INPUT_PULLUP); Serial.begin(9600); }\nvoid loop() { Serial.println(digitalRead(2)); delay(50); }");
  await page.getByRole("button", { name: "Run" }).click();
  const serial = page.getByTestId("serial");
  await expect(serial).toContainText("1");
  await expect(serial).not.toContainText("0");
  const p = await at(page, hole(20, "e")[0] + 1, -26 + 10.5);
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  await expect(serial).toContainText("0");
  await page.mouse.up();
  await expect(serial).toContainText(/0(\s+1){2,}\s*$/);
});

test("guest work survives a reload and moves into a new account", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await newProject(page);
  await page.getByLabel("Project name").fill("Guest circuit");
  await expect(page.getByTestId("save-status")).toHaveText("Saved in this browser");
  await page.reload();
  await expect(page.getByLabel("Project name")).toHaveValue("Guest circuit");
  await page.getByRole("button", { name: "Create account" }).click();
  await register(page);
  await page.getByRole("button", { name: "Move to my account" }).click();
  await expect(page.getByRole("link", { name: /Guest circuit/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Move to my account" })).toHaveCount(0);
});

test("a second tab can't silently overwrite the first", async ({ page, context }) => {
  await register(page);
  await newProject(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByLabel("Project name")).toHaveValue("Untitled project");
  await page.getByLabel("Project name").fill("From tab one");
  await expect(page.getByTestId("save-status")).toHaveText("Saved to your account");
  await other.getByLabel("Project name").fill("From tab two");
  await expect(other.getByText("changed in another tab")).toBeVisible();
  await other.getByRole("button", { name: "Load the other version" }).click();
  await expect(other.getByLabel("Project name")).toHaveValue("From tab one");
});

test("the TA coaches a misplaced wire: point, show, fix by hand, confirm", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await newProject(page);
  await buildBlink(page);
  const ta = page.getByTestId("ta-panel"), reply = page.getByTestId("ta-reply");
  await expect(ta).toContainText("I don't see a problem");
  // Undo the GND wire and put it back one row too far.
  await page.getByRole("button", { name: "Undo" }).click();
  await click(page, ...hole(15, "b")); await click(page, ...GND);
  await expect(ta).toContainText("Your black wire is one row off");
  await expect(ta).toContainText("The resistor is in the right spot.");
  await ta.getByRole("button", { name: "Show me where" }).click();
  await expect(page.locator("[data-testid=ghost] [data-spot=b14]")).toBeVisible();
  await ta.getByRole("button", { name: "Why?" }).click();
  await shot(page, "coach");
  await ta.getByRole("button", { name: "Move it for me" }).click();
  await expect(reply).toContainText("That's it.");
  await shot(page, "coach-fixed");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(ta).toContainText("one row off");
  // Now by hand.
  await page.getByRole("button", { name: "Undo" }).click();
  await click(page, ...hole(14, "b")); await click(page, ...GND);
  await expect(reply).toContainText("That's it.");
});

test("the TA compares the code with the wiring", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await newProject(page);
  await buildBlink(page);
  await page.getByRole("button", { name: "Undo" }).click(); await page.getByRole("button", { name: "Undo" }).click();
  await click(page, 12.4, 1); await click(page, ...hole(9, "c"));
  await click(page, ...hole(14, "b"));  await click(page, ...GND);
  const ta = page.getByTestId("ta-panel");
  await expect(ta).toContainText("Your code uses pin 13, but this wire is in pin 12");
  await shot(page, "coach-code");
  await ta.getByRole("button", { name: "Change the code to pin 12" }).click();
  await expect(page.locator(".monaco-editor")).toContainText(/digitalWrite\(12/);
  await expect(page.getByTestId("ta-reply")).toContainText("agree");
  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("ControlOrMeta+Z");
  await expect(page.locator(".monaco-editor")).toContainText(/digitalWrite\(13/);
});
