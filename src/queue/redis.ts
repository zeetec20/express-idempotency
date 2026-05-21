import IORedis from "ioredis";
import { env } from "../env.ts";

// BullMQ requires maxRetriesPerRequest: null on the connection it uses.
export const redisConnection = new IORedis({
  host: env.REDIS_HOST,
  port: env.REDIS_PORT,
  maxRetriesPerRequest: null,
});
