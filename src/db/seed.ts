import { sql } from "drizzle-orm";
import { faker } from "@faker-js/faker";
import { db, pool } from "./client.ts";
import { users } from "./schema.ts";

// Deterministic so reruns produce the same dataset.
faker.seed(42);

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

// 15 users bucketed across three age zones so the 12h scanner has a
// representative mix on first run.
const buckets: Array<{ count: number; minAgeDays: number; maxAgeDays: number }> = [
  // < 7d: cooldown — scanner ignores
  { count: 5, minAgeDays: 0, maxAgeDays: 7 },
  // [7d, 10d): active window — scanner should pick the free ones up
  { count: 5, minAgeDays: 7, maxAgeDays: 10 },
  // >= 10d: past the window — missed
  { count: 5, minAgeDays: 10, maxAgeDays: 14 },
];

function genUser(ageDays: number) {
  const firstName = faker.person.firstName();
  const lastName = faker.person.lastName();
  // Sequence the username so re-seeding stays collision-free across faker resets.
  return {
    email: faker.internet
      .email({ firstName, lastName, provider: "example.com" })
      .toLowerCase(),
    name: `${firstName} ${lastName}`,
    plan: (faker.number.int({ min: 0, max: 4 }) === 0 ? "premium" : "free") as
      | "free"
      | "premium",
    createdAt: new Date(now - ageDays * DAY),
  };
}

async function main() {
  console.log("🌱 seeding 15 users (faker, deterministic) ...");
  const samples = buckets.flatMap((b) =>
    Array.from({ length: b.count }, () =>
      genUser(faker.number.float({ min: b.minAgeDays, max: b.maxAgeDays })),
    ),
  );

  for (const s of samples) {
    await db
      .insert(users)
      .values(s)
      // Idempotent re-seed: relies on users.email UNIQUE.
      .onDuplicateKeyUpdate({ set: { email: sql`email` } });
  }

  const rows = await db.select().from(users);
  console.log(`✅ seeded. users in DB: ${rows.length}`);

  const inWindow = rows.filter((u) => {
    const ageDays = (now - new Date(u.createdAt).getTime()) / DAY;
    return u.plan === "free" && ageDays >= 7 && ageDays < 10;
  });
  console.log(
    `🎯 ${inWindow.length} free user(s) currently in the [7d, 10d) scan window:`,
  );
  for (const u of inWindow) console.log(`   - ${u.email}`);

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
