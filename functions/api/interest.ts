/**
 * POST /api/interest  {session_id, kind: "hunt"|"private_tour"|"bursa_tour", lang}
 * Istanbul treasure hunt / tour interest. Linked to a contact only through session_id.
 */
import type { Env } from "../_shared/env";
import { checkOrigin, nowIso, ok, readJsonObject, requireMethod } from "../_shared/http";
import { enforceRateLimit } from "../_shared/ratelimit";
import { bump } from "../_shared/counters";
import { INTEREST_KINDS } from "../_shared/constants";
import * as v from "../_shared/validate";

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const { request, env } = ctx;
  requireMethod(request, "POST");
  checkOrigin(request);
  await enforceRateLimit(env, request, "interest", ctx);

  const body = await readJsonObject(request, 2048);
  const sessionId = v.sessionId(body.session_id);
  const kind = v.oneOf("kind", body.kind, INTEREST_KINDS);
  const lang = v.lang(body.lang);

  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO interests (session_id, kind, lang, created_at) VALUES (?1, ?2, ?3, ?4) " +
        "ON CONFLICT (session_id, kind) DO NOTHING",
    ).bind(sessionId, kind, lang, nowIso()),
    bump(env, "interest_taps"),
  ]);
  return ok();
};
