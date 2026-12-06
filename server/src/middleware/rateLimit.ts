import type { NextFunction, Request, Response } from "express";
import pool from "../db/pool.js";

interface RateLimitOptions {
  /** Name of the bucket, e.g. "login". */
  name: string;
  /** Requests allowed per window. */
  limit: number;
  /** Window length in seconds. */
  windowSec: number;
  /**
   * "ip" for routes before login. "user" for routes after requireAuth: keyed by
   * user AND address, because the demo accounts are shared by every visitor.
   */
  by: "ip" | "user";
}

function isEnabled(): boolean {
  const flag = process.env.RATE_LIMIT_ENABLED;
  if (flag === "true") return true;
  if (flag === "false") return false;
  // Tests send many requests from one address; they switch it on explicitly.
  return process.env.NODE_ENV !== "test";
}

export function clientIp(req: Request): string {
  // On Vercel the platform sets x-forwarded-for itself (a client cannot spoof
  // the first entry). Elsewhere fall back to the socket address.
  if (process.env.VERCEL) {
    const xff = req.headers["x-forwarded-for"];
    const first = (Array.isArray(xff) ? xff[0] : xff)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

/**
 * Fixed-window rate limit stored in Postgres, so the count is shared by every
 * serverless instance (an in-memory counter would reset on each cold start).
 * If the database call fails the request is let through: a limiter outage must
 * not take the app down.
 */
export function rateLimit({ name, limit, windowSec, by }: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!isEnabled()) return next();

    const ip = clientIp(req);
    const who = by === "user" && req.user ? `user:${req.user.id}:ip:${ip}` : `ip:${ip}`;
    const key = `${name}:${who}`;
    const nowSec = Math.floor(Date.now() / 1000);
    const windowStartSec = nowSec - (nowSec % windowSec);

    try {
      const { rows } = await pool.query<{ count: number }>(
        `INSERT INTO rate_limits (key, window_start, count)
         VALUES ($1, to_timestamp($2), 1)
         ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
         RETURNING count`,
        [key, windowStartSec],
      );

      // Occasional cleanup of old windows, off the request path.
      if (Math.random() < 0.01) {
        pool
          .query(`DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`)
          .catch(() => {});
      }

      if (rows[0].count > limit) {
        const retryAfter = windowStartSec + windowSec - nowSec;
        res.setHeader("Retry-After", String(Math.max(retryAfter, 1)));
        return res.status(429).json({ error: "rate_limited", retry_after_s: Math.max(retryAfter, 1) });
      }
    } catch (err) {
      console.warn("[rateLimit] check failed, allowing request:", (err as Error)?.message);
    }
    return next();
  };
}
