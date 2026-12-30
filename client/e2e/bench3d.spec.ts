import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const template = async (page: Page, name: string) => { await page.goto("/"); await page.getByRole("button", { name: new RegExp(`^${name}`) }).click(); await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible(); };
const view = (page: Page, name: "Breadboard" | "Schematic" | "3D") => page.getByRole("radio", { name, exact: true }).click();
const bench = (page: Page) => page.getByTestId("bench3d");
const open3d = async (page: Page, name: string) => { await template(page, name); await view(page, "3D"); await expect(bench(page)).toHaveAttribute("data-ready", "yes", { timeout: 15_000 }); };
const run = (page: Page) => page.getByRole("button", { name: "Run", exact: true }).click();
/** Where the camera is, which changes only when the view does. */
const eye = async (page: Page) => (await bench(page).getAttribute("data-eye"))!.split(",").map(Number);

test("the bench in 3D: it loads only when asked for, stays after a reload, and lights up", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const files: string[] = []; page.on("request", (r) => files.push(r.url())); await template(page, "Blink"); expect(files.filter((f) => /View3D/.test(f))).toEqual([]);
  await view(page, "3D"); await expect(bench(page)).toHaveAttribute("data-ready", "yes", { timeout: 15_000 }); expect(files.some((f) => /View3D/.test(f))).toBe(true); await shot(page, "3d-blink");
  await expect(page).toHaveURL(/view=3d/); await page.reload(); await expect(bench(page)).toHaveAttribute("data-ready", "yes", { timeout: 15_000 });
  await run(page); await expect(bench(page)).toHaveAttribute("data-lit", /led/); await shot(page, "3d-blink-on"); await expect(bench(page)).toHaveAttribute("data-lit", "");
  await view(page, "Breadboard"); await expect(page.getByTestId("workbench")).toBeVisible(); expect(errors).toEqual([]);
});
test("turning, zooming and the view buttons", async ({ page }) => {
  await open3d(page, "Traffic light"); const start = await eye(page), box = (await bench(page).boundingBox())!, mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(mid.x, mid.y); await page.mouse.down(); await page.mouse.move(mid.x + 120, mid.y, { steps: 6 }); await page.mouse.up(); await expect.poll(async () => Math.abs((await eye(page))[0] - start[0])).toBeGreaterThan(5); await shot(page, "3d-turned");
  const far = async () => Math.hypot(...(await eye(page))), was = await far(); await page.mouse.wheel(0, -400); await expect.poll(far).toBeLessThan(was - 3);
  for (const [name, check] of [["Top", (e: number[]) => e[1] > Math.abs(e[2]) * 1.5], ["Front", (e: number[]) => e[2] > e[1] * 2], ["Side", (e: number[]) => e[0] > e[1] * 2]] as const) { await page.getByRole("button", { name, exact: true }).click(); await expect.poll(async () => check(await eye(page))).toBe(true); await shot(page, `3d-${name}`); }
  await page.getByRole("button", { name: "Fit to screen" }).click(); const fitted = await eye(page); await page.getByRole("button", { name: "Zoom in" }).click(); await expect.poll(async () => (await eye(page)).join()).not.toBe(fitted.join());
  await page.getByRole("application", { name: /3D/ }).focus(); const before = await eye(page); await page.keyboard.press("ArrowLeft"); await expect.poll(async () => (await eye(page)).join()).not.toBe(before.join());
});
test("a button can be pressed with the mouse and from the keyboard", async ({ page }) => {
  await open3d(page, "Button and LED"); await run(page); await page.waitForTimeout(500); const key = page.getByRole("button", { name: /^Press/ }), at = (await key.getAttribute("data-at"))!.split(",").map(Number), box = (await bench(page).boundingBox())!, before = await eye(page);
  await page.mouse.move(box.x + at[0], box.y + at[1]); await page.mouse.down(); await expect(bench(page)).toHaveAttribute("data-lit", /led/); await shot(page, "3d-pressed"); await page.mouse.move(box.x + at[0] + 60, box.y + at[1]); await page.mouse.up(); await expect(bench(page)).toHaveAttribute("data-lit", ""); expect(await eye(page)).toEqual(before);
  await key.focus(); await page.keyboard.down("Space"); await expect(bench(page)).toHaveAttribute("data-lit", /led/); await page.keyboard.up("Space"); await expect(bench(page)).toHaveAttribute("data-lit", "");
});
test("the remote works in 3D", async ({ page }) => {
  await open3d(page, "Remote-controlled light"); await expect(page.getByRole("group", { name: "Remote" })).toHaveCount(0); await run(page); await page.waitForTimeout(500);
  await page.getByRole("group", { name: "Remote" }).getByRole("button").first().click(); await expect(bench(page)).toHaveAttribute("data-lit", /led/); await shot(page, "3d-remote");
});
const part = (id: string, type: string, x: number, y: number, props = {}) => ({ id, type, x, y, rotation: 0, props });
const wire = (id: string, a: string, b: string) => { const ref = (s: string) => ({ part: s.split(".")[0], pin: s.split(".")[1] }); return { id, from: ref(a), to: ref(b), color: "#e5484d", bends: [] }; };
const bring = async (page: Page, parts: unknown[], wires: unknown[]) => {
  await page.goto("/"); const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Import project" }).click()]);
  await c.setFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "protolab", version: 1, name: "Trouble", doc: { version: 1, parts, wires, files: [{ name: "sketch.ino", language: "cpp", content: "void setup() { pinMode(13, OUTPUT); digitalWrite(13, HIGH); }\nvoid loop() {}\n" }] } })) });
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible(); await view(page, "3D"); await expect(bench(page)).toHaveAttribute("data-ready", "yes", { timeout: 15_000 });
};
test("an LED on a battery without a resistor smokes, and the TA says why", async ({ page }) => {
  await bring(page, [part("bat", "battery-9v", 0, 0), part("led", "led", 12, 4, { color: "red" })], [wire("1", "bat.+", "led.A"), wire("2", "bat.-", "led.K")]); await expect(bench(page)).toHaveAttribute("data-smoke", "");
  await run(page); await expect(bench(page)).toHaveAttribute("data-smoke", "led", { timeout: 10_000 }); await expect(page.getByTestId("ta-panel")).toContainText(/resistor/i); await page.waitForTimeout(600); await shot(page, "3d-smoke");
});
test("a short circuit sparks, and the TA says why", async ({ page }) => {
  await bring(page, [part("uno", "arduino-uno", 0, 0)], [wire("1", "uno.5V", "uno.GND1")]); await run(page); await expect(bench(page)).toHaveAttribute("data-sparks", "1"); await expect(page.getByTestId("ta-panel")).toContainText(/short circuit/i); await page.waitForTimeout(600); await shot(page, "3d-sparks");
});
test("without WebGL it says so and stays on the breadboard", async ({ page }) => {
  await page.addInitScript(() => { const was = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) { return kind.startsWith("webgl") ? null : (was as (...a: unknown[]) => unknown).call(this, kind, ...rest); } as never; });
  await template(page, "Blink"); await view(page, "3D"); await expect(page.getByTestId("workbench")).toBeVisible(); await expect(page.getByTestId("swap-note")).toContainText("can't show 3D"); await expect(page.getByRole("radio", { name: "Breadboard" })).toBeChecked();
});
/** Pictures to look at, taken only when asked for. */
const looks = (name: string, f: (page: Page) => Promise<void>) => test(`pictures: ${name}`, async ({ page }) => { test.skip(!process.env.SHOTS, "Only for looking at"); await f(page); });
for (const name of ["Stepper dial", "Digit counter", "Transistor fan", "Reaction game", "Night light"]) looks(name, async (page) => { await open3d(page, name); await run(page); await page.waitForTimeout(2500); await shot(page, `3d-${name.replaceAll(" ", "-")}`); });
const ROWS: Record<string, [string, number, number, object?][]> = {
  small: [["resistor", 0, 0], ["capacitor", 8, 0], ["capacitor", 13, 0, { kind: "ceramic" }], ["npn", 18, 0], ["pushbutton", 24, 0], ["touch-pad", 31, 0], ["slide-switch", 36, 0], ["potentiometer", 43, 0], ["ldr", 50, 0], ["led", 56, 0, { color: "green" }], ["rgb-led", 61, 0], ["mcp3008", 0, 9], ["seven-segment", 13, 7], ["buzzer-active", 22, 10], ["buzzer-passive", 30, 10], ["ir-receiver", 38, 10], ["dht", 44, 10], ["pir", 53, 10], ["soil", 62, 10]],
  modules: [["hc-sr04", 6, 0], ["mpu6050", 20, 0], ["oled", 37, 0], ["lcd-i2c", 0, 12], ["lcd-1602", 40, 14], ["buck", 0, 30], ["uln2003", 24, 26], ["battery-9v", 44, 28], ["battery-aa", 56, 28]],
  machines: [["servo", 5, 14], ["dc-motor", 16, 12], ["stepper", 27, 14], ["l298n", 38, 0], ["bench-supply", 60, 2]],
  nano: [["breadboard-full", 0, 0], ["arduino-nano", 5, 8]], pico: [["breadboard-full", 0, 0], ["raspberry-pi-pico", 5, 7]], pi: [["raspberry-pi-4", 4, 2]],
};
for (const [name, list] of Object.entries(ROWS)) looks(name, async (page) => { await bring(page, list.map(([type, x, y, props], i) => part(`p${i}`, type, x, y, props)), []); await run(page); await page.waitForTimeout(500); await shot(page, `3d-all-${name}`); });
/** Smoothness, measured on a running project while the camera turns. Run it alone with SPEED=1: other tests would slow it down. */
test("speed", async ({ page }) => {
  test.skip(!process.env.SPEED, "Run alone"); test.setTimeout(60_000);
  const measure = () => page.evaluate(() => new Promise<{ fps: number; worst: number }>((done) => { const at: number[] = []; const tick = (t: number) => { at.push(t); if (t - at[0] < 4000) requestAnimationFrame(tick); else { const gaps = at.slice(1).map((x, i) => x - at[i]).sort((a, b) => a - b); done({ fps: Math.round((gaps.length * 1000) / (t - at[0])), worst: Math.round(gaps[Math.floor(gaps.length * 0.95)]) }); } }; requestAnimationFrame(tick); }));
  const card = await page.evaluate(() => { const g = document.createElement("canvas").getContext("webgl2")!, e = g.getExtension("WEBGL_debug_renderer_info"); return String(e && g.getParameter(e.UNMASKED_RENDERER_WEBGL)); }); console.log(card);
  for (const name of ["Blink", "Stepper dial", "Digit counter"]) {
    await template(page, name); await run(page); await page.waitForTimeout(1000); const flat = await measure(); await page.getByRole("button", { name: "Stop", exact: true }).click();
    const t = Date.now(); await view(page, "3D"); await expect(bench(page)).toHaveAttribute("data-ready", "yes"); const opened = Date.now() - t; await run(page); await page.waitForTimeout(1000);
    const box = (await bench(page).boundingBox())!, still = await measure(); await page.mouse.move(box.x + 300, box.y + 250); await page.mouse.down(); const going = measure(); for (let i = 0; i < 80; i++) { await page.mouse.move(box.x + 300 + 100 * Math.sin(i / 8), box.y + 250); await page.waitForTimeout(40); } const turning = await going; await page.mouse.up();
    console.log(name, "breadboard", flat, "3D", still, "3D turning", turning, "opened in", opened, "ms"); expect(turning.fps).toBeGreaterThan(25);
  }
});
test("without a graphics card it drops the shadows to stay usable", async ({ playwright, baseURL }) => {
  test.skip(!process.env.SPEED, "Run alone"); test.setTimeout(60_000);
  const browser = await playwright.chromium.launch({ channel: "chrome", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await open3d(page, "Stepper dial"); const box = (await bench(page).boundingBox())!, swing = async () => { await page.mouse.move(box.x + 300, box.y + 250); await page.mouse.down(); const t = Date.now(); let n = 0; for (; Date.now() - t < 4000; n++) await page.mouse.move(box.x + 300 + 100 * Math.sin(n / 8), box.y + 250); await page.mouse.up(); };
  const rate = async () => { const count = page.evaluate(() => new Promise<number>((done) => { let n = 0; const t0 = performance.now(), tick = (t: number) => { n++; if (t - t0 < 3000) requestAnimationFrame(tick); else done(Math.round(n / 3)); }; requestAnimationFrame(tick); })); await swing(); return count; };
  const before = await rate(); await expect(bench(page)).toHaveAttribute("data-plain", "true"); console.log("software drawing, pictures a second:", before, "then", await rate()); await shot(page, "3d-plain"); await browser.close();
});
