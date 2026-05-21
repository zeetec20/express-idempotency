import { redisConnection } from "../queue/redis.ts";
import {
  SENT_FLAG_TTL_SECONDS,
  sentFlagKey,
  type OfferKind,
} from "../offers/types.ts";

// Thin wrapper over the Redis "already sent" flag. The flag is the fast
// operational layer in front of the MySQL UNIQUE constraint.
export const sentFlagRepository = {
  async has(userId: number, offerKind: OfferKind): Promise<boolean> {
    return (await redisConnection.exists(sentFlagKey(userId, offerKind))) === 1;
  },

  async set(userId: number, offerKind: OfferKind): Promise<void> {
    await redisConnection.set(
      sentFlagKey(userId, offerKind),
      "1",
      "EX",
      SENT_FLAG_TTL_SECONDS,
    );
  },
};
