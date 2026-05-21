import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().default(3000),
  DB_HOST: z.string().default("127.0.0.1"),
  DB_PORT: z.coerce.number().default(3306),
  DB_USER: z.string().default("app"),
  DB_PASSWORD: z.string().default("app"),
  DB_NAME: z.string().default("idempotency_demo"),
  REDIS_HOST: z.string().default("127.0.0.1"),
  REDIS_PORT: z.coerce.number().default(6379),
});

export const env = schema.parse(process.env);
