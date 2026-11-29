/**
 * Runs for every /api/* request. Turns HttpError into JSON responses, hides
 * internal errors, and adds security headers (public/_headers does NOT apply to
 * Functions responses).
 */
import type { Env } from "../_shared/env";
import { HttpError, fail } from "../_shared/http";

const API_HEADERS: Record<string, string> = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "cross-origin-resource-policy": "same-origin",
};

export const onRequest: PagesFunction<Env> = async (ctx) => {
  let res: Response;
  try {
    res = await ctx.next();
  } catch (err) {
    if (err instanceof HttpError) {
      res = fail(err.status, err.code, err.headers);
    } else {
      console.error("unhandled error", ctx.request.method, new URL(ctx.request.url).pathname, err);
      res = fail(500, "server_error");
    }
  }
  // Copy so headers are mutable even for responses that came from the asset server.
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(API_HEADERS)) {
    if (k === "cache-control" && out.headers.has(k)) continue;
    out.headers.set(k, v);
  }
  return out;
};
