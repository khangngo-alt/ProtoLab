import type { ProjectDoc } from "@protolab/shared";
import { deflateSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import { linkFor, MAX_LINK, openLink } from "../src/lib/share";
import { TEMPLATES } from "../src/lib/templates";
import { blinkDoc } from "./fixtures";

const SITE = "https://lab.example";
const hash = (link: string | null) => new URL(link!).hash;
const packed = (x: unknown) => `#1.${deflateSync(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url")}`;

describe("share links", () => {
  test.each(TEMPLATES)("$name comes out the way it went in", async ({ name, doc }) => {
    const d = doc(), link = await linkFor(SITE, name, d);
    expect(link).toMatch(/^https:\/\/lab\.example\/share#1\.[\w-]+$/);
    expect(await openLink(hash(link))).toEqual({ name, doc: d });
  });
  test("other alphabets survive", async () => { const d: ProjectDoc = { ...blinkDoc(), files: [{ name: "a.ino", language: "cpp", content: "// Đèn 灯 💡\nvoid setup() {}\nvoid loop() {}" }] }; expect(await openLink(hash(await linkFor(SITE, "Đèn 💡", d)))).toEqual({ name: "Đèn 💡", doc: d }); });
  test("lab progress stays behind", async () => { expect((await openLink(hash(await linkFor(SITE, "Lab", { ...blinkDoc(), lab: { id: "blink", done: ["a"] } })))).doc).toEqual(blinkDoc()); });
  test("a project without a name gets one", async () => { expect((await openLink(hash(await linkFor(SITE, "  ", blinkDoc())))).name).toBe("Untitled project"); });
  test("what a chat app adds after a link does no harm", async () => { const h = hash(await linkFor(SITE, "x", blinkDoc())); for (const end of [".", ")", ">", "%20", "\"", "…"]) expect((await openLink(h + end)).doc).toEqual(blinkDoc()); });
  test("a link that was cut or changed is refused, never opened wrong", async () => {
    const h = hash(await linkFor(SITE, "x", blinkDoc()));
    for (const n of [4, 20, h.length >> 1, h.length - 5]) await expect(openLink(h.slice(0, n))).rejects.toThrow(/damaged or incomplete/);
    for (const i of [30, 100, 300]) await expect(openLink(h.slice(0, i) + (h[i] === "A" ? "B" : "A") + h.slice(i + 1))).rejects.toThrow(/damaged or incomplete/);
  });
  test("says what is wrong with the rest", async () => {
    await expect(openLink("")).rejects.toThrow(/no project in this link/);
    await expect(openLink("#hello")).rejects.toThrow(/damaged or incomplete/);
    await expect(openLink("#2.abc")).rejects.toThrow(/newer version/);
    await expect(openLink(packed("not json"))).rejects.toThrow(/damaged or incomplete/);
    const d = blinkDoc(); d.parts[1]!.type = "flux-capacitor"; await expect(openLink(packed({ name: "x", doc: d }))).rejects.toThrow(/flux-capacitor/);
  });
  test("a small link can't fill the memory", async () => { const h = packed(" ".repeat(3_000_000)); expect(h.length).toBeLessThan(5000); await expect(openLink(h)).rejects.toThrow(/damaged or incomplete/); });
  test("a project that is too big gets no link", async () => { let noise = "", n = 1; while (noise.length < 30_000) noise += (n = (n * 48271) % 2147483647).toString(36); expect(await linkFor(SITE, "x", { ...blinkDoc(), files: [{ name: "a.ino", language: "cpp", content: `// ${noise}` }] })).toBeNull(); expect(MAX_LINK).toBe(16_000); });
});
