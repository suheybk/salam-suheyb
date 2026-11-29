/**
 * GET /api/admin/export?type=contacts|pledges|interests|drops|counters
 * CSV download (UTF-8 with BOM so Excel shows Turkish characters correctly).
 * Pledges and interests carry the linked contact's details in the same row.
 */
import type { Env } from "../../_shared/env";
import { fail } from "../../_shared/http";

const QUERIES = {
  contacts:
    "SELECT id, created_at, updated_at, name, city, phone, email, instagram, lang, caught_count, caught_ids, consent_at, " +
    "(SELECT group_concat(item, ' ') FROM pledges p WHERE p.session_id = c.session_id) AS pledges, " +
    "(SELECT group_concat(kind, ' ') FROM interests i WHERE i.session_id = c.session_id) AS interests " +
    "FROM contacts c ORDER BY created_at DESC",
  pledges:
    "SELECT p.created_at, p.item, p.lang, p.country, c.id AS contact_id, c.name, c.email, c.phone, c.instagram, c.city " +
    "FROM pledges p LEFT JOIN contacts c ON c.session_id = p.session_id ORDER BY p.created_at DESC",
  interests:
    "SELECT i.created_at, i.kind, i.lang, c.id AS contact_id, c.name, c.email, c.phone, c.instagram, c.city " +
    "FROM interests i LEFT JOIN contacts c ON c.session_id = i.session_id ORDER BY i.created_at DESC",
  drops: "SELECT drop_id, catches FROM drop_catches ORDER BY catches DESC, drop_id",
  counters: "SELECT name, value FROM counters ORDER BY name",
} as const;

type ExportType = keyof typeof QUERIES;

/** Quotes a CSV cell and neutralises spreadsheet formula injection. */
function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n;]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const type = new URL(request.url).searchParams.get("type") ?? "";
  if (!Object.prototype.hasOwnProperty.call(QUERIES, type)) return fail(400, "invalid_type");

  const { results } = await env.DB.prepare(QUERIES[type as ExportType]).all<Record<string, unknown>>();
  const rows = results ?? [];
  const firstRow = rows[0];
  const headers = firstRow ? Object.keys(firstRow) : [];
  const lines = [headers.map(cell).join(",")];
  for (const r of rows) lines.push(headers.map((h) => cell(r[h])).join(","));

  const date = new Date().toISOString().slice(0, 10);
  return new Response("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="damlaya-${type}-${date}.csv"`,
      "cache-control": "no-store",
    },
  });
};
