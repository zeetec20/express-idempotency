import type { Request, Response } from "express";
import { z } from "zod";
import { userRepository } from "../repositories/userRepository.ts";

const registerSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1),
  plan: z.enum(["free", "premium"]),
});

export const userController = {
  // POST /register — creates a user. Offers are *not* enqueued here;
  // the cron picks them up once they've been registered for [7d, 10d).
  async register(req: Request, res: Response) {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    await userRepository.create(parsed.data);
    const user = await userRepository.findByEmail(parsed.data.email);
    if (!user) {
      return res.status(500).json({ error: "user not found after insert" });
    }
    return res.status(201).json({ user });
  },
};
