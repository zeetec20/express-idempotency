import { Queue } from "bullmq";
import { redisConnection } from "./redis.ts";
import { OFFER_QUEUE, type OfferJob } from "../offers/types.ts";

export const offerQueue = new Queue<OfferJob>(OFFER_QUEUE, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 24 * 3600, count: 50 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
});

// Demo helper — kick off a run immediately instead of waiting 12h.
export async function enqueueManualRun() {
  return offerQueue.add(
    "run",
    { reason: "manual" },
    { jobId: `run:manual:${Date.now()}` },
  );
}

// Every 12h = 2 runs/day, per spec.
const RUN_INTERVAL_MS = 12 * 60 * 60 * 1000;
export const RUN_SCHEDULER_KEY = "offer-cron";

export async function registerOfferScheduler() {
  await offerQueue.upsertJobScheduler(
    RUN_SCHEDULER_KEY,
    { every: RUN_INTERVAL_MS },
    {
      name: "run",
      data: { reason: "cron" } satisfies OfferJob,
      opts: { removeOnComplete: { age: 24 * 3600, count: 20 } },
    },
  );
}
