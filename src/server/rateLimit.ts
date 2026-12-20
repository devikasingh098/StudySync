import { lt, sql } from 'drizzle-orm';
import type { NextFunction, Response } from 'express';
import { db } from '../db/index.ts';
import { rateLimitBuckets } from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';

interface RateLimitOptions {
  scope: string;
  limit: number;
  windowSeconds: number;
}

let lastCleanupMs = 0;

async function maybeCleanupExpired(): Promise<void> {
  const now = Date.now();
  if (now - lastCleanupMs < 5 * 60 * 1000) return;
  lastCleanupMs = now;
  try {
    await db.delete(rateLimitBuckets).where(lt(rateLimitBuckets.expiresAt, new Date(now)));
  } catch (err) {
    console.error('Rate limit bucket cleanup error:', err);
  }
}

export function pgRateLimit({ scope, limit, windowSeconds }: RateLimitOptions) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identity = req.user?.uid ?? req.ip ?? 'anon';
      const bucketKey = `${scope}:${identity}`;
      const nowMs = Date.now();
      const windowMs = windowSeconds * 1000;
      const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
      const windowStart = new Date(windowStartMs);
      const expiresAt = new Date(windowStartMs + windowMs * 2);

      const rows = await db
        .insert(rateLimitBuckets)
        .values({
          bucketKey,
          windowStart,
          requestCount: 1,
          expiresAt,
        })
        .onConflictDoUpdate({
          target: [rateLimitBuckets.bucketKey, rateLimitBuckets.windowStart],
          set: {
            requestCount: sql`${rateLimitBuckets.requestCount} + 1`,
          },
        })
        .returning({ requestCount: rateLimitBuckets.requestCount });

      const count = rows[0]?.requestCount ?? 1;
      res.setHeader('X-RateLimit-Limit', String(limit));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit - count)));

      void maybeCleanupExpired();

      if (count > limit) {
        res.setHeader('Retry-After', String(windowSeconds));
        res.status(429).json({
          error: `Too many requests for ${scope}. Please wait a moment and try again.`,
          code: 'rate_limited',
        });
        return;
      }

      next();
    } catch (error) {
      // Fail open on transient rate-limit DB errors only? Log loudly, keep core resilient.
      console.error('Rate limiter error:', error);
      next();
    }
  };
}
