/** Bindings and environment variables used by the Pages Functions. */
export interface Env {
  /** D1 database "salam-db". */
  DB: D1Database;

  /** Cloudflare Turnstile secret key. Unset => verification skipped (local dev only!). */
  TURNSTILE_SECRET?: string;

  /** Long random string used to HMAC rate-limit buckets and event de-dup keys. */
  RATE_LIMIT_SECRET?: string;

  /** Resend API key for the new-contact notification. Unset => no e-mail is sent. */
  RESEND_API_KEY?: string;
  /** Verified sender, e.g. "Damlaya Damlaya <bildirim@suheybk.com>". Unset => no e-mail. */
  NOTIFY_FROM?: string;
  /** Recipient. Defaults to selam@suheybk.com. */
  NOTIFY_TO?: string;

  /** Cloudflare Zero Trust team domain, e.g. "suheyb.cloudflareaccess.com". */
  ACCESS_TEAM_DOMAIN?: string;
  /** Application Audience (AUD) tag of the Access application protecting /admin. */
  ACCESS_AUD?: string;
  /** "1" allows /api/admin/* without Access, but ONLY when the host is localhost. */
  ADMIN_DEV_BYPASS?: string;
}
