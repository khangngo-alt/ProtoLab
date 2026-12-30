import { beforeAll, describe, expect, test } from "vitest";
import { blinkDoc } from "../fixtures";
import { database } from "./standin";

let d: Awaited<ReturnType<typeof database>>, amy: string, ben: string;
beforeAll(async () => { d = await database(); amy = await d.person(); ben = await d.person(); }, 60_000);
const me = (sub: string) => ({ role: "authenticated", sub }) as const, anon = { role: "anon" } as const, doc = JSON.stringify(blinkDoc());
const make = async (who: string, name = "Lamp") => (await d.as<{ id: string }>(me(who), "insert into projects (name, doc) values ($1, $2) returning id", [name, doc]))[0].id;
const keep = async (who: string, project: string) => (await d.as<{ id: string }>(me(who), "insert into checkpoints (project_id, name, doc) values ($1, 'c', $2) returning id", [project, doc]))[0].id;
const lab = (who: string, done: number, finished: boolean) => d.as(me(who), "insert into lab_progress (lab, project, done, total, finished) values ('light', 'p', $1, 6, $2) on conflict (user_id, lab) do update set done = excluded.done, finished = excluded.finished", [done, finished]);
const TABLES = ["projects", "checkpoints", "lab_progress"];

describe("who can reach what", () => {
  test("one person never sees, changes or deletes another's rows", async () => {
    const p = await make(amy), c = await keep(amy, p); await lab(amy, 2, false);
    for (const t of TABLES) { expect(await d.as(me(ben), `select * from ${t}`)).toEqual([]); expect(await d.as(me(ben), `delete from ${t} returning user_id`)).toEqual([]); expect((await d.as(me(amy), `select * from ${t}`)).length).toBeGreaterThan(0); }
    expect(await d.as(me(ben), "update projects set name = 'Mine now' where id = $1 returning id", [p])).toEqual([]); expect(await d.as(me(ben), "update lab_progress set done = 0 returning lab")).toEqual([]);
    expect(await d.as(me(amy), "select p.name, c.id from projects p join checkpoints c on c.project_id = p.id where p.id = $1", [p])).toEqual([{ name: "Lamp", id: c }]);
  });
  test("nor puts anything in another's account", async () => {
    const p = await make(amy);
    await expect(keep(ben, p)).rejects.toThrow(/foreign key/);
    await expect(d.as(me(ben), "insert into projects (user_id, name, doc) values ($1, 'x', $2)", [amy, doc])).rejects.toThrow(/permission denied/);
    await expect(d.as(me(ben), "insert into lab_progress (user_id, lab, project, done, total, finished) values ($1, 'light', 'p', 6, 6, true)", [amy])).rejects.toThrow(/permission denied/);
    const mine = await make(ben); for (const set of ["user_id = $1", "id = $1"]) await expect(d.as(me(ben), `update projects set ${set} where id = '${mine}'`, [amy])).rejects.toThrow(/permission denied/);
  });
  test("a visitor who isn't signed in reaches nothing", async () => {
    for (const t of TABLES) for (const sql of [`select * from ${t}`, `delete from ${t}`, `insert into ${t} default values`, `truncate ${t}`]) await expect(d.as(anon, sql), sql).rejects.toThrow(/permission denied/);
    await expect(d.as(anon, "update projects set name = 'x'")).rejects.toThrow(/permission denied/); await expect(d.as(anon, "select delete_my_account()")).rejects.toThrow(/permission denied/);
    for (const role of [anon, me(amy)]) await expect(d.as(role, "select * from auth.users")).rejects.toThrow(/permission denied/);
    for (const t of TABLES) await expect(d.as(me(amy), `truncate ${t} cascade`)).rejects.toThrow(/permission denied/);
  });
  test("every table has its rules switched on", async () => expect((await d.db.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity")).rows).toEqual([]));
  test("deleting an account takes everything of that person and nothing else", async () => {
    const cat = await d.person(), p = await make(cat); await keep(cat, p); await lab(cat, 1, false); const other = await make(ben, "Stays");
    await d.as(me(cat), "select delete_my_account()");
    for (const t of TABLES) expect((await d.db.query(`select 1 from ${t} where user_id = $1`, [cat])).rows).toEqual([]);
    expect((await d.db.query("select 1 from auth.users where id = $1", [cat])).rows).toEqual([]); expect(await d.as(me(ben), "select name from projects where id = $1", [other])).toEqual([{ name: "Stays" }]);
    // The browser may still hold a pass for the account that is gone.
    await expect(make(cat)).rejects.toThrow(/foreign key/);
  });
});

describe("what the database itself keeps in order", () => {
  test("the revision goes up by one with each save and can't be set", async () => {
    const p = await make(amy); const save = (r: number) => d.as(me(amy), "update projects set name = 'v' where id = $1 and revision = $2 returning revision", [p, r]);
    expect(await save(0)).toEqual([{ revision: 1 }]); expect(await save(0)).toEqual([]); expect(await save(1)).toEqual([{ revision: 2 }]);
    await expect(d.as(me(amy), "update projects set revision = 9 where id = $1", [p])).rejects.toThrow(/permission denied/);
  });
  test("a finished lab stays finished", async () => { await lab(ben, 6, true); await lab(ben, 1, false); expect(await d.as(me(ben), "select done, finished from lab_progress")).toEqual([{ done: 1, finished: true }]); });
  test("20 checkpoints a project", async () => { const p = await make(amy); for (let i = 0; i < 20; i++) await keep(amy, p); await expect(keep(amy, p)).rejects.toThrow(/20 checkpoints/); await keep(amy, await make(amy)); });
  test("200 projects a person", async () => {
    const dan = await d.person(); await d.as(me(dan), "insert into projects (name, doc) select 'p' || n, $1::jsonb from generate_series(1, 199) n", [doc]); const last = await make(dan); await expect(make(dan)).rejects.toThrow(/200 projects/);
    await d.as(me(dan), "delete from projects where id = $1", [last]); await make(dan);
  });
  test("1 MB a project and 20 MB in all, and a full account can still shrink", async () => {
    const eve = await d.person(), big = (n: number) => JSON.stringify({ ...blinkDoc(), files: [{ name: "a.ino", language: "cpp", content: "x".repeat(n) }] });
    const put = (n: number) => d.as<{ id: string }>(me(eve), "insert into projects (name, doc) values ('b', $1) returning id", [big(n)]); await expect(put(1_000_001)).rejects.toThrow(/too large/);
    let id = ""; for (let i = 0; i < 20; i++) id = (await put(980_000))[0].id; await expect(put(900_000)).rejects.toThrow(/account is full/); await expect(d.as(me(eve), "insert into checkpoints (project_id, name, doc) values ($1, 'c', $2)", [id, big(900_000)])).rejects.toThrow(/account is full/);
    await d.as(me(eve), "update projects set doc = $1 where id = $2", [big(10), id]); await put(900_000);
  });
  test("only a project's shape is accepted", async () => { for (const bad of ["{}", "[]", "3", '{"parts":{},"wires":[],"files":[]}', "null"]) await expect(d.as(me(amy), "insert into projects (name, doc) values ('x', $1)", [bad]), bad).rejects.toThrow(/check constraint|not-null/); await expect(make(amy, "")).rejects.toThrow(/check/); });
});
