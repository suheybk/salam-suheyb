# Deploying Damlaya Damlaya (salam.suheybk.com)

Static site (Vite → `dist/`) + Cloudflare Pages Functions (`functions/`) + D1 (`salam-db`).
Nothing here has been run against Cloudflare yet; follow the steps in order.
Commands assume you are in the project folder and logged in with `npx wrangler login`.

## 0. Tools

```sh
npm install -D wrangler @cloudflare/workers-types
```

Type-check the functions: `npx tsc -p functions/tsconfig.json`.

## 1. Create the D1 database

```sh
npx wrangler d1 create salam-db
```

Copy the printed `database_id` into `wrangler.toml`, replacing the placeholder
`00000000-0000-0000-0000-000000000000`.

## 2. Apply the schema

```sh
npx wrangler d1 execute salam-db --remote --file=./schema.sql
```

The schema is idempotent (`IF NOT EXISTS`), so running it again is safe.

## 3. Create the Pages project and connect GitHub

Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → repo `suheybk/…`.

- Production branch: `main`
- Build command: `npm run build`
- Build output directory: `dist` (also set in `wrangler.toml`)
- Project name: `salam-suheyb` (must match `name` in `wrangler.toml`)

Because `wrangler.toml` exists, Pages reads the D1 binding (`DB`) and the plain
`[vars]` from it. Secrets are added separately (next step).

## 4. Secrets (never commit these)

Set each one for **Production** (and Preview if you want previews to work), either in
Pages → Settings → Variables and Secrets (type **Secret**) or from the terminal:

```sh
npx wrangler pages secret put TURNSTILE_SECRET   --project-name salam-suheyb
npx wrangler pages secret put RATE_LIMIT_SECRET  --project-name salam-suheyb
npx wrangler pages secret put RESEND_API_KEY     --project-name salam-suheyb
npx wrangler pages secret put NOTIFY_FROM        --project-name salam-suheyb
npx wrangler pages secret put ACCESS_TEAM_DOMAIN --project-name salam-suheyb
npx wrangler pages secret put ACCESS_AUD         --project-name salam-suheyb
```

| Name | Required | What it is |
| --- | --- | --- |
| `TURNSTILE_SECRET` | **yes** | Turnstile secret key (step 5). **If unset, the contact form skips bot verification** – this exists only so local dev works. |
| `RATE_LIMIT_SECRET` | **yes** | Any long random string (≥ 16 chars), e.g. `openssl rand -hex 32`. Keys the HMAC used for rate-limit buckets. If unset a per-isolate random key is used and limits become much weaker. |
| `RESEND_API_KEY` | for e-mail | Resend API key (step 7). Unset → no notification e-mail, everything else works. |
| `NOTIFY_FROM` | for e-mail | Verified sender, e.g. `Damlaya Damlaya <bildirim@suheybk.com>`. Unset → no e-mail. |
| `NOTIFY_TO` | no | Plain var in `wrangler.toml`; defaults to `selam@suheybk.com`. |
| `ACCESS_TEAM_DOMAIN` | **yes** for /admin | e.g. `suheyb.cloudflareaccess.com` (step 6). |
| `ACCESS_AUD` | **yes** for /admin | Access application "Application Audience (AUD) Tag" (step 6). |

After changing secrets, redeploy (push a commit or "Retry deployment").

The Turnstile **site key** is public and is used by the frontend, not by these functions.

## 5. Turnstile

Dashboard → Turnstile → Add widget:
- Hostnames: `salam.suheybk.com` (add `salam-suheyb.pages.dev` if you test there; `localhost` for dev)
- Mode: Managed
- Copy the **site key** into the frontend config and the **secret key** into `TURNSTILE_SECRET`.

`public/_headers` already allows `https://challenges.cloudflare.com` for scripts and frames.

## 6. Protect /admin with Cloudflare Access

Zero Trust dashboard → Access → Applications → Add → Self-hosted:
- Application domain: `salam.suheybk.com`, paths **`admin`** and **`api/admin`**
  (add both as separate destinations; also add `salam-suheyb.pages.dev` with the same two paths).
- Policy: Allow → Emails → `selam@suheybk.com` (and anyone else who should see the data).
- Identity: One-time PIN is fine.
- After saving, open the application → Overview → copy **Application Audience (AUD) Tag** into
  `ACCESS_AUD`; your team domain (Settings → Custom Pages, `<team>.cloudflareaccess.com`) into
  `ACCESS_TEAM_DOMAIN`.
- Optional: Pages project → Settings → General → "Enable access policy" for preview deployments.

Defence in depth: every `/api/admin/*` request also verifies the `Cf-Access-Jwt-Assertion`
JWT (signature, `aud`, `iss`, expiry). Without a valid token the API answers 401/403, and
if `ACCESS_TEAM_DOMAIN`/`ACCESS_AUD` are missing it answers 503 – it never fails open.

The thank-you e-mail is sent by hand: each contact with an e-mail and consent has an
"E-posta yaz" button on `/admin/` that opens a pre-filled `mailto:` draft.

## 7. Notification e-mail (Resend)

Pages Functions cannot use Cloudflare's `send_email` binding and the old free MailChannels
integration has ended, so notifications go through Resend's HTTPS API (free tier: 100/day).

1. Create a Resend account and add the domain `suheybk.com` (or a subdomain such as
   `mail.suheybk.com`). Add the SPF/DKIM DNS records Resend shows in the Cloudflare DNS
   of suheybk.com and wait for "Verified".
2. Create an API key with "Sending access" only → `RESEND_API_KEY`.
3. `NOTIFY_FROM` = an address on the verified domain, e.g. `Damlaya Damlaya <bildirim@suheybk.com>`.

Each new contact sends a plain-text e-mail to `NOTIFY_TO` with the contact details, linked
pledges/interests, and `reply_to` set to the visitor's e-mail. A resubmission from the same
session updates the row and sends an "updated" e-mail. Sending happens after the response
(`waitUntil`), so a Resend failure never breaks the form; errors appear in the Functions logs.

## 8. Custom domain

Pages project → Custom domains → `salam.suheybk.com`. If suheybk.com's DNS is on Cloudflare
the CNAME is created automatically; HTTPS is issued automatically.

## 9. Web Analytics (optional)

Cloudflare Web Analytics is cookieless, but its beacon is a third-party script. The CSP in
`public/_headers` allows only Turnstile, so if you enable Web Analytics add
`https://static.cloudflareinsights.com` to `script-src` and `https://cloudflareinsights.com`
to `connect-src`, otherwise the beacon is blocked (the site still works).

## Local development

Create a git-ignored `.dev.vars` in the project folder:

```
ADMIN_DEV_BYPASS=1
RATE_LIMIT_SECRET=local-dev-secret-change-me
# TURNSTILE_SECRET=1x0000000000000000000000000000000AA   # Cloudflare's always-pass test key
```

```sh
npx wrangler d1 execute salam-db --local --file=./schema.sql
npm run build
npx wrangler pages dev dist
```

- Without `TURNSTILE_SECRET` the contact form **skips Turnstile verification** (console warning).
- `ADMIN_DEV_BYPASS=1` opens `/api/admin/*` without Access, but **only when the host is
  `localhost`/`127.0.0.1`**; it has no effect on a deployed site. Never set it in Pages.
- With the Vite dev server, proxy `/api` to `http://127.0.0.1:8788` (wrangler's default port);
  the same-origin check accepts localhost on any port.

## API reference (for the frontend)

All endpoints: `POST`, `Content-Type: application/json`, same origin. Response
`{ok:true}` or `{ok:false, error}`.

| Endpoint | Body | Limit / 10 min / IP |
| --- | --- | --- |
| `/api/event` | `{session_id, type:"start"\|"finish", lang, caught_count?, caught_ids?}` | 300 |
| `/api/pledge` | `{session_id, item:"flight"\|"hotel"\|"tour"\|"gift", selected:boolean, lang}` | 300 |
| `/api/interest` | `{session_id, kind:"hunt"\|"private_tour"\|"bursa_tour", lang}` | 150 |
| `/api/contact` | `{session_id, name?, city?, phone?, email?, instagram?, lang, caught_count, caught_ids, consent:true, turnstile_token, website}` | 30 |

- `session_id`: 8–64 chars of `A-Z a-z 0-9 _ -` (e.g. `crypto.randomUUID()`), kept in memory /
  `sessionStorage` for the visit only.
- `lang`: language code like `tr`, `en`, `ar`, `pt-BR`.
- Drop ids: `^[a-z0-9][a-z0-9_-]{0,63}$`, at most 300.
- Limits: name/city 80 chars, phone 6–15 digits (`+ ( ) . - /` and spaces allowed),
  e-mail 254, Instagram `@handle`, `handle` or profile URL.
- Error codes: `invalid_json` 400, `invalid_<field>` 400, `missing_contact` 400,
  `consent_required` 400, `turnstile_failed` 403, `forbidden_origin` 403,
  `method_not_allowed` 405, `payload_too_large` 413, `unsupported_media_type` 415,
  `rate_limited` 429 (with `Retry-After`), `server_error` 500.
- Honeypot `website` non-empty → `{ok:true}`, nothing stored.
- Repeated `start`/`finish` for the same session are ignored (`{ok:true, duplicate:true}`).

Admin (Access-protected, `GET`): `/api/admin/data`, `/api/admin/export?type=contacts|pledges|interests|drops|counters`.
