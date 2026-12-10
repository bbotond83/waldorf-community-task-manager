# Technology Stack

## Languages and Runtime

- TypeScript ^5.9.0 (ES modules, strict), SQL and PL/pgSQL, CSS (one hand-written stylesheet, app/globals.css)
- Node.js 24.x (`.nvmrc`, `engines`), npm 11.x; scripts and `node --test` files run with `--experimental-strip-types`

## Frameworks and Libraries

| Name | Version | Purpose |
|---|---|---|
| next, @next/env | 16.4.6 | Web framework (App Router, proxy.ts, server actions) |
| react, react-dom | 19.2.8 | UI |
| @supabase/supabase-js | 2.117.3 | Data API client |
| zod | 4.6.7 | Validation |
| nodemailer | 10.2.1 | E-mail |

The sign-in service is called over plain `fetch` (src/identity/service.ts), not through supabase-js.

## Data and Infrastructure

- Supabase CLI 2.120.0 local stack in Docker; Postgres 17 (supabase/config.toml); API schemas `public` and `worker_1` to `worker_4`; PostgREST `max_rows = 1000`; sign-ups off
- Sign-in service settings (config.toml `[auth]`): JWT expiry 3600 s, refresh-token rotation on (reuse interval 10 s), minimum password length 8, `password_requirements = "letters_digits"`, session inactivity timeout 720 h, `[auth.rate_limit]` 30 per window for e-mail sent, token refresh, sign-in and token verification, `[auth.hook.password_verification_attempt]` enabled to `pg-functions://postgres/public/password_verification_hook`
- Local ports 54320 to 54325 (mail catcher 54324, SMTP 54325); app on 127.0.0.1:3000; independent QA stack: app 3200, API 55321, mail catcher 55324, SMTP 55325
- GitHub Actions on ubuntu-latest; CI also installs PostgreSQL 18 tools for a disposable role-migration check

## Development and Test Tools

| Name | Version |
|---|---|
| vitest, @vitest/coverage-istanbul, @vitest/coverage-v8 | 4.1.12 |
| @playwright/test, @axe-core/playwright | 1.62.1, 4.13.0 |
| stylelint, stylelint-config-standard | 18.0.0, 41.0.0 |
| eslint-config-next, pg, supabase | 16.3.8, 8.23.1, 2.120.0 |
| xlsx (SheetJS CDN tarball) | 0.20.3 |
| eslint, prettier, jsdom, @testing-library/*, @types/react, @types/react-dom | `latest` (fixed by the lockfile) |

## Timeouts

- Sign-in service client and admin client: 8 s (`SERVICE_TIMEOUT_MS`).
- playwright.independent.config.ts: `timeout: 30_000` per test, `retries: 0`, `workers: 1`; playwright.config.ts: default 30 s, `retries: 2` on CI, `workers: 1`.
- Timed-run mail pass: batches of 10, at most 50 per pass, no new batch after 2 minutes.

How the tools act as quality gates is in `code-quality-assessment.md`.
