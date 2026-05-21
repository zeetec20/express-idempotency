import { existsSync, copyFileSync, readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import mysql from "mysql2/promise";

const ROOT = resolve(import.meta.dir, "..", "..");
const ENV_PATH = resolve(ROOT, ".env");
const ENV_EXAMPLE_PATH = resolve(ROOT, ".env.example");

function step(msg: string) {
  console.log(`\n→ ${msg}`);
}

function run(cmd: string, args: string[]) {
  const result = spawnSync(cmd, args, { stdio: "inherit", cwd: ROOT });
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} exited with ${result.status}`);
  }
}

async function ensureEnv() {
  if (existsSync(ENV_PATH)) {
    step(".env exists — keeping it");
    return;
  }
  step("creating .env from .env.example");
  copyFileSync(ENV_EXAMPLE_PATH, ENV_PATH);
}

async function startDocker() {
  step("starting docker compose (mysql + redis)");
  run("docker", ["compose", "up", "-d"]);
}

async function waitForMysql() {
  step("waiting for mysql to accept connections");
  // Re-read env in case bootstrap created it just now.
  const env = await loadEnvFile(ENV_PATH);
  const cfg = {
    host: env.DB_HOST ?? "127.0.0.1",
    port: Number(env.DB_PORT ?? 3306),
    user: env.DB_USER ?? "app",
    password: env.DB_PASSWORD ?? "app",
    database: env.DB_NAME ?? "idempotency_demo",
  };
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const conn = await mysql.createConnection(cfg);
      await conn.ping();
      await conn.end();
      console.log("  ✓ mysql ready");
      return;
    } catch {
      await sleep(1000);
    }
  }
  throw new Error("mysql did not become ready within 60s");
}

async function migrate() {
  step("running drizzle migrations");
  // Generate snapshot + SQL files (no-op if schema unchanged).
  run("bunx", ["drizzle-kit", "generate"]);
  // Apply SQL ourselves — drizzle-kit's migrate command is unreliable here
  // (silent failures on 0.31, double-apply on 0.28). The SQL is the truth;
  // we track applied files in __migrations.
  await applyMigrations();
}

async function applyMigrations() {
  const env = await loadEnvFile(ENV_PATH);
  const conn = await mysql.createConnection({
    host: env.DB_HOST ?? "127.0.0.1",
    port: Number(env.DB_PORT ?? 3306),
    user: env.DB_USER ?? "app",
    password: env.DB_PASSWORD ?? "app",
    database: env.DB_NAME ?? "idempotency_demo",
    multipleStatements: false,
  });
  try {
    await conn.query(
      "CREATE TABLE IF NOT EXISTS __migrations (name VARCHAR(255) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    );
    const [appliedRows] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT name FROM __migrations",
    );
    const applied = new Set(appliedRows.map((r) => r.name as string));

    const dir = resolve(ROOT, "drizzle");
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`  · ${file} — already applied`);
        continue;
      }
      const sql = readFileSync(resolve(dir, file), "utf8");
      const statements = sql
        .split(/-->\s*statement-breakpoint/)
        .map((s) => s.trim())
        .filter(Boolean);
      let skipped = 0;
      for (const stmt of statements) {
        try {
          await conn.query(stmt);
        } catch (err: unknown) {
          const code = (err as { code?: string })?.code;
          // Self-heal: pre-existing objects from interrupted runs.
          if (
            code === "ER_TABLE_EXISTS_ERROR" ||
            code === "ER_DUP_KEYNAME" ||
            code === "ER_DUP_FIELDNAME"
          ) {
            skipped++;
            continue;
          }
          throw err;
        }
      }
      await conn.query("INSERT INTO __migrations (name) VALUES (?)", [file]);
      console.log(
        `  ✓ ${file} — applied (${statements.length - skipped}/${statements.length} statement(s))`,
      );
    }
  } finally {
    await conn.end();
  }
}

async function seed() {
  step("seeding sample users");
  run("bun", ["run", "src/db/seed.ts"]);
}

async function loadEnvFile(path: string): Promise<Record<string, string>> {
  const file = Bun.file(path);
  if (!(await file.exists())) return {};
  const text = await file.text();
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  await ensureEnv();
  await startDocker();
  await waitForMysql();
  await migrate();
  await seed();
  step("✅ setup complete");
  console.log("\nNext:");
  console.log("  bun run dev      # express + worker + scheduler (single process)");
}

main().catch((err) => {
  console.error("\n✗ setup failed:", err.message);
  process.exit(1);
});
