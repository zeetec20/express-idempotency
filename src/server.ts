import express from "express";
import { Worker } from "bullmq";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";

import { env } from "./env.ts";
import { redisConnection } from "./queue/redis.ts";
import { offerQueue, registerOfferScheduler } from "./queue/offerQueue.ts";
import { OFFER_QUEUE, type OfferJob } from "./offers/types.ts";
import { offerService } from "./services/offerService.ts";
import { userController } from "./controllers/userController.ts";
import { adminController } from "./controllers/adminController.ts";

const app = express();
app.use(express.json());

// Routes (thin — all logic lives in controllers/services/repositories).
app.post("/register", userController.register);
app.post("/admin/run-offers", adminController.runOffers);
app.get("/healthz", adminController.healthz);

// Bull-board dashboard.
const serverAdapter = new ExpressAdapter();
serverAdapter.setBasePath("/admin/queues");
createBullBoard({
  queues: [new BullMQAdapter(offerQueue)],
  serverAdapter,
});
app.use("/admin/queues", serverAdapter.getRouter());

// In-process worker (single-core target — no separate worker process).
const worker = new Worker<OfferJob>(
  OFFER_QUEUE,
  async (job) => offerService.run(job.data),
  { connection: redisConnection, concurrency: 1 },
);
worker.on("failed", (job, err) =>
  console.error(`✗ job ${job?.id} failed:`, err.message),
);

const server = app.listen(env.PORT, async () => {
  console.log(`🌐 server on http://localhost:${env.PORT}`);
  console.log(`📊 bull-board at http://localhost:${env.PORT}/admin/queues`);
  await registerOfferScheduler();
  console.log("⏰ offer scheduler registered (every 12h)");
});

const shutdown = async () => {
  console.log("\n🛑 shutting down...");
  await worker.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
