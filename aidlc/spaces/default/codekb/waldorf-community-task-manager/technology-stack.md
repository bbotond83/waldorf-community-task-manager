# Technology Stack

## Languages and Runtime

| Item | Version | Use |
|---|---|---|
| TypeScript | 5.9.3 (strict, ES2024) | Application, scripts, tests |
| SQL / PL/pgSQL | n/a | Business rules and schema |
| CSS | n/a | One hand-written stylesheet |
| Node.js / npm | 24.x / 11.x | Enforced by a toolchain check |

## Application

| Technology | Version |
|---|---|
| Next.js (App Router) | 16.4.6 |
| React and React DOM | 19.2.8 |
| @supabase/supabase-js | 2.117.3 |
| @next/env | 16.4.6 |
| nodemailer | 10.2.1 |
| zod | 4.6.7 |

## Data Platform

Supabase local stack (CLI 2.120.0) in Docker; `supabase/config.toml` sets Postgres major version 17. The disposable role-migration check uses PostgreSQL 18 tools. No hosted target is linked.

## Testing and Quality Tools

| Tool | Version |
|---|---|
| node:test | with Node 24 |
| Vitest with Istanbul coverage | 4.1.12 |
| Playwright and @axe-core/playwright | 1.62.1 and 4.13.0 |
| ESLint | 9.39.5 locked (declared `latest`) |
| eslint-config-next / typescript-eslint | 16.3.8 / 8.67.0 |
| Prettier | 3.9.6 locked (declared `latest`) |
| Stylelint and standard config | 18.0.0 and 41.0.0 |
| jsdom | 30.0.1 locked (declared `latest`) |
| pg | 8.23.1 |
| xlsx (SheetJS) | 0.20.3 from the vendor's download address |
| libfaketime (moved-clock runs only, not downloaded by the command) | 0.9.10-2.1 arm64, checked by SHA256 |

## CI

GitHub Actions with actions pinned to commit hashes.
