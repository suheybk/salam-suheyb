/**
 * Guards every /api/admin/* request. Cloudflare Access protects /admin and /api/admin
 * at the edge; this middleware additionally verifies the Access JWT so the data is
 * not exposed if Access is misconfigured (or on an uncovered *.pages.dev URL).
 */
import type { Env } from "../../_shared/env";
import { checkAccess } from "../../_shared/access";
import { fail, requireMethod } from "../../_shared/http";
import { enforceRateLimit } from "../../_shared/ratelimit";

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const auth = await checkAccess(ctx.request, ctx.env);
  if (!auth.ok) return fail(auth.status, auth.error);
  requireMethod(ctx.request, "GET");
  await enforceRateLimit(ctx.env, ctx.request, "admin", ctx);
  return ctx.next();
};
