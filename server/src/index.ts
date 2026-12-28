import "dotenv/config";
import { createApp } from "./app";
import { openDb } from "./db";

const { DATABASE_URL, JWT_SECRET, PORT = "8787", NODE_ENV } = process.env;
if (!DATABASE_URL || !JWT_SECRET || JWT_SECRET.length < 32) {
  console.error("server/.env is missing or incomplete. Run: npm run setup -w server");
  process.exit(1);
}
// Local only by default: nothing else on the network can reach it.
createApp({ db: openDb(DATABASE_URL), jwtSecret: JWT_SECRET, secureCookies: NODE_ENV === "production" })
  .listen(Number(PORT), "127.0.0.1", () => console.log(`API ready on http://localhost:${PORT}`));
