# Security Design: free hosting

## Sources

- NFR requirements: `construction/nfr-requirements/security-requirements.md` (NFR2, NFR3 and review findings R-01 to R-06 accepted for design), `tech-stack-decisions.md`, `performance-requirements.md`, `scalability-requirements.md`, `reliability-requirements.md`, `observability-requirements.md`
- Owner answers: `construction/nfr-design/nfr-design-questions.md` (Q1 Vercel request logs stated in the notice)
- Code read: `src/runtime/config.ts` (the public key is a server setting, not `NEXT_PUBLIC_`), `src/identity/service.ts` (sign-in calls `/token?grant_type=password` from the server), `next.config.ts`, `proxy.ts`, `scripts/timed-run.ts`
- Components: `construction/nfr-design/logical-components.md`

## Defence in depth

| Layer | Control | Requirement |
|---|---|---|
| Release path | Owner approval, `main` only, one deploy at a time | NFR2.4, NFR2.9 |
| Secrets | One copy per consumer, never in code, logs or bundles | NFR2.1, NFR2.6, NFR2.8 |
| Sign-in | Server-only key, app lockout, Supabase limits, sign-ups off | NFR2.10, NFR2.11 |
| Sessions | Signed cookie with 30-day last-use limit | NFR2.12 |
| Data | Row-level security, grants and named functions from migrations only | NFR2.3 |
| Browser | Existing headers and per-request content security policy, `noindex` | NFR2.14, NFR2.15 |
| Supply chain | Pinned actions and dependencies, blocking scans | NFR2.5, NFR2.13 |
| Privacy | Scrubbed error reports, counts-only logs, EU storage where offered | NFR3.1 to NFR3.6 |

## Secret placement (R-01, R-03)

Each credential has one copy per consumer that needs it, so a leak in one place exposes only that consumer's credentials (NFR2.6, as reworded by finding R-01).

| Credential | Vercel Production | `hosted-release` | `hosted-scheduled` | Provider dashboard | Uptime check |
|---|---|---|---|---|---|
| `APP_SESSION_SECRET` | yes | no | no | no | no |
| `SUPABASE_URL` (not secret, kept as a variable) | yes | yes | yes | no | no |
| Sign-in public key (`SUPABASE_ANON_KEY`, handled as a secret) | yes | no | no | no | no |
| Service key (`SUPABASE_SERVICE_ROLE_KEY`) | yes, required (sign-in, session check, invitations, password reset) | no | yes | no | no |
| Database login through the pooler (`DATABASE_URL` with password) | no | yes | no | no | no |
| SMTP login (Gmail app password) | yes, for app-sent mail | no | yes | yes, in Supabase's SMTP settings for password-reset mail | no |
| Vercel token (`VERCEL_TOKEN`), plus project and team ids as variables | no | yes | no | no | no |
| Sentry upload token (`SENTRY_AUTH_TOKEN`) | no | yes | no | no | no |
| Sentry address (`SENTRY_DSN`, not secret) | yes | yes (build) | no | no | no |
| Smoke account login (invented account) | no | yes | no | no | no |
| Lockout-test account login (a second invented account, used only by the lockout step) | no | yes | no | no | no |
| Privacy contact address (not secret) | yes | no | no | no | no |
| `APP_PUBLIC_URL` (variable) | yes | yes (smoke check address) | yes | no | yes (readiness address) |
| `SMTP_HOST`, `SMTP_PORT` (587) (variables) | yes | no | yes | yes, in Supabase's SMTP settings | no |
| Sender address `SMTP_FROM` (the owner's mailbox, handled as a secret so the public log never shows it) | yes | no | yes (secret) | yes, in Supabase's SMTP settings | no |
| SMTP login user name `SMTP_USER` (an account address, handled as a secret) | yes | no | yes (secret) | yes | no |
| Database certificate authority `DATABASE_CA_CERT` (public, variable) | no | yes | no | no | no |
| `DATABASE_SCHEMA` (variable, `public`) | no | no | yes | no | no |

The table lists every value each consumer reads, secrets and plain variables alike, so it doubles as the setup and rotation checklist.

**Where the app is built:** on Vercel. The release runs `vercel deploy --prod` from the checked-out commit, and Vercel builds it with its own Production values. The release job therefore never holds the app's runtime secrets on the runner. It does hold `VERCEL_TOKEN`, and that token can read and change every Production value in the Vercel project. A leak of `hosted-release` therefore exposes the app's runtime secrets as well as the database login. The token's expiry date, its limit to the owner's own account, the owner-only approval and the `main`-only trigger checks below are the controls on that.

Rules:

- No repository-level secrets. Every secret lives in one of the two GitHub environments or with its provider (NFR2.6).
- The Vercel token is created with an expiry date at the planned end of the test phase and limited to the owner's own account scope (NFR2.7).
- Every secret in the table has a rotation section in the runbook: where it is created, every place its copy lives, and how to confirm the new copy works (NFR2.7, R-03).
- Hosted values are set in Vercel only for Production; Preview and Development have none, and Vercel's git deploys and previews are off (NFR2.8).
- Workflow logs mask secrets; scripts print counts and step results only (NFR2.1, NFR3.1).

## GitHub environments and workflows (R-04)

| Setting | `hosted-release` | `hosted-scheduled` |
|---|---|---|
| Required reviewers | The owner only (NFR2.4) | None |
| Prevent self-review | Off, because the owner both starts (by merging) and approves the release | Not applicable |
| Deployment branches | `main` only (R-04) | `main` only |
| Used by | Release workflow (LC5) | Timed-run workflows (LC6) |

- Triggers: the release runs on `workflow_run` of `Validate` succeeding on `main`, or by hand on `main`; timed runs on schedule or by hand; the uptime check on schedule or by hand. None runs on `pull_request` or `pull_request_target` (NFR2.9).
- Release trigger checks (R-02 of this review). The repository is public, and a `workflow_run` event from a fork's pull request carries the fork's branch name. A fork branch called `main` could therefore look like a run on `main`. The release job proceeds only when all of these hold:
  - the triggering run's conclusion is `success`;
  - its event is `push`;
  - its source repository (`head_repository.full_name`) is this repository;
  - its branch is `main`.

  For a run started by hand, the ref must be `refs/heads/main`. The job then checks out exactly the validated commit (`head_sha`), and refuses unless that commit is reachable from `origin/main`. A unit test reads the release workflow file and fails if any of these conditions is missing.
- Permissions: workflow default `contents: read`; no job gets write permissions to the repository; the Vercel token, not GitHub permissions, carries deploy rights (NFR2.13).
- Every action is pinned to a full commit SHA; the Vercel CLI and the Sentry SDK are pinned to exact versions and added to `tests/unit/dependency-pins.test.ts` (NFR2.13).
- `Validate` keeps secret scanning, SAST and dependency scanning blocking (NFR2.5).

## Sign-in protection (R-02)

The review asked whether password guessing could skip the app's lockout by calling the hosted sign-in service directly. The code shows the app calls `/token?grant_type=password` only from the server, and the public key is a server setting (`SUPABASE_ANON_KEY`, validated in `src/runtime/config.ts`, never prefixed `NEXT_PUBLIC_`). The design keeps it that way:

1. The public key is treated as a secret: stored only in Vercel Production, never in the client bundle, logs or repository. Without it, the sign-in service refuses direct calls, so guessing has to go through the app and meets the lockout (NFR2.10).
2. Two checks keep the keys out of the browser (NFR2.2):
   - A unit test asserts that no client-visible setting (`NEXT_PUBLIC_*`) names a Supabase key.
   - `Validate` builds the app on every pull request with placeholder settings. The placeholder for each Supabase key is a unique marker string. A check then scans the built browser files (`.next/static`) for the markers, and for anything shaped like a Supabase key (a JWT starting `eyJ`, or the `sb_publishable_` and `sb_secret_` prefixes), and fails the pull request on a match.

   Because Vercel builds the same code with the real values, a leak would already show up in the `Validate` build, before any release. The release job holds no key values and does not scan.
3. The hosted sign-in settings copy `supabase/config.toml`: sign-ups off, password rule, refresh-token rotation, and the same per-window limits for sign-in, token refresh, token verification and e-mails sent (30 per window) (NFR2.11). These remain the second line if the key ever leaks.
4. The password-verification hook stays off on the hosted project; the app owns the lockout (NFR2.10).
5. The hosted smoke check proves a direct password attempt without the key is refused, and a sixth wrong password through the app within 15 minutes is refused with the lockout message (NFR2.10). The lockout step uses its own invented account, never the main smoke account, and runs as the last smoke step. The sign-in and page-speed steps therefore never meet a locked account, and repeated releases cannot keep locking the main smoke account.
6. If the new Supabase project offers only its newer key kinds (a publishable key and a secret key), the publishable key takes the place of the public key and is handled the same way, as a secret; the secret key takes the place of the service key.

## Sessions (NFR2.12)

- The signed session cookie (`APP_SESSION_SECRET`) carries the time of last use. The server refreshes it at most once an hour of use, and refuses a session whose last use is more than 30 days old.
- On refusal, the server ends the sign-in service session too (sign-out call with the stored refresh token) and clears the cookie, so the person sees the normal sign-in screen (FR5.3).
- A sign-in service refresh token left behind cannot be used from outside, because direct calls need the server-only key.
- The same code runs locally and hosted (FR5.4). Storing the last-use time in the database was rejected: it would add a table, rules and the fixed must-have tests for little gain.

## Browser protections (NFR2.14, NFR2.15)

- The existing headers in `next.config.ts` and the nonce-based content security policy in `proxy.ts` apply unchanged. `connect-src` stays `'self'` because browser error reports go through the app's own route.
- A `noindex, nofollow` signal is sent as an `X-Robots-Tag` header and as page metadata on every page.
- Vercel serves the `.vercel.app` address over HTTPS only.

## Error-report route (R-05)

A same-site route of the app (for example `/api/error-report`) passes browser error reports to Sentry.

| Rule | Design |
|---|---|
| Destination | The route forwards only to the Sentry ingest address built from the app's own `SENTRY_DSN` setting, never to an address taken from the request. A report whose envelope names another project is refused. |
| Size | The body is read through a stream that stops at 64 KB. A request with a declared length over 64 KB is refused without reading. A body without a declared length (chunked) is read only up to the cap. A body that passes 64 KB is refused, and the rest is discarded. Tests cover a declared oversize request, a chunked oversize request and a normal report. |
| Method | `POST` only. |
| Signed-out visitors | Allowed, so errors on the sign-in and privacy pages are reported; the route is excluded from the sign-in redirect in `proxy.ts`. |
| Abuse | Sentry's per-key rate limit is set on the project (for example 100 reports an hour); beyond that, reports are dropped, which is accepted (NFR1.4). |
| Failure | Any forwarding failure returns a plain error to the browser SDK, which drops the report silently (NFR4.14). |

## Privacy controls (NFR3, R-06)

- **Scrubbing before send (NFR3.4):** personal data sending is off in the SDK; a scrub step removes cookies, request headers other than the user agent, request bodies, query strings and user fields, and replaces anything shaped like an e-mail address in error messages, exception values and breadcrumbs with `[email]`. IP storage is off in the Sentry project. Session replay and tracing are off.
- **Names and form contents in error messages:** the scrub step cannot recognise a name by its shape, so for server-side errors it replaces the error message with the error's type and code (for example `PostgrestError 23505`). It keeps the stack trace (files and line numbers), which holds no tester data. Browser errors keep their message, because browser code builds messages from code text, not from data, but get the same e-mail replacement.
- **Residual risk (recorded):** a browser error whose message includes a value from the page, such as a name, could still reach Sentry. This is accepted for the test phase because the hosted site holds invented data only (NFR3.1). The owner checks new issues by their Sentry e-mail and deletes any that hold a name.
- **Scrub test:** a unit test feeds the scrub step a server error and a browser error. Their messages and requests carry an e-mail address, an invented name and a cookie. The test checks that no e-mail address or cookie survives either error, and that the name does not survive the server error (R-06, and R-03 of this review).
- **Storage locations for the privacy notice (NFR3.2, owner answer Q1):**

| Service | What it holds | Where |
|---|---|---|
| Supabase | Database, tester accounts, sign-in events | Frankfurt, EU |
| Sentry | Scrubbed error reports | EU region |
| Gmail | Tester e-mail addresses, sent notices | Stated in the notice after it is checked at account setup |
| Vercel | Short request logs with IP addresses | May be kept outside the EU, under Vercel's data protection terms |
| GitHub | Run logs with counts only, no personal data | Not applicable |

- **Logs (NFR3.1, NFR3.6):** workflow scripts write counts and step results only; GitHub keeps them 90 days.
- **End of test (NFR3.3):** the runbook deletes the Supabase project data, the Gmail app password, the Sentry project and the Vercel deployments, in that order.

## Data integrity (NFR2.3)

- Schema, row-level security, grants and named functions reach the hosted database only through the release workflow's migration step. The applied-migration record stores each file's SHA-256 checksum, and a changed applied file stops the release.
- After each release, the smoke check reads the latest applied migration through a named read-only function and compares it with the newest file in the repository.
