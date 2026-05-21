import { defineConfig } from "drizzle-kit";

const {
  DB_HOST = "127.0.0.1",
  DB_PORT = "3306",
  DB_USER = "app",
  DB_PASSWORD = "app",
  DB_NAME = "idempotency_demo",
} = process.env;

export default defineConfig({
  dialect: "mysql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    host: DB_HOST,
    port: Number(DB_PORT),
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
  },
});
