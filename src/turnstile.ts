/** Cloudflare Turnstile, loaded only when the form is shown and a site key is configured. */
interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  reset(id?: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || '';
let loading: Promise<void> | null = null;

export function turnstileEnabled(): boolean {
  return SITE_KEY.length > 0;
}

function load(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        loading = null;
        reject(new Error('turnstile'));
      };
      document.head.append(s);
    });
  }
  return loading;
}

/** Renders the widget; returns a reset function. */
export function mountTurnstile(el: HTMLElement, language: string, onToken: (token: string) => void): () => void {
  let id: string | undefined;
  load()
    .then(() => {
      if (!window.turnstile || !el.isConnected) return;
      id = window.turnstile.render(el, {
        sitekey: SITE_KEY,
        language,
        theme: 'light',
        callback: (tok: string) => onToken(tok),
        'expired-callback': () => onToken(''),
        'error-callback': () => onToken(''),
      });
    })
    .catch(() => {
      /* widget unavailable: the backend will answer turnstile_failed and we show a message */
    });
  return () => {
    try {
      if (id) window.turnstile?.reset(id);
    } catch {
      /* ignore */
    }
  };
}
