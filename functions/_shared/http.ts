/** Small HTTP helpers shared by all API endpoints. */

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly headers: Record<string, string> = {},
  ) {
    super(code);
  }
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

export const ok = (extra: Record<string, unknown> = {}): Response => json({ ok: true, ...extra });

export const fail = (status: number, error: string, headers: Record<string, string> = {}): Response =>
  json({ ok: false, error }, status, headers);

export function requireMethod(request: Request, ...methods: string[]): void {
  if (!methods.includes(request.method)) {
    throw new HttpError(405, "method_not_allowed", { allow: methods.join(", ") });
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname) || hostname.endsWith(".localhost");
}

/**
 * Same-origin guard for state-changing requests. Browsers always send Origin on
 * POST; a cross-site page cannot forge it. A missing Origin (curl, server-to-server)
 * is allowed through because those clients could set any header anyway, and the
 * JSON content-type requirement already forces a CORS preflight for browsers.
 * During local development the Vite dev server (other port) is accepted.
 */
export function checkOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const self = new URL(request.url);
  if (origin === self.origin) return;
  try {
    const o = new URL(origin);
    if (isLocalHost(o.hostname) && isLocalHost(self.hostname)) return;
  } catch {
    /* fall through */
  }
  throw new HttpError(403, "forbidden_origin");
}

/** Reads a JSON object body with a hard size limit and content-type check. */
export async function readJsonObject(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const ct = (request.headers.get("content-type") ?? "").toLowerCase();
  if (!ct.startsWith("application/json")) throw new HttpError(415, "unsupported_media_type");

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, "payload_too_large");

  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new HttpError(413, "payload_too_large");

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(buf));
  } catch {
    throw new HttpError(400, "invalid_json");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "invalid_json");
  }
  return parsed as Record<string, unknown>;
}

export const nowIso = (): string => new Date().toISOString();
export const nowSec = (): number => Math.floor(Date.now() / 1000);
