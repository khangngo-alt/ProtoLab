import { PGlite } from "@electric-sql/pglite";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

/**
 * Stands in for a Supabase project in tests. The database is real Postgres running the real migration, so its rules are the ones that ship.
 * Around it is just enough of Supabase's web address for the requests this site makes, and a page in place of Google's.
 */
const SQL = new URL("../../../supabase/migrations/", import.meta.url);
/** What a new Supabase project already has. Older ones also let everyone use new tables, so the migration has to take that back. */
const BEFORE = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
  create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`;
export type Who = { role: "anon" } | { role: "authenticated"; sub: string };

export async function database() {
  const db = new PGlite();
  await db.exec(BEFORE);
  for (const f of readdirSync(SQL).sort()) await db.exec(readFileSync(new URL(f, SQL), "utf8"));
  return {
    db,
    person: async (email = `${randomUUID()}@example.com`) => (await db.query<{ id: string }>("insert into auth.users (email) values ($1) on conflict (email) do update set email = excluded.email returning id", [email])).rows[0].id,
    /** Runs one statement as a visitor or a signed-in person, the way Supabase does. */
    as: <T = Record<string, unknown>>(who: Who, sql: string, args: unknown[] = []) => db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(who)]);
      await tx.exec(`set local role ${who.role}`);
      return (await tx.query<T>(sql, args)).rows;
    }),
  };
}

const q = (name: string) => { if (!/^[a-z_]+$/.test(name)) throw new Error(`Unexpected name: ${name}`); return `"${name}"`; };
/** `a,b:c->d` as SQL. */
const picks = (select: string | null) => (select ?? "*") === "*" ? "*" : select!.split(",").map((s) => { const [, as, col, key] = /^(?:([a-z_]+):)?([a-z_]+)(?:->([a-z_]+))?$/.exec(s)!; return `${q(col)}${key ? ` -> '${key}'` : ""} as ${q(as ?? col)}`; }).join(", ");
const body = async (r: IncomingMessage) => { let s = ""; for await (const c of r) s += c; return s; };
const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString("base64url");

export async function standin() {
  const { db, person, as } = await database();
  const codes = new Map<string, { email: string; challenge: string }>(), renew = new Map<string, string>(), out = new Set<string>();
  const session = async (email: string) => {
    const id = await person(email), now = Math.floor(Date.now() / 1000), refresh = randomUUID(); renew.set(refresh, email);
    const user = { id, email, aud: "authenticated", role: "authenticated", app_metadata: { provider: "google" }, user_metadata: {}, created_at: new Date().toISOString() };
    return { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: id, email, role: "authenticated", iat: now, exp: now + 3600 })}.${b64("sig")}`, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: refresh, user };
  };
  const who = (r: IncomingMessage): Who | null => {
    const token = r.headers.authorization?.split(" ")[1] ?? "";
    if (token.split(".").length !== 3) return { role: "anon" };
    const c = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) as { sub: string; email: string; exp: number };
    return out.has(c.email) || c.exp < Date.now() / 1000 ? null : { role: "authenticated", sub: c.sub };
  };
  const rest = async (r: IncomingMessage, url: URL): Promise<[number, unknown]> => {
    const me = who(r); if (!me) return [401, { code: "PGRST303", message: "JWT expired" }];
    const path = url.pathname.replace("/rest/v1/", ""), p = url.searchParams, args: unknown[] = [], arg = (v: unknown) => `$${args.push(v)}`;
    const where = [...p].filter(([k]) => !["select", "order", "on_conflict", "columns", "limit"].includes(k)).map(([k, v]) => { if (!v.startsWith("eq.")) throw new Error(`Unexpected filter: ${v}`); return `${q(k)} = ${arg(v.slice(3))}`; });
    const cond = () => (where.length ? ` where ${where.join(" and ")}` : ""), back = String(r.headers.prefer).includes("return=representation"), one = String(r.headers.accept).includes("vnd.pgrst.object");
    try {
      let sql: string;
      if (path.startsWith("rpc/")) { await as(me, `select public.${q(path.slice(4))}()`); return [204, null]; }
      const table = `public.${q(path)}`, sent = ["POST", "PATCH"].includes(r.method!) ? JSON.parse(await body(r)) as Record<string, unknown> : {}, keys = Object.keys(sent);
      if (r.method !== "GET" && r.method !== "POST" && !where.length) throw new Error("Refusing to change every row");
      const value = (k: string) => (typeof sent[k] === "object" && sent[k] !== null ? `${arg(JSON.stringify(sent[k]))}::jsonb` : arg(sent[k]));
      if (r.method === "GET") { const o = p.get("order")?.split("."); sql = `select ${picks(p.get("select"))} from ${table}${cond()}${o ? ` order by ${q(o[0])} ${o[1] === "desc" ? "desc" : "asc"}` : ""}`; }
      else if (r.method === "POST") { const c = p.get("on_conflict"); sql = `insert into ${table} (${keys.map(q).join(", ")}) values (${keys.map(value).join(", ")})${c ? ` on conflict (${c.split(",").map(q).join(", ")}) do update set ${keys.map((k) => `${q(k)} = excluded.${q(k)}`).join(", ")}` : ""}`; }
      else if (r.method === "PATCH") sql = `update ${table} set ${keys.map((k) => `${q(k)} = ${value(k)}`).join(", ")}${cond()}`;
      else sql = `delete from ${table}${cond()}`;
      if (r.method !== "GET" && back) sql += ` returning ${picks(p.get("select"))}`;
      const rows = await as(me, sql, args);
      if (r.method !== "GET" && !back) return [r.method === "POST" ? 201 : 204, null];
      return one ? (rows.length === 1 ? [200, rows[0]] : [406, { code: "PGRST116", message: "Not one row", details: `The result contains ${rows.length} rows` }]) : [200, rows];
    } catch (e) { const { code, message } = e as { code?: string; message: string }; return [code === "42501" ? (me.role === "anon" ? 401 : 403) : 400, { code: code ?? "TEST", message }]; }
  };
  const auth = async (r: IncomingMessage, res: ServerResponse, url: URL): Promise<[number, unknown] | null> => {
    const path = url.pathname.replace("/auth/v1/", ""), p = url.searchParams;
    if (path === "authorize") {
      const to = p.get("redirect_to")!, email = p.get("email");
      if (!email && !p.has("no")) { const hidden = [...p].map(([k, v]) => `<input type="hidden" name="${k}" value="${v.replaceAll('"', "&quot;")}">`).join(""); res.writeHead(200, { "Content-Type": "text/html" }).end(`<title>Stand-in for Google</title><form>${hidden}<label>Email <input name="email"></label><button>Continue</button></form><form>${hidden}<input type="hidden" name="no" value="1"><button>Cancel</button></form>`); return null; }
      const next = new URL(to), code = randomUUID();
      if (email) { codes.set(code, { email, challenge: p.get("code_challenge")! }); out.delete(email); next.searchParams.set("code", code); } else { next.searchParams.set("error", "access_denied"); next.searchParams.set("error_description", "The user denied access"); }
      res.writeHead(302, { Location: next.href }).end(); return null;
    }
    if (path === "token") {
      const sent = JSON.parse(await body(r)) as Record<string, string>;
      if (p.get("grant_type") === "pkce") { const c = codes.get(sent.auth_code); codes.delete(sent.auth_code); return c && createHash("sha256").update(sent.code_verifier).digest("base64url") === c.challenge ? [200, await session(c.email)] : [400, { code: "bad_code_verifier", message: "code challenge does not match" }]; }
      const email = renew.get(sent.refresh_token); renew.delete(sent.refresh_token);
      return email && !out.has(email) ? [200, await session(email)] : [400, { code: "refresh_token_not_found", message: "Invalid Refresh Token" }];
    }
    return path === "logout" ? [204, null] : [404, { message: "Not in the stand-in" }];
  };
  const server = createServer((r, res) => void (async () => {
    const url = new URL(r.url!, "http://x");
    for (const [k, v] of [["Origin", "*"], ["Headers", String(r.headers["access-control-request-headers"] ?? "*")], ["Methods", "*, PATCH, DELETE"], ["Max-Age", "600"]]) res.setHeader(`Access-Control-Allow-${k}`.replace("Allow-Max", "Max"), v);
    if (r.method === "OPTIONS") { res.writeHead(204).end(); return; }
    // Ends someone's sign-in from the outside, as when they are removed or signed out everywhere.
    if (url.pathname === "/test/end") { out.add(url.searchParams.get("email")!); res.writeHead(204).end(); return; }
    const answer = url.pathname.startsWith("/rest/v1/") ? await rest(r, url) : url.pathname.startsWith("/auth/v1/") ? await auth(r, res, url) : [200, "ready"] as [number, unknown];
    if (answer) res.writeHead(answer[0], { "Content-Type": "application/json" }).end(answer[0] === 204 || answer[1] === null ? undefined : JSON.stringify(answer[1]));
  })().catch((e: unknown) => { console.error(e); res.writeHead(500).end(); }));
  return { server, db, session, listen: (port: number) => new Promise<number>((ok) => server.listen(port, "127.0.0.1", () => ok((server.address() as { port: number }).port))) };
}
