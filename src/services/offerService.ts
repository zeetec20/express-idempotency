import { userRepository } from "../repositories/userRepository.ts";
import { sentFlagRepository } from "../repositories/sentFlagRepository.ts";
import {
  OFFER_KIND,
  SCAN_WINDOW_END_DAYS,
  SCAN_WINDOW_START_DAYS,
  type OfferJob,
} from "../offers/types.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

export const offerService = {
  // One cron job does everything: scan window → per-user dedup → mock-send.
  async run(job: OfferJob = {}): Promise<{
    candidates: number;
    sent: number;
    skipped: number;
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
    for (const user of candidates) {
      if (await sendOfferTo(user.id)) sent++;
      else skipped++;
    }

    console.log(`   → sent: ${sent}, skipped: ${skipped}`);
    return { candidates: candidates.length, sent, skipped };
  },
};

// Idempotency = Redis flag with 1-week TTL.
// The flag is set *after* the mock-send succeeds. If the worker crashes
// between send and SET, the next run resends — at-least-once is the
// honest semantic when your only dedup store is a TTL cache. For an
// article on durable single-delivery you'd add a DB row; we deliberately
// don't, to keep the demo small.
async function sendOfferTo(userId: number): Promise<boolean> {
  if (await sentFlagRepository.has(userId, OFFER_KIND)) return false;

  console.log(`📧 sent offer email to user ${userId} (${OFFER_KIND})`);
  await sentFlagRepository.set(userId, OFFER_KIND);
  return true;
}
