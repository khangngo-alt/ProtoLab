import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createApp } from "../src/app";
import { openDb, type Db } from "../src/db";

const dir = mkdtempSync(join(tmpdir(), "protolab-test-"));
const url = `file:${join(dir, "test.db")}`;
let db: Db;
let app: ReturnType<typeof createApp>;
beforeAll(() => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  db = openDb(url);
  app = createApp({ db, jwtSecret: "x".repeat(40), authLimit: 1000, hashRounds: 4 });
}, 30_000);
afterAll(async () => { await db.$disconnect(); rmSync(dir, { recursive: true }); });

const doc = { version: 1, parts: [{ id: "u", type: "arduino-uno", x: 0, y: 0, rotation: 0, props: {} }], wires: [], files: [{ name: "sketch.ino", language: "cpp", content: "" }] };
let count = 0;
async function signedIn() {
  const agent = request.agent(app);
  const email = `s${++count}@example.com`;
  await agent.post("/api/auth/register").send({ email, password: "correct horse" }).expect(201);
  return { agent, email };
}

describe("accounts", () => {
  test("register signs in with an httpOnly SameSite cookie and never returns the hash", async () => {
    const r = await request(app).post("/api/auth/register").send({ email: "New@Example.com", password: "correct horse" }).expect(201);
    expect(r.body).toEqual({ user: { id: expect.any(String), email: "new@example.com" } });
    expect(r.headers["set-cookie"][0]).toMatch(/HttpOnly.*SameSite=Lax/i);
    const row = await db.user.findUniqueOrThrow({ where: { email: "new@example.com" } });
    expect(row.passwordHash).toMatch(/^\$2/);
  });
  test("an email can only register once, whatever its case", async () => {
    const { email } = await signedIn();
    await request(app).post("/api/auth/register").send({ email: email.toUpperCase(), password: "correct horse" }).expect(409);
  });
  test("weak passwords and bad emails are explained", async () => {
    const r = await request(app).post("/api/auth/register").send({ email: "a@example.com", password: "short" }).expect(400);
    expect(r.body.error).toContain("8 characters");
    await request(app).post("/api/auth/register").send({ email: "nope", password: "correct horse" }).expect(400);
  });
  test("a wrong password and an unknown email look the same", async () => {
    const { email } = await signedIn();
    const a = await request(app).post("/api/auth/login").send({ email, password: "wrong password" }).expect(401);
    const b = await request(app).post("/api/auth/login").send({ email: "ghost@example.com", password: "wrong password" }).expect(401);
    expect(a.body).toEqual(b.body);
  });
  test("login, me, logout", async () => {
    const { email } = await signedIn();
    const agent = request.agent(app);
    await agent.get("/api/auth/me").expect(200, { user: null });
    await agent.post("/api/auth/login").send({ email, password: "correct horse" }).expect(200);
    expect((await agent.get("/api/auth/me")).body.user.email).toBe(email);
    await agent.post("/api/auth/logout").expect(204);
    await agent.get("/api/auth/me").expect(200, { user: null });
  });
  test("a forged token is rejected", async () => {
    await request(app).get("/api/projects").set("Cookie", "protolab_session=abc.def.ghi").expect(401);
  });
  test("repeated login attempts are slowed down", async () => {
    const strict = createApp({ db, jwtSecret: "x".repeat(40), authLimit: 2, hashRounds: 4 });
    const go = () => request(strict).post("/api/auth/login").send({ email: "a@example.com", password: "wrong password" });
    await go(); await go();
    expect((await go()).status).toBe(429);
  });
});

describe("projects", () => {
  test("need a login", async () => { await request(app).get("/api/projects").expect(401); });
  test("save and load a project", async () => {
    const { agent } = await signedIn();
    const made = (await agent.post("/api/projects").send({ name: "Blink", doc }).expect(201)).body;
    expect(made).toMatchObject({ name: "Blink", board: "arduino-uno", revision: 0 });
    const saved = (await agent.put(`/api/projects/${made.id}`).send({ revision: 0, name: "Blink 2", doc: { ...doc, parts: [] } }).expect(200)).body;
    expect(saved).toMatchObject({ revision: 1, name: "Blink 2", board: null });
    expect((await agent.get(`/api/projects/${made.id}`)).body.doc.parts).toEqual([]);
    const list = (await agent.get("/api/projects")).body;
    expect(list).toHaveLength(1);
    expect(list[0].doc).toBeUndefined();
    expect(list[0].preview).toEqual({ parts: [], wires: [] });
  });
  test("a stale save is refused and changes nothing", async () => {
    const { agent } = await signedIn();
    const { id } = (await agent.post("/api/projects").send({ name: "P", doc })).body;
    await agent.put(`/api/projects/${id}`).send({ revision: 0, name: "Tab A" }).expect(200);
    const r = await agent.put(`/api/projects/${id}`).send({ revision: 0, name: "Tab B" }).expect(409);
    expect(r.body.revision).toBe(1);
    expect((await agent.get(`/api/projects/${id}`)).body.name).toBe("Tab A");
  });
  test("other students' projects are invisible and untouchable", async () => {
    const a = await signedIn(), b = await signedIn();
    const { id } = (await a.agent.post("/api/projects").send({ name: "Private", doc })).body;
    await b.agent.get(`/api/projects/${id}`).expect(404);
    await b.agent.put(`/api/projects/${id}`).send({ revision: 0, name: "Mine" }).expect(404);
    await b.agent.delete(`/api/projects/${id}`).expect(404);
    expect((await b.agent.get("/api/projects")).body).toEqual([]);
    expect((await a.agent.get(`/api/projects/${id}`)).body.name).toBe("Private");
  });
  test("delete", async () => {
    const { agent } = await signedIn();
    const { id } = (await agent.post("/api/projects").send({ name: "P", doc })).body;
    await agent.delete(`/api/projects/${id}`).expect(204);
    await agent.get(`/api/projects/${id}`).expect(404);
  });
  test("malformed circuits are rejected", async () => {
    const { agent } = await signedIn();
    await agent.post("/api/projects").send({ name: "P", doc: { ...doc, parts: [{ id: 1 }] } }).expect(400);
    await agent.post("/api/projects").set("Content-Type", "application/json").send("{oops").expect(400);
  });
});

describe("checkpoints", () => {
  test("save, list, read back exactly, delete", async () => {
    const { agent } = await signedIn();
    const { id } = (await agent.post("/api/projects").send({ name: "P", doc })).body;
    const c = (await agent.post(`/api/projects/${id}/checkpoints`).send({ name: "Works", doc }).expect(201)).body;
    await agent.put(`/api/projects/${id}`).send({ revision: 0, doc: { ...doc, parts: [] } }).expect(200);
    expect((await agent.get(`/api/projects/${id}/checkpoints`)).body).toEqual([c]);
    expect((await agent.get(`/api/projects/${id}/checkpoints/${c.id}`)).body).toEqual(doc);
    await agent.delete(`/api/projects/${id}/checkpoints/${c.id}`).expect(204);
    expect((await agent.get(`/api/projects/${id}/checkpoints`)).body).toEqual([]);
  });
  test("are private, even through a project the other student does own", async () => {
    const a = await signedIn(), b = await signedIn();
    const pa = (await a.agent.post("/api/projects").send({ name: "A", doc })).body.id, pb = (await b.agent.post("/api/projects").send({ name: "B", doc })).body.id;
    const c = (await a.agent.post(`/api/projects/${pa}/checkpoints`).send({ name: "Mine", doc })).body.id;
    await b.agent.get(`/api/projects/${pa}/checkpoints`).expect(404);
    await b.agent.get(`/api/projects/${pa}/checkpoints/${c}`).expect(404);
    await b.agent.get(`/api/projects/${pb}/checkpoints/${c}`).expect(404);
    await b.agent.delete(`/api/projects/${pb}/checkpoints/${c}`).expect(404);
    await b.agent.post(`/api/projects/${pa}/checkpoints`).send({ name: "X", doc }).expect(404);
  });
  test("stop at 20", async () => {
    const { agent } = await signedIn();
    const { id } = (await agent.post("/api/projects").send({ name: "P", doc })).body;
    for (let i = 0; i < 20; i++) await agent.post(`/api/projects/${id}/checkpoints`).send({ name: `${i}`, doc }).expect(201);
    expect((await agent.post(`/api/projects/${id}/checkpoints`).send({ name: "one more", doc }).expect(400)).body.error).toMatch(/20/);
  });
});

describe("lab progress", () => {
  const p = { project: "p1", done: 2, total: 6, finished: false };
  test("is kept per person, and nobody sees or changes another's", async () => {
    const a = await signedIn(), b = await signedIn();
    await a.agent.put("/api/labs/light").send(p).expect(204); expect((await a.agent.get("/api/labs").expect(200)).body).toEqual({ light: p }); expect((await b.agent.get("/api/labs")).body).toEqual({});
    await b.agent.put("/api/labs/light").send({ ...p, done: 5 }).expect(204); expect((await a.agent.get("/api/labs")).body.light.done).toBe(2);
    await request(app).get("/api/labs").expect(401); await request(app).put("/api/labs/light").send(p).expect(401);
  });
  test("a finished lab stays finished when it is started again", async () => {
    const { agent } = await signedIn(); await agent.put("/api/labs/blink").send({ ...p, done: 6, finished: true }).expect(204); await agent.put("/api/labs/blink").send({ ...p, project: "p2", done: 0 }).expect(204);
    expect((await agent.get("/api/labs")).body.blink).toEqual({ ...p, project: "p2", done: 0, finished: true });
  });
  test("nonsense is turned away", async () => {
    const { agent } = await signedIn(); await agent.put("/api/labs/light").send({ ...p, done: -1 }).expect(400); await agent.put("/api/labs/light").send({}).expect(400); await agent.put("/api/labs/No%20Such").send(p).expect(400);
  });
  test("a project remembers its lab", async () => {
    const { agent } = await signedIn(), lab = { id: "light", done: ["led"] }, made = await agent.post("/api/projects").send({ name: "Lab 1", doc: { ...doc, lab } }).expect(201);
    expect((await agent.get(`/api/projects/${made.body.id}`)).body.doc.lab).toEqual(lab);
  });
});
