import { CreateCheckpointSchema, CreateProjectSchema, CredentialsSchema, LabIdSchema, LabProgressSchema, MAX_CHECKPOINTS, UpdateProjectSchema, boardOf, type Checkpoint, type LabProgress, type Project, type ProjectDoc, type ProjectSummary } from "@protolab/shared";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { Db } from "./db";

const COOKIE = "protolab_session";
const WEEK_S = 7 * 24 * 3600;

class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: object = {}) { super(message); }
}
const isUniqueClash = (e: unknown) => (e as { code?: string })?.code === "P2002";

export interface AppOptions { db: Db; jwtSecret: string; authLimit?: number; hashRounds?: number; secureCookies?: boolean }

export function createApp({ db, jwtSecret, authLimit = 20, hashRounds = 12, secureCookies = false }: AppOptions) {
  // Compared against when the email is unknown, so both failures take the same time.
  const DUMMY_HASH = bcrypt.hashSync("no such account", hashRounds);
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());

  const cookie = { httpOnly: true, sameSite: "lax", secure: secureCookies, path: "/" } as const;
  const signIn = (res: Response, user: { id: string; email: string }) => {
    res.cookie(COOKIE, jwt.sign({ sub: user.id }, jwtSecret, { algorithm: "HS256", expiresIn: WEEK_S }), { ...cookie, maxAge: WEEK_S * 1000 });
    return { user: { id: user.id, email: user.email } };
  };
  const sessionUser = async (req: Request) => {
    try {
      const { sub } = jwt.verify(req.cookies[COOKIE] ?? "", jwtSecret, { algorithms: ["HS256"] });
      return typeof sub === "string" ? await db.user.findUnique({ where: { id: sub }, select: { id: true, email: true } }) : null;
    } catch (e) {
      if (e instanceof jwt.JsonWebTokenError) return null;
      throw e;
    }
  };

  const auth = express.Router();
  const slowDown = rateLimit({
    windowMs: 15 * 60_000, limit: authLimit, standardHeaders: true, legacyHeaders: false,
    message: { error: "Too many attempts. Wait 15 minutes and try again." },
  });
  auth.post("/register", slowDown, async (req, res) => {
    const { email, password } = CredentialsSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(password, hashRounds);
    try {
      res.status(201).json(signIn(res, await db.user.create({ data: { email, passwordHash } })));
    } catch (e) {
      if (isUniqueClash(e)) throw new HttpError(409, "That email already has an account. Log in instead.");
      throw e;
    }
  });
  auth.post("/login", slowDown, async (req, res) => {
    const parsed = CredentialsSchema.safeParse(req.body);
    const user = parsed.success ? await db.user.findUnique({ where: { email: parsed.data.email } }) : null;
    const ok = await bcrypt.compare(parsed.data?.password ?? "", user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, "That email and password don't match an account.");
    res.json(signIn(res, user));
  });
  auth.post("/logout", (_req, res) => { res.clearCookie(COOKIE, cookie).status(204).end(); });
  auth.get("/me", async (req, res) => { res.json({ user: await sessionUser(req) }); });
  app.use("/api/auth", auth);

  const signedIn = async (req: Request, res: Response, next: NextFunction) => {
    const user = await sessionUser(req);
    if (!user) throw new HttpError(401, "Log in to continue.");
    res.locals.userId = user.id;
    next();
  };
  const projects = express.Router();
  projects.use(signedIn);
  type Row = { id: string; name: string; board: string | null; revision: number; updatedAt: Date; doc: string };
  const summary = (p: Row): ProjectSummary => {
    const { parts, wires } = JSON.parse(p.doc) as ProjectDoc;
    return { id: p.id, name: p.name, board: p.board, revision: p.revision, updatedAt: p.updatedAt.toISOString(), preview: { parts, wires } };
  };
  const full = (p: Row): Project => ({ ...summary(p), doc: JSON.parse(p.doc) as ProjectDoc });
  const mine = async (req: Request<{ id: string }>, res: Response) => {
    const p = await db.project.findFirst({ where: { id: req.params.id, userId: res.locals.userId } });
    if (!p) throw new HttpError(404, "That project doesn't exist.");
    return p;
  };

  projects.get("/", async (_req, res) => {
    const rows = await db.project.findMany({ where: { userId: res.locals.userId }, orderBy: { updatedAt: "desc" } });
    res.json(rows.map(summary));
  });
  projects.post("/", async (req, res) => {
    const { name, doc } = CreateProjectSchema.parse(req.body);
    res.status(201).json(full(await db.project.create({ data: { userId: res.locals.userId, name, board: boardOf(doc), doc: JSON.stringify(doc) } })));
  });
  projects.get("/:id", async (req, res) => { res.json(full(await mine(req, res))); });
  projects.put("/:id", async (req, res) => {
    const { revision, name, doc } = UpdateProjectSchema.parse(req.body);
    // The revision is part of the WHERE clause, so two tabs saving at once can't both win.
    const { count } = await db.project.updateMany({
      where: { id: req.params.id, userId: res.locals.userId, revision },
      data: { revision: { increment: 1 }, ...(name !== undefined && { name }), ...(doc && { doc: JSON.stringify(doc), board: boardOf(doc) }) },
    });
    const now = await mine(req, res);
    if (!count) throw new HttpError(409, "This project was changed in another tab.", { revision: now.revision });
    res.json(summary(now));
  });
  projects.delete("/:id", async (req, res) => {
    await mine(req, res);
    await db.project.delete({ where: { id: req.params.id } });
    res.status(204).end();
  });

  const checkpoint = (c: { id: string; name: string; createdAt: Date }): Checkpoint => ({ id: c.id, name: c.name, createdAt: c.createdAt.toISOString() });
  projects.get("/:id/checkpoints", async (req, res) => {
    const { id } = await mine(req, res);
    res.json((await db.snapshot.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, omit: { doc: true } })).map(checkpoint));
  });
  projects.post("/:id/checkpoints", async (req, res) => {
    const { id } = await mine(req, res);
    const { name, doc } = CreateCheckpointSchema.parse(req.body);
    if ((await db.snapshot.count({ where: { projectId: id } })) >= MAX_CHECKPOINTS) throw new HttpError(400, `A project can have ${MAX_CHECKPOINTS} checkpoints. Delete one to save another.`);
    res.status(201).json(checkpoint(await db.snapshot.create({ data: { projectId: id, name, doc: JSON.stringify(doc) } })));
  });
  const saved = async (req: Request<{ id: string; checkpointId: string }>, res: Response) => {
    const { id } = await mine(req, res);
    const c = await db.snapshot.findFirst({ where: { id: req.params.checkpointId, projectId: id } });
    if (!c) throw new HttpError(404, "That checkpoint doesn't exist.");
    return c;
  };
  projects.get("/:id/checkpoints/:checkpointId", async (req, res) => { res.json(JSON.parse((await saved(req, res)).doc)); });
  projects.delete("/:id/checkpoints/:checkpointId", async (req, res) => {
    await db.snapshot.delete({ where: { id: (await saved(req, res)).id } });
    res.status(204).end();
  });
  app.use("/api/projects", projects);

  const labs = express.Router();
  labs.use(signedIn);
  labs.get("/", async (_req, res) => {
    const rows = await db.labProgress.findMany({ where: { userId: res.locals.userId } });
    res.json(Object.fromEntries(rows.map((r) => [r.labId, JSON.parse(r.steps) as LabProgress])));
  });
  labs.put("/:lab", async (req, res) => {
    const labId = LabIdSchema.parse(req.params.lab), progress = LabProgressSchema.parse(req.body), key = { userId: res.locals.userId as string, labId };
    // Doing a lab again doesn't undo having finished it.
    await db.$transaction(async (tx) => {
      const was = await tx.labProgress.findUnique({ where: { userId_labId: key } });
      const steps = JSON.stringify({ ...progress, finished: progress.finished || (!!was && (JSON.parse(was.steps) as LabProgress).finished) });
      await tx.labProgress.upsert({ where: { userId_labId: key }, create: { ...key, steps }, update: { steps } });
    });
    res.status(204).end();
  });
  app.use("/api/labs", labs);

  app.use("/api", () => { throw new HttpError(404, "Not found"); });
  app.use((e: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (e instanceof HttpError) { res.status(e.status).json({ error: e.message, ...e.extra }); return; }
    if (e instanceof z.ZodError) { res.status(400).json({ error: e.issues[0]?.message ?? "Invalid request" }); return; }
    const status = (e as { status?: number }).status;
    if (status && status >= 400 && status < 500) { res.status(status).json({ error: status === 413 ? "This project is too large to save." : "Invalid request" }); return; }
    console.error(e);
    res.status(500).json({ error: "Something went wrong on the server." });
  });
  return app;
}
