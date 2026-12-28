import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client";

export const openDb = (url: string) => new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });
export type Db = ReturnType<typeof openDb>;
