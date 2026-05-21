import type { Request, Response } from "express";
import { enqueueManualRun } from "../queue/offerQueue.ts";

export const adminController = {
  // POST /admin/run-offers — demo helper. Fires the cron job immediately
  // instead of waiting 12h. The worker picks it up and runs offerService.run.
  async runOffers(_req: Request, res: Response) {
    const job = await enqueueManualRun();
    return res.status(202).json({ enqueued: true, jobId: job.id });
  },

  healthz(_req: Request, res: Response) {
    return res.json({ ok: true });
  },
};
