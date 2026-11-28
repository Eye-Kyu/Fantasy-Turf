/**
 * Runs `next dev` against the demo database built by `npm run demo:seed`, without
 * touching .env: it takes DATABASE_URL (loaded by --env-file) and swaps the database
 * name, or uses DEMO_DATABASE_URL if set. Environment variables beat .env in Next.js.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const DEMO_DB_NAME = "street_football_demo"; // keep in sync with scripts/seed-demo.ts

let url = process.env.DEMO_DATABASE_URL;
if (!url) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set (copy .env.example to .env)");
  const parsed = new URL(process.env.DATABASE_URL);
  parsed.pathname = `/${DEMO_DB_NAME}`;
  url = parsed.toString();
}

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
console.log(`Starting the app on the demo database "${new URL(url).pathname.slice(1)}"`);
const child = spawn(process.execPath, [next, "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: url },
});
child.on("exit", (code) => process.exit(code ?? 0));
