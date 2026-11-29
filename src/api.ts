/**
 * Same-origin JSON calls. Every call fails soft: the game is fully playable with no backend.
 * session_id lives in memory + sessionStorage only. No cookies, no fingerprinting.
 */
import { lang } from './i18n';

function uuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

let sessionId = '';
export function session(): string {
  if (sessionId) return sessionId;
  try {
    sessionId = sessionStorage.getItem('damlaya.sid') || '';
  } catch {
    /* ignore */
  }
  if (!sessionId) {
    sessionId = uuid();
    try {
      sessionStorage.setItem('damlaya.sid', sessionId);
    } catch {
      /* ignore */
    }
  }
  return sessionId;
}

export type ApiResult = { ok: boolean; error?: string; [k: string]: unknown } | null;

/** Returns parsed JSON, or null when the backend is unreachable / not JSON. Never throws. */
export async function post(path: string, body: Record<string, unknown>, timeoutMs = 8000): Promise<ApiResult> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : 0;
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: session(), lang: lang().code, ...body }),
      credentials: 'same-origin',
      keepalive: true,
      signal: ctrl?.signal,
    });
    const type = res.headers.get('content-type') || '';
    if (!type.includes('application/json')) return null;
    return (await res.json()) as ApiResult;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function sendEvent(type: 'start' | 'finish', extra: { caught_count?: number; caught_ids?: string[] } = {}): void {
  void post('/api/event', { type, ...extra });
}

export function sendPledge(item: 'flight' | 'hotel' | 'tour' | 'gift', selected: boolean): void {
  void post('/api/pledge', { item, selected });
}

export function sendInterest(kind: 'hunt' | 'private_tour' | 'bursa_tour'): void {
  void post('/api/interest', { kind });
}
