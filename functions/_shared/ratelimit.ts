/**
 * Fixed-window rate limiting backed by D1 (no paid add-ons needed).
 *
 * The bucket key is HMAC(secret, endpoint | window start | client IP). Because the
 * window start is part of the message, the same visitor gets an unrelated key in
 * every window: the table cannot be used to follow anyone over time, the IP is never
 * stored, and rows are deleted shortly after their window ends. The table is never
 * joined to contacts/pledges/interests.
 */
import type { Env } from "./env";
import { hmac } from "./crypto";
import { HttpError, nowSec } from "./http";

export interface Limit {
  /** Requests allowed per window per client IP. */
  max: number;
  /** Window length in seconds. */
  windowSec: number;
}

// Generous limits: at events many visitors share one venue Wi-Fi IP (NAT).
export const LIMITS = {
  event: { max: 300, windowSec: 600 },
  pledge: { max: 300, windowSec: 600 },
  interest: { max: 150, windowSec: 600 },
  contact: { max: 30, windowSec: 600 },
  admin: { max: 600, windowSec: 600 },
} satisfies Record<string, Limit>;

export async function enforceRateLimit(
  env: Env,
  request: Request,
  scope: keyof typeof LIMITS,
  ctx: { waitUntil(p: Promise<unknown>): void },
): Promise<void> {
  const { max, windowSec } = LIMITS[scope];
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const now = nowSec();
  const windowStart = now - (now % windowSec);
  const expires = windowStart + windowSec;

  let hits = 0;
  try {
    const bucket = await hmac(env, `rl|${scope}|${windowStart}|${ip}`);
    const row = await env.DB.prepare(
      "INSERT INTO rate_limits (bucket, hits, expires_at) VALUES (?1, 1, ?2) " +
        "ON CONFLICT (bucket) DO UPDATE SET hits = hits + 1 RETURNING hits",
    )
      .bind(bucket, expires)
      .first<{ hits: number }>();
    hits = row?.hits ?? 0;
  } catch (err) {
    // Fail open: a limiter outage must not block real visitors.
    console.error("rate limit check failed", err);
    return;
  }

  // Opportunistic cleanup of expired rows (about 1 in 20 requests).
  if (Math.random() < 0.05) {
    ctx.waitUntil(
      env.DB.batch([
        env.DB.prepare("DELETE FROM rate_limits WHERE expires_at < ?1").bind(now),
        env.DB.prepare("DELETE FROM event_dedupe WHERE expires_at < ?1").bind(now),
      ]).catch((e) => console.error("cleanup failed", e)),
    );
  }

  if (hits > max) {
    throw new HttpError(429, "rate_limited", { "retry-after": String(Math.max(1, expires - now)) });
  }
}
