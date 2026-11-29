/**
 * Verifies the Cloudflare Access JWT (Cf-Access-Jwt-Assertion header) so that the
 * admin API stays closed even if the Access application is misconfigured or a
 * *.pages.dev preview URL is not covered by Access.
 * https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 */
import type { Env } from "./env";
import { isLocalHost } from "./http";

export type AccessResult =
  | { ok: true; email: string | null }
  | { ok: false; status: 401 | 403 | 503; error: string };

interface Jwk extends JsonWebKey {
  kid?: string;
}

const CERTS_TTL_MS = 10 * 60 * 1000;
let certCache: { team: string; at: number; keys: Jwk[] } | null = null;

function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson(s: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(b64urlDecode(s))) as Record<string, unknown>;
}

function normaliseTeam(v: string): string {
  return v.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

async function getKeys(team: string, forceRefresh: boolean): Promise<Jwk[]> {
  if (!forceRefresh && certCache && certCache.team === team && Date.now() - certCache.at < CERTS_TTL_MS) {
    return certCache.keys;
  }
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`certs fetch failed: ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  certCache = { team, at: Date.now(), keys };
  return keys;
}

async function verifyJwt(token: string, team: string, aud: string): Promise<{ email: string | null } | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = b64urlJson(h);
    payload = b64urlJson(p);
  } catch {
    return null;
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") return null;

  let keys = await getKeys(team, false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await getKeys(team, true); // key rotation
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) return null;

  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlDecode(s),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!valid) return null;

  const now = Math.floor(Date.now() / 1000);
  const skew = 60;
  if (typeof payload.exp !== "number" || payload.exp + skew < now) return null;
  if (typeof payload.nbf === "number" && payload.nbf - skew > now) return null;
  if (payload.iss !== `https://${team}`) return null;
  const audClaim = payload.aud;
  const auds = Array.isArray(audClaim) ? audClaim : [audClaim];
  if (!auds.includes(aud)) return null;

  return { email: typeof payload.email === "string" ? payload.email : null };
}

export async function checkAccess(request: Request, env: Env): Promise<AccessResult> {
  const host = new URL(request.url).hostname;
  if (env.ADMIN_DEV_BYPASS === "1" && isLocalHost(host)) {
    return { ok: true, email: "local-dev" };
  }

  const team = env.ACCESS_TEAM_DOMAIN ? normaliseTeam(env.ACCESS_TEAM_DOMAIN) : "";
  const aud = env.ACCESS_AUD?.trim() ?? "";
  if (!team || !aud) {
    // Fail closed: without configuration nothing can be verified.
    return { ok: false, status: 503, error: "access_not_configured" };
  }

  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return { ok: false, status: 401, error: "unauthorized" };

  try {
    const claims = await verifyJwt(token, team, aud);
    if (!claims) return { ok: false, status: 403, error: "forbidden" };
    return { ok: true, email: claims.email };
  } catch (err) {
    console.error("access verification error", err);
    return { ok: false, status: 503, error: "access_unavailable" };
  }
}
