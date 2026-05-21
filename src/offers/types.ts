export type OfferKind = "post_signup_premium";

export interface OfferJob {
  reason?: "cron" | "manual";
}

export const OFFER_QUEUE = "offers";
export const OFFER_KIND: OfferKind = "post_signup_premium";

// Window: users registered between [now-10d, now-7d) on the free plan.
export const SCAN_WINDOW_START_DAYS = 10; // older bound (inclusive)
export const SCAN_WINDOW_END_DAYS = 7; // newer bound (exclusive)

// Redis flag TTL: 1 week. Covers the full 3-day scan window with margin.
export const SENT_FLAG_TTL_SECONDS = 7 * 24 * 60 * 60;

export const sentFlagKey = (userId: number, offerKind: OfferKind) =>
  `offer:sent:${offerKind}:${userId}`;
