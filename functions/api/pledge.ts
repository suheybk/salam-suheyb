/**
 * POST /api/pledge  {session_id, item: "flight"|"hotel"|"tour"|"gift", selected: boolean, lang}
 * Web Summit Doha support intent. selected:false removes the pledge (second tap = undo).
 * country comes from request.cf.country (Cloudflare's coarse geo), never from the IP.
 */
import type { Env } from "../_shared/env";
import { HttpError, checkOrigin, nowIso, ok, readJsonObject, requireMethod } from "../_shared/http";
import { enforceRateLimit } from "../_shared/ratelimit";
import { bump } from "../_shared/counters";
import { PLEDGE_ITEMS } from "../_shared/constants";
import * as v from "../_shared/validate";

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const { request, env } = ctx;
  requireMethod(request, "POST");
  checkOrigin(request);
  await enforceRateLimit(env, request, "pledge", ctx);

  const body = await readJsonObject(request, 2048);
  const sessionId = v.sessionId(body.session_id);
  const item = v.oneOf("item", body.item, PLEDGE_ITEMS);
  const lang = v.lang(body.lang);
  if (typeof body.selected !== "boolean") throw new HttpError(400, "invalid_selected");

  if (body.selected) {
    const country = v.country((request as Request & { cf?: { country?: unknown } }).cf?.country);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO pledges (session_id, item, lang, country, created_at) VALUES (?1, ?2, ?3, ?4, ?5) " +
          "ON CONFLICT (session_id, item) DO NOTHING",
      ).bind(sessionId, item, lang, country, nowIso()),
      bump(env, "pledge_taps"),
    ]);
  } else {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM pledges WHERE session_id = ?1 AND item = ?2").bind(sessionId, item),
      bump(env, "pledge_undos"),
    ]);
  }
  return ok();
};
