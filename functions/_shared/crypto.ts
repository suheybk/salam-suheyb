import type { Env } from "./env";

const enc = new TextEncoder();

// Fallback key when RATE_LIMIT_SECRET is not configured: random per isolate, so it
// never leaves memory. Limits then apply per isolate only (weaker); set the secret in production.
let isolateKey: string | undefined;
let warned = false;

function secret(env: Env): string {
  if (env.RATE_LIMIT_SECRET && env.RATE_LIMIT_SECRET.length >= 16) return env.RATE_LIMIT_SECRET;
  if (!warned) {
    console.warn("RATE_LIMIT_SECRET is not set (or < 16 chars); using a per-isolate random key.");
    warned = true;
  }
  if (!isolateKey) {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    isolateKey = toHex(b);
  }
  return isolateKey;
}

export function toHex(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
}

const keyCache = new Map<string, CryptoKey>();

/** HMAC-SHA-256(secret, message) as hex, truncated to 32 hex chars (128 bits). */
export async function hmac(env: Env, message: string): Promise<string> {
  const k = secret(env);
  let key = keyCache.get(k);
  if (!key) {
    key = await crypto.subtle.importKey("raw", enc.encode(k), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    keyCache.set(k, key);
  }
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return toHex(sig).slice(0, 32);
}
