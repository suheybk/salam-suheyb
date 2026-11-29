/**
 * GET /api/admin/data
 * Everything the admin page shows: anonymous counters, per-drop catch counts,
 * contacts with their linked pledges/interests, and totals of anonymous
 * (not linked to any contact) pledges/interests.
 */
import type { Env } from "../../_shared/env";
import { json } from "../../_shared/http";

interface ContactRow {
  id: number;
  session_id: string;
  name: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  instagram: string | null;
  lang: string;
  caught_count: number;
  caught_ids: string;
  consent_at: string;
  created_at: string;
  updated_at: string | null;
}

const MAX_CONTACTS = 5000;

export const onRequest: PagesFunction<Env> = async ({ env }) => {
  const db = env.DB;
  const [counters, drops, contacts, pledges, interests, anonPledges, anonInterests, pledgeTotals, interestTotals] =
    await db.batch([
      db.prepare("SELECT name, value FROM counters ORDER BY name"),
      db.prepare("SELECT drop_id, catches FROM drop_catches ORDER BY catches DESC, drop_id"),
      db.prepare(`SELECT * FROM contacts ORDER BY created_at DESC LIMIT ${MAX_CONTACTS}`),
      db.prepare(
        "SELECT p.session_id, p.item, p.country, p.created_at FROM pledges p " +
          "WHERE p.session_id IN (SELECT session_id FROM contacts) ORDER BY p.created_at",
      ),
      db.prepare(
        "SELECT i.session_id, i.kind, i.created_at FROM interests i " +
          "WHERE i.session_id IN (SELECT session_id FROM contacts) ORDER BY i.created_at",
      ),
      db.prepare(
        "SELECT item AS k, COUNT(*) AS n FROM pledges " +
          "WHERE session_id NOT IN (SELECT session_id FROM contacts) GROUP BY item",
      ),
      db.prepare(
        "SELECT kind AS k, COUNT(*) AS n FROM interests " +
          "WHERE session_id NOT IN (SELECT session_id FROM contacts) GROUP BY kind",
      ),
      db.prepare("SELECT item AS k, COUNT(*) AS n FROM pledges GROUP BY item"),
      db.prepare("SELECT kind AS k, COUNT(*) AS n FROM interests GROUP BY kind"),
    ]);

  const toMap = (rows: unknown[] | undefined) =>
    Object.fromEntries(((rows ?? []) as { k: string; n: number }[]).map((r) => [r.k, r.n]));

  const bySession = new Map<string, { pledges: unknown[]; interests: unknown[] }>();
  const slot = (sid: string) => {
    let s = bySession.get(sid);
    if (!s) bySession.set(sid, (s = { pledges: [], interests: [] }));
    return s;
  };
  for (const p of (pledges?.results ?? []) as { session_id: string; item: string; country: string | null; created_at: string }[]) {
    slot(p.session_id).pledges.push({ item: p.item, country: p.country, created_at: p.created_at });
  }
  for (const i of (interests?.results ?? []) as { session_id: string; kind: string; created_at: string }[]) {
    slot(i.session_id).interests.push({ kind: i.kind, created_at: i.created_at });
  }

  const contactList = ((contacts?.results ?? []) as unknown as ContactRow[]).map((c) => {
    let caught: string[] = [];
    try {
      const parsed: unknown = JSON.parse(c.caught_ids);
      if (Array.isArray(parsed)) caught = parsed.filter((x): x is string => typeof x === "string");
    } catch {
      /* ignore */
    }
    const linked = bySession.get(c.session_id);
    return {
      id: c.id,
      name: c.name,
      city: c.city,
      phone: c.phone,
      email: c.email,
      instagram: c.instagram,
      lang: c.lang,
      caught_count: c.caught_count,
      caught_ids: caught,
      consent_at: c.consent_at,
      created_at: c.created_at,
      updated_at: c.updated_at,
      pledges: linked?.pledges ?? [],
      interests: linked?.interests ?? [],
    };
  });

  const counterMap = Object.fromEntries(
    ((counters?.results ?? []) as { name: string; value: number }[]).map((r) => [r.name, r.value]),
  ) as Record<string, number>;
  const finished = counterMap.games_finished ?? 0;

  return json({
    ok: true,
    generated_at: new Date().toISOString(),
    counters: {
      ...counterMap,
      average_caught: finished > 0 ? Math.round(((counterMap.caught_sum ?? 0) / finished) * 10) / 10 : null,
    },
    drops: drops?.results ?? [],
    contacts: contactList,
    contacts_truncated: contactList.length >= MAX_CONTACTS,
    pledges_total: toMap(pledgeTotals?.results),
    interests_total: toMap(interestTotals?.results),
    pledges_anonymous: toMap(anonPledges?.results),
    interests_anonymous: toMap(anonInterests?.results),
  });
};
