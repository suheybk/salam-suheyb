/**
 * POST /api/contact
 * {session_id, name?, city?, phone?, email?, instagram?, lang, caught_count, caught_ids: string[],
 *  consent: true, turnstile_token, website}
 *
 * - At least one of city/phone/email/instagram is required ("missing_contact").
 * - consent must be exactly true ("consent_required").
 * - website is a honeypot: non-empty => respond {ok:true} and store nothing.
 * - Turnstile token verified server-side (skipped when TURNSTILE_SECRET is unset).
 * - Re-submitting from the same session updates the existing row (no duplicates);
 *   fields left empty on the resubmission keep their previous value.
 * - A notification e-mail is sent in the background if configured.
 */
import type { Env } from "../_shared/env";
import { HttpError, checkOrigin, nowIso, ok, readJsonObject, requireMethod } from "../_shared/http";
import { enforceRateLimit } from "../_shared/ratelimit";
import { verifyTurnstile } from "../_shared/turnstile";
import { notifyNewContact } from "../_shared/notify";
import { bump } from "../_shared/counters";
import * as v from "../_shared/validate";

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const { request, env } = ctx;
  requireMethod(request, "POST");
  checkOrigin(request);
  await enforceRateLimit(env, request, "contact", ctx);

  const body = await readJsonObject(request, 16 * 1024);

  // Honeypot: pretend success, store nothing.
  const hp = body.website;
  if (hp !== undefined && hp !== null && !(typeof hp === "string" && hp.trim() === "")) {
    return ok();
  }

  const sessionId = v.sessionId(body.session_id);
  const lang = v.lang(body.lang);
  const name = v.optText("name", body.name, 80);
  const city = v.optText("city", body.city, 80);
  const phone = v.optPhone(body.phone);
  const email = v.optEmail(body.email);
  const instagram = v.optInstagram(body.instagram);
  const caughtIds = body.caught_ids === undefined ? [] : v.dropIds("caught_ids", body.caught_ids);
  const caughtCount =
    body.caught_count === undefined ? caughtIds.length : v.int("caught_count", body.caught_count, 0, v.MAX_DROP_IDS);

  if (city === null && phone === null && email === null && instagram === null) {
    throw new HttpError(400, "missing_contact");
  }
  if (body.consent !== true) throw new HttpError(400, "consent_required");

  const turnstile = await verifyTurnstile(env, body.turnstile_token);
  if (turnstile === "failed") throw new HttpError(403, "turnstile_failed");

  const now = nowIso();
  const row = await env.DB.prepare(
    `INSERT INTO contacts
       (session_id, name, city, phone, email, instagram, lang, caught_count, caught_ids, consent_at, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
     ON CONFLICT (session_id) DO UPDATE SET
       name = COALESCE(excluded.name, contacts.name), city = COALESCE(excluded.city, contacts.city),
       phone = COALESCE(excluded.phone, contacts.phone), email = COALESCE(excluded.email, contacts.email),
       instagram = COALESCE(excluded.instagram, contacts.instagram), lang = excluded.lang, caught_count = excluded.caught_count,
       caught_ids = excluded.caught_ids, consent_at = excluded.consent_at, updated_at = ?10
     RETURNING id, updated_at, name, city, phone, email, instagram`,
  )
    .bind(sessionId, name, city, phone, email, instagram, lang, caughtCount, JSON.stringify(caughtIds), now)
    .first<{
      id: number;
      updated_at: string | null;
      name: string | null;
      city: string | null;
      phone: string | null;
      email: string | null;
      instagram: string | null;
    }>();

  if (!row) throw new Error("contact insert returned no row");
  const updated = row.updated_at !== null;
  if (!updated) await bump(env, "contacts_created").run();

  ctx.waitUntil(
    (async () => {
      const [p, i] = await env.DB.batch<{ v: string }>([
        env.DB.prepare("SELECT item AS v FROM pledges WHERE session_id = ?1 ORDER BY created_at").bind(sessionId),
        env.DB.prepare("SELECT kind AS v FROM interests WHERE session_id = ?1 ORDER BY created_at").bind(sessionId),
      ]);
      await notifyNewContact(env, {
        id: row.id,
        updated,
        name: row.name,
        city: row.city,
        phone: row.phone,
        email: row.email,
        instagram: row.instagram,
        lang,
        caught_count: caughtCount,
        pledges: (p?.results ?? []).map((r) => r.v),
        interests: (i?.results ?? []).map((r) => r.v),
      });
    })().catch((err) => console.error("post-contact task failed", err)),
  );

  return ok();
};
