import type { Env } from "./env";

export type TurnstileResult = "ok" | "skipped" | "failed";

let warned = false;

/**
 * Server-side Turnstile verification (https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).
 * If TURNSTILE_SECRET is not configured the check is SKIPPED so local development
 * works; production must set the secret (see DEPLOY.md).
 */
export async function verifyTurnstile(env: Env, token: unknown): Promise<TurnstileResult> {
  if (!env.TURNSTILE_SECRET) {
    if (!warned) {
      console.warn("TURNSTILE_SECRET is not set: Turnstile verification is skipped.");
      warned = true;
    }
    return "skipped";
  }
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return "failed";

  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  form.append("idempotency_key", crypto.randomUUID());

  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return "failed";
    const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    if (data.success !== true) {
      console.warn("turnstile rejected", data["error-codes"]);
      return "failed";
    }
    return "ok";
  } catch (err) {
    console.error("turnstile verification error", err);
    return "failed";
  }
}
