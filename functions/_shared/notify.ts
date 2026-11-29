/**
 * New-contact notification e-mail via Resend (https://resend.com), which is a plain
 * HTTPS API and therefore works from Pages Functions. It is a no-op unless both
 * RESEND_API_KEY and NOTIFY_FROM are configured. Plain text only (no HTML injection).
 */
import type { Env } from "./env";

export interface ContactNotice {
  id: number;
  updated: boolean;
  name: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  instagram: string | null;
  lang: string;
  caught_count: number;
  pledges: string[];
  interests: string[];
}

const oneLine = (s: string): string => s.replace(/[\r\n]+/g, " ").slice(0, 120);

export async function notifyNewContact(env: Env, c: ContactNotice): Promise<void> {
  if (!env.RESEND_API_KEY || !env.NOTIFY_FROM) return;
  const to = env.NOTIFY_TO || "selam@suheybk.com";

  const who = c.name ?? c.email ?? (c.instagram ? `@${c.instagram}` : null) ?? c.phone ?? c.city ?? `#${c.id}`;
  const subject = oneLine(`${c.updated ? "Güncellenen" : "Yeni"} Damlaya Damlaya kaydı: ${who}`);

  const lines = [
    `Kayıt #${c.id}${c.updated ? " (aynı oturumdan güncelleme)" : ""}`,
    "",
    `Ad:         ${c.name ?? "-"}`,
    `Şehir:      ${c.city ?? "-"}`,
    `Telefon:    ${c.phone ?? "-"}`,
    `E-posta:    ${c.email ?? "-"}`,
    `Instagram:  ${c.instagram ? "@" + c.instagram : "-"}`,
    `Dil:        ${c.lang}`,
    `Yakalanan:  ${c.caught_count} damla`,
    `Destek:     ${c.pledges.length ? c.pledges.join(", ") : "-"}`,
    `İlgi:       ${c.interests.length ? c.interests.join(", ") : "-"}`,
    "",
    "Tüm liste: https://salam.suheybk.com/admin/",
  ];

  const payload: Record<string, unknown> = {
    from: env.NOTIFY_FROM,
    to: [to],
    subject,
    text: lines.join("\n"),
  };
  if (c.email) payload.reply_to = c.email;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) console.error("notification e-mail failed", res.status, await res.text().catch(() => ""));
  } catch (err) {
    console.error("notification e-mail error", err);
  }
}
