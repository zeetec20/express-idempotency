import { userRepository } from "../repositories/userRepository.ts";
import { sentFlagRepository } from "../repositories/sentFlagRepository.ts";
import {
  OFFER_KIND,
  SCAN_WINDOW_END_DAYS,
  SCAN_WINDOW_START_DAYS,
  type OfferJob,
} from "../offers/types.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

// Mock email-send failure rate (0..1). Failures don't set the Redis flag,
// so the next cron run sees the user again and retries.
const MOCK_SEND_FAILURE_RATE = 0.3;

export const offerService = {
  // One cron job does everything: scan window → per-user dedup → mock-send.
  async run(job: OfferJob = {}): Promise<{
    candidates: number;
    sent: number;
    skipped: number;
    failed: number;
  }> {
    const reason = job.reason ?? "cron";
    const now = Date.now();
    const olderBound = new Date(now - SCAN_WINDOW_START_DAYS * DAY_MS);
    const newerBound = new Date(now - SCAN_WINDOW_END_DAYS * DAY_MS);

    const candidates = await userRepository.findFreeUsersInWindow(
      olderBound,
      newerBound,
    );

    console.log(
      `🔎 run (${reason}): ${candidates.length} free user(s) in window`,
    );

    let sent = 0;
    let skipped = 0;
    let failed = 0;
    for (const user of candidates) {
      const result = await processUser(user.id);
      if (result === "sent") sent++;
      else if (result === "skipped") skipped++;
      else failed++;
    }

    console.log(
      `   → sent: ${sent}, skipped: ${skipped}, failed: ${failed}`,
    );
    return { candidates: candidates.length, sent, skipped, failed };
  },
};

type ProcessResult = "sent" | "skipped" | "failed";

// Per-user pipeline. Failures don't throw — we swallow them so the cron
// job itself completes, and the user gets retried on the next run because
// the Redis flag was never set.
async function processUser(userId: number): Promise<ProcessResult> {
  if (await sentFlagRepository.has(userId, OFFER_KIND)) return "skipped";

  const ok = await mockSendEmail(userId);
  if (!ok) {
    console.log(`✗ failed to send to user ${userId} — will retry next run`);
    return "failed";
  }

  // Set the flag ONLY on confirmed success. If we crash between this line
  // and the SET below, the next run resends — at-least-once is intentional.
  console.log(`📧 sent offer email to user ${userId} (${OFFER_KIND})`);
  await sentFlagRepository.set(userId, OFFER_KIND);
  return "sent";
}

// Pretend-send. Randomly fails so the retry path is visible in logs.
async function mockSendEmail(_userId: number): Promise<boolean> {
  return Math.random() >= MOCK_SEND_FAILURE_RATE;
}
