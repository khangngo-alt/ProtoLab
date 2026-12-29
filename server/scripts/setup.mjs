// Creates server/.env with a random signing secret the first time the project runs.
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";

const file = new URL("../.env", import.meta.url);
if (!existsSync(file)) {
  writeFileSync(file, `DATABASE_URL="file:./prisma/protolab.db"\nJWT_SECRET="${randomBytes(48).toString("base64url")}"\nPORT=8787\n`, { mode: 0o600 });
  console.log("Created server/.env");
}
