import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { makeShape } from "../src/bench3d/shapes/kinds";
import { TEMPLATES } from "../src/lib/templates";
import { ApiStore } from "../src/storage/api";
import { GuestStore } from "../src/storage/guest";
import { packAll, restore } from "../src/storage/move";
import { SupabaseStore } from "../src/storage/supabase";
import { ConflictError, type ProjectStore } from "../src/storage/types";
import { blinkDoc } from "./fixtures";
import { standin } from "./supabase/standin";

/** The three places projects can live have to behave the same, so the same tests run on each. */
const memory = (): Storage => { const m = new Map<string, string>(); return { get length() { return m.size; }, clear: () => m.clear(), getItem: (k) => m.get(k) ?? null, key: (i) => [...m.keys()][i] ?? null, removeItem: (k) => void m.delete(k), setItem: (k, v) => void m.set(k, v) }; };
const makers: Record<string, () => Promise<ProjectStore>> = { guest: async () => new GuestStore(memory()) };
const ends: (() => unknown)[] = [], real = globalThis.fetch;
let cloud: Awaited<ReturnType<typeof standin>>, at = "", signedOut = 0;
const online = async (email = `${randomUUID()}@example.com`) => { const s = await cloud.session(email); return new SupabaseStore(createClient(at, "sb_publishable_test", { accessToken: async () => s.access_token }), () => { signedOut++; }); };
beforeAll(async () => {
  cloud = await standin(); at = `http://127.0.0.1:${await cloud.listen(0)}`; ends.push(() => cloud.server.close()); makers.supabase = () => online();
  const dir = mkdtempSync(join(tmpdir(), "protolab-stores-")), url = `file:${join(dir, "t.db")}`, server = new URL("../../server/", import.meta.url).pathname; execFileSync("npx", ["prisma", "migrate", "deploy"], { cwd: server, env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  // Named indirectly, so the server isn't type-checked with this app's settings.
  const load = (f: string) => import(/* @vite-ignore */ `${server}src/${f}.ts`), db = (await load("db")).openDb(url), app = (await load("app")).createApp({ db, jwtSecret: "x".repeat(40), authLimit: 1000, hashRounds: 4 }), listening: Server = await new Promise((ok) => { const s: Server = app.listen(0, "127.0.0.1", () => ok(s)); });
  ends.push(async () => { listening.close(); await db.$disconnect(); rmSync(dir, { recursive: true }); });
  const local = `http://127.0.0.1:${(listening.address() as { port: number }).port}`; let cookie = "";
  vi.stubGlobal("fetch", (u: string | URL | Request, o: RequestInit = {}) => (typeof u === "string" && u.startsWith("/") ? real(local + u, { ...o, headers: { ...o.headers as Record<string, string>, cookie } }) : real(u, o)));
  makers.server = async () => { const r = await real(`${local}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `${randomUUID()}@example.com`, password: "correct horse" }) }); cookie = r.headers.get("set-cookie")!.split(";")[0]; return new ApiStore(); };
}, 60_000);
afterAll(async () => { vi.unstubAllGlobals(); for (const e of ends) await e(); });

describe.each(["guest", "server", "supabase"])("projects kept by: %s", (kind) => {
  const open = () => makers[kind]();
  test("a project reads back exactly, and saving bumps its revision", async () => {
    const s = await open(), p = await s.create("Blink", blinkDoc()); expect(p).toMatchObject({ name: "Blink", board: "arduino-uno", revision: 0, doc: blinkDoc(), preview: { parts: blinkDoc().parts, wires: blinkDoc().wires } });
    const u = await s.update(p.id, { revision: 0, name: "B2", doc: blinkDoc(1000) }); expect(u).toMatchObject({ id: p.id, name: "B2", revision: 1 }); expect(u).not.toHaveProperty("doc");
    const g = await s.get(p.id); expect(g).toMatchObject({ name: "B2", doc: blinkDoc(1000), revision: 1 }); expect(Date.parse(g.updatedAt)).toBeGreaterThan(Date.now() - 60_000); expect(g.updatedAt).toMatch(/Z$/);
    const [only] = await s.list(); expect(only).toEqual(u); await s.remove(p.id); expect(await s.list()).toEqual([]); await expect(s.get(p.id)).rejects.toThrow();
  });
  test("shapes and imported models are kept exactly", async () => {
    const model = { ...makeShape("plate", 1.5, -2), kind: "model" as const, mesh: { points: "AAAA", faces: "AAAA" }, holdAt: 2 }, doc = { ...blinkDoc(), shapes: [makeShape("box", 10, 20), makeShape("arm", 0, 0), model] }, s = await open(), p = await s.create("Case", doc);
    expect((await s.get(p.id)).doc).toEqual(doc); await s.update(p.id, { revision: 0, doc: { ...doc, shapes: [] } }); expect((await s.get(p.id)).doc.shapes).toEqual([]); await s.remove(p.id);
  });
  test("a save from a tab that is behind is refused, with the newer revision", async () => {
    const s = await open(), p = await s.create("P", blinkDoc()); await s.update(p.id, { revision: 0, name: "A" });
    const e = await s.update(p.id, { revision: 0, name: "B" }).catch((x: unknown) => x); expect(e).toBeInstanceOf(ConflictError); expect((e as ConflictError).revision).toBe(1); expect((await s.get(p.id)).name).toBe("A");
    await s.remove(p.id); const gone = await s.update(p.id, { revision: 1, name: "C" }).catch((x: unknown) => x); expect(gone).toBeInstanceOf(Error); expect(gone).not.toBeInstanceOf(ConflictError);
  });
  test("the last one changed is on top", async () => { const s = await open(), a = await s.create("A", blinkDoc()); await new Promise((r) => setTimeout(r, 5)); await s.create("B", blinkDoc()); expect((await s.list()).map((x) => x.name)).toEqual(["B", "A"]); await new Promise((r) => setTimeout(r, 5)); await s.update(a.id, { revision: 0, name: "A2" }); expect((await s.list()).map((x) => x.name)).toEqual(["A2", "B"]); });
  test("checkpoints: newest first, exact, 20 at most, gone with the project", async () => {
    const s = await open(), p = await s.create("P", blinkDoc()), c = await s.addCheckpoint(p.id, "0", blinkDoc(77)); for (let i = 1; i < 20; i++) { await new Promise((r) => setTimeout(r, 2)); await s.addCheckpoint(p.id, `${i}`, blinkDoc()); }
    const all = await s.listCheckpoints(p.id); expect(all.map((x) => x.name)).toEqual(Array.from({ length: 20 }, (_, i) => `${19 - i}`)); expect(all.at(-1)).toEqual(c); expect(await s.getCheckpoint(p.id, c.id)).toEqual(blinkDoc(77)); await expect(s.addCheckpoint(p.id, "more", blinkDoc())).rejects.toThrow("A project can have 20 checkpoints. Delete one to save another.");
    await s.removeCheckpoint(p.id, c.id); expect(await s.listCheckpoints(p.id)).toHaveLength(19); await expect(s.getCheckpoint(p.id, c.id)).rejects.toThrow("That checkpoint doesn't exist."); await s.remove(p.id); await expect(s.getCheckpoint(p.id, all[0].id)).rejects.toThrow();
  });
  test("lab progress is kept by lab, and finished stays finished", async () => {
    const s = await open(), at = (done: number, finished = false) => ({ project: "p", done, total: 6, finished }); expect(await s.labs()).toEqual({}); await s.saveLab("light", at(2)); await s.saveLab("light", at(6, true)); await s.saveLab("light", at(1)); await s.saveLab("blink", at(3)); expect(await s.labs()).toEqual({ light: at(1, true), blink: at(3) });
  });
  test("every template survives a move here", async () => {
    const from = new GuestStore(memory()), s = await open(); for (const t of TEMPLATES) await from.create(t.name, t.doc()); await restore(s, await packAll(from));
    const by = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name), plain = async (x: ProjectStore) => (await packAll(x)).projects.map(({ name, doc }) => ({ name, doc })).sort(by); expect(await plain(s)).toEqual(await plain(from));
  });
});

describe("only online", () => {
  test("two people share nothing, even with the project's id", async () => { const a = await online(), b = await online(), p = await a.create("Private", blinkDoc()); expect(await b.list()).toEqual([]); await expect(b.get(p.id)).rejects.toThrow("isn't in your account"); await expect(b.update(p.id, { revision: 0, name: "x" })).rejects.toThrow("isn't in your account"); await b.remove(p.id); expect((await a.get(p.id)).name).toBe("Private"); });
  test("an ended sign-in and a missing connection each say so plainly", async () => {
    const email = `${randomUUID()}@example.com`, s = await online(email), before = signedOut; await s.list(); await real(`${at}/test/end?email=${email}`); await expect(s.list()).rejects.toThrow(/signed out/); expect(signedOut).toBe(before + 1);
    const lost = new SupabaseStore(createClient("http://127.0.0.1:9", "k", { accessToken: async () => "x" })); await expect(lost.create("x", blinkDoc())).rejects.toThrow(/Can't reach your account/);
  }, 30_000);
  test("an id from somewhere else isn't found", async () => { const s = await online(); await expect(s.get("not-an-id")).rejects.toThrow("isn't in your account"); });
});
