/**
 * POST /api/event  {session_id, type: "start"|"finish", lang, caught_count?, caught_ids?}
 * Anonymous game counters and per-drop catch counts. Nothing personal is stored:
 * the session id is only used (HMAC'd, expiring after 2 days) to ignore replays.
 */
import type { Env } from "../_shared/env";
import { checkOrigin, nowSec, ok, readJsonObject, requireMethod } from "../_shared/http";
import { enforceRateLimit } from "../_shared/ratelimit";
import { hmac } from "../_shared/crypto";
import { bump } from "../_shared/counters";
import * as v from "../_shared/validate";

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const { request, env } = ctx;
  requireMethod(request, "POST");
  checkOrigin(request);
  await enforceRateLimit(env, request, "event", ctx);

  const body = await readJsonObject(request, 16 * 1024);
  const sessionId = v.sessionId(body.session_id);
  const type = v.oneOf("type", body.type, ["start", "finish"] as const);
  v.lang(body.lang);

  let caughtIds: string[] = [];
  let caughtCount = 0;
  if (type === "finish") {
    if (body.caught_ids !== undefined) caughtIds = v.dropIds("caught_ids", body.caught_ids);
    caughtCount =
      body.caught_count !== undefined ? v.int("caught_count", body.caught_count, 0, v.MAX_DROP_IDS) : caughtIds.length;
  }

  // Count each (session, type) once.
  const now = nowSec();
  const day = Math.floor(now / 86400);
  const key = await hmac(env, `evt|${type}|${sessionId}|${day}`);
  const dedupe = await env.DB.prepare(
    "INSERT INTO event_dedupe (key, expires_at) VALUES (?1, ?2) ON CONFLICT (key) DO NOTHING",
  )
    .bind(key, now + 2 * 86400)
    .run();
  if ((dedupe.meta.changes ?? 0) === 0) return ok({ duplicate: true });

  if (type === "start") {
    await bump(env, "games_started").run();
    return ok();
  }

  const stmts: D1PreparedStatement[] = [bump(env, "games_finished"), bump(env, "caught_sum", caughtCount)];
  const catchStmt = env.DB.prepare(
    "INSERT INTO drop_catches (drop_id, catches) VALUES (?1, 1) " +
      "ON CONFLICT (drop_id) DO UPDATE SET catches = catches + 1",
  );
  for (const id of caughtIds) stmts.push(catchStmt.bind(id));
  await env.DB.batch(stmts);
  return ok();
};
