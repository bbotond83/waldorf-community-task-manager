# Technology Stack

## Languages and Runtime

- TypeScript ^5.9.0 (ES modules); SQL and PL/pgSQL; CSS
- Node.js 24.x (`.nvmrc` holds 24), npm 11.x
- Scripts and `node --test` files run with `--experimental-strip-types`

## Frameworks and Libraries

| Name | Version | Purpose |
|---|---|---|
| next, @next/env | 16.4.6 | Web framework |
| react, react-dom | 19.2.8 | UI |
| @supabase/supabase-js | 2.117.3 | Data API and sign-in client |
| zod | 4.6.7 | Validation |
| nodemailer | 10.2.1 | E-mail |

## Data and Infrastructure

- Supabase CLI 2.120.0 local stack in Docker; Postgres major 17 (supabase/config.toml)
- CI also installs PostgreSQL 18 tools for a disposable role-migration check
- Local ports 54320 to 54325; app on 127.0.0.1:3000
- GitHub Actions on ubuntu-latest

## Development and Test Tools

| Name | Version |
|---|---|
| vitest, @vitest/coverage-istanbul, @vitest/coverage-v8 | 4.1.12 |
| @playwright/test | 1.62.1 |
| @axe-core/playwright | 4.13.0 |
| stylelint, stylelint-config-standard | 18.0.0, 41.0.0 |
| eslint-config-next | 16.3.8 |
| pg | 8.23.1 |
| xlsx (SheetJS CDN tarball) | 0.20.3 |
| eslint, prettier, jsdom, @testing-library/*, @types/react, @types/react-dom | `latest` (fixed by the lockfile) |

How these are used as quality gates is in `code-quality-assessment.md`.

The focused scan for intent `qa-defect-fixes` found no stack change; versions above were not re-read.
