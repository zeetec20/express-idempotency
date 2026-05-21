import {
  mysqlTable,
  bigint,
  varchar,
  mysqlEnum,
  timestamp,
  index,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable(
  "users",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    email: varchar("email", { length: 255 }).notNull().unique(),
    name: varchar("name", { length: 255 }).notNull(),
    plan: mysqlEnum("plan", ["free", "premium"]).notNull().default("free"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({
    // Used by the 12h cron to pull users in the [now-10d, now-7d) window.
    planCreatedAtIdx: index("idx_users_plan_created_at").on(t.plan, t.createdAt),
  }),
);
