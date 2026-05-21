import { and, eq, gte, lt } from "drizzle-orm";
import { db } from "../db/client.ts";
import { users } from "../db/schema.ts";

export type Plan = "free" | "premium";
export interface UserRow {
  id: number;
  email: string;
  name: string;
  plan: Plan;
  createdAt: Date;
  updatedAt: Date;
}

export const userRepository = {
  async create(input: { email: string; name: string; plan: Plan }): Promise<void> {
    try {
      await db.insert(users).values(input);
    } catch (err: unknown) {
      if (!isDuplicateKeyError(err)) throw err;
      // Email already exists — caller can fetch by email if it needs the row.
    }
  },

  async findByEmail(email: string): Promise<UserRow | undefined> {
    const [row] = await db.select().from(users).where(eq(users.email, email));
    return row as UserRow | undefined;
  },

  // Free users registered in [olderBound, newerBound). Used by the cron.
  async findFreeUsersInWindow(
    olderBound: Date,
    newerBound: Date,
  ): Promise<Pick<UserRow, "id" | "email">[]> {
    return db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(
        and(
          eq(users.plan, "free"),
          gte(users.createdAt, olderBound),
          lt(users.createdAt, newerBound),
        ),
      );
  },
};

export function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "ER_DUP_ENTRY"
  );
}
