# Component Inventory

## Coverage Note

Built from the full rescan of 2026-12-09 at commit 7646f32 (intent 261209-app-side-lockout). Depth per component is given in each entry: "Read" means files opened and understood; "Structure" means file lists, names and targeted search only. Full detail is in `reverse-engineering-timestamp.md`.

## Application Components

### Web Delivery
app/ (259 files): routes for the parent, coordinator, teacher and sign-in areas, 21 server-action files, Hungarian copy, globals.css, and proxy.ts (nonce content security policy, session cookie renewal). Uses facades, data ports, identity and runtime. Read: proxy.ts, app/bejelentkezes/actions.ts, app/teacher/_lib/paging.ts, app/teacher/schedule/page.tsx (head). Structure: the rest.

### Application Facades
src/application/ (67 files): `FacadePipeline` (authorize, validate, invoke, project), 16 facades, result mapping, idempotency, approval urgency, formatting. Imports Access Policy. Structure only in this run.

### Data Ports
src/data/ (51 files): one port per area over `DataGateway.call` (a named database function) or table reads, error mapping, shared texts, session reading. Read: session.ts (head). Structure: the rest.

### Access Policy
src/access/ (17 files): current roles (parent, group_admin, kindergarten_teacher, super_admin), scopes, grants, access service, adapters. Structure only in this run.

### Identity
src/identity/ (36 files, 5,979 lines incl. tests). Depends on application results, the runtime database client and the admin client; imported by proxy.ts, app server actions and scripts/timed-run.ts (mail and admin client). Read in full or in the relevant parts:
- Sign-In Service Client (service.ts): password sign-in, refresh, sign-out, recovery, verify, update password; four outcomes.
- Sign-In (sign-in.ts): `signIn` runs input check, app-side lockout check, service call, record or clear, active-session check, hourly housekeeping; `validateSignInForm`.
- Password Reset (reset.ts): same answer for every address, deferred send, one-time link exchanged on POST, new password, attempts cleared, other sessions ended.
- Account Changes (account-changes.ts): `verifyCurrentPassword` (lockout check, password check through the service, record, throwaway session closed), `changePassword`, e-mail change.
- Admin Access (admin-client.ts, admin-runtime.ts): user management and the 22 allow-listed functions; key read from the environment or the git-ignored `.env.service.local` (not opened).
- Sessions and Cookies (session.ts, refresh.ts, cookies.ts): tokens in httpOnly cookies, refresh margin 60 s.
- Security Events (events.ts): one JSON line per event with keyed hashes.
- Crypto and Password Rule (crypto.ts, password.ts): HMAC-keyed hashes for the address and the account, token hashing, 8 to 72 character rule with a letter and a digit.
Structure: invitations.ts, accounts.ts (head read), erasures.ts, mail.ts, form-state.ts, copy.ts (head read).

### Runtime Composition
src/runtime/ (30 files): configuration validation, database client and redaction, composition, production services (per-request facades on a client acting as the signed-in person), shared screens. Structure only in this run.

### Notice Delivery and Timed Run
scripts/timed-run.ts (+ test), and in M050 the `email_deliveries` table, its due index, `notice_email_claim`, `notice_email_sweep`, `notice_email_record`, `email_delivery_record`, and the producer `notice_send`. src/data/notifications.ts reads the parent's notice list and the super admin's delivery problems. Structure only in this run.

### Teacher Schedule
app/teacher/ (29 files), `TeacherApplicationFacade.getSchedule` and `getScheduleEntry`, `DatabaseTeacherPort` over `schedule_get` (M073, unpaged), and the page-level paging in `app/teacher/_lib/paging.ts` (page size 50) with `SchedulePager.tsx`. Read: paging.ts, page.tsx (head). Structure: the rest.

## Database Components

### Database Domain Functions
supabase/migrations/ (79 files, 44,410 lines, 539 distinct functions in 787 definitions, 90 tables). Areas: access and roles, audit, idempotency, identity (M014 to M023, M033), directory, coordination, kernel sign-up and swaps, schedule, lifecycle, notifications, import, community foundation, rotas and weekend picks, working groups, events, library, swaps and duty changes, recurring duties, checklists, animal care, to-do, removal and anonymisation, spreadsheet load, fingerprint, sign-in erasure, restore re-invite, QA-36 fixes. Read: M016, M020, M019 (privilege part), the `sign_in_attempts` table in M014. Structure: the rest.

### Sign-in Lockout Database Objects
`sign_in_attempts` table (M014), `identity_sign_in_locked`, `sign_in_lockout_check`, `sign_in_attempt_record`, `sign_in_attempt_clear` (M016), `password_verification_hook` (M020), the hook registration in supabase/config.toml, the purge of old attempts inside `identity_housekeeping`. Read in full.

## Tooling Components

### Database Tooling
scripts/db/ (25 files): stack start and stop, migrate and runner, seed (small: 6 families; large: 30 families), reset, worker schemas, local guard, shuffled and moved-clock runs. Structure only; the hook is named in the shuffled list (line 27) and the moved-clock exclusion list (lines 38-39, 175-177).

### Spreadsheet Load Script
scripts/spreadsheet-load/ (32 files): silent shell, workbook reading, file gate, layout check, planners, loader, report. Structure only.

### Verification Pipeline
scripts/verification/ and .github/workflows/ci.yml, independent-qa.yml: step list, parts (`checks`, `database-shuffled`, `browser`), privacy (allow-list in privacy-allowlist.json), secret, SAST and no-deploy scans, evidence. Read: ci.yml (head), package.json scripts.

### QA Retest Harness
scripts/qa/ (QA stack: ports, schema `worker_1`, seed plan and check, queue retire, delivery loop, evidence), playwright.independent.config.ts, tests/independent/ (specs and `support/`). `QA_SEED_SIZE = "large"` (seed-plan.ts). Read: seed-plan.ts, seed-check.ts, retire-queued-mail.ts and deliver-until.ts (heads), complete-identity.spec.ts (lockout part).

### Test Suites
tests/ and colocated tests: unit (22), integration (53), coverage (24), database (189, real local stack), browser (70 Playwright specs, own schema and server per project), independent (18). Identity lockout tests: tests/database/identity-lockout.test.ts (functions with a controllable clock), identity-hook.test.ts (real sign-in service), identity-config.test.ts, identity-catalogue.test.ts, identity-server.test.ts; src/identity/sign-in.test.ts and account-changes.test.ts (fakes); tests/browser/identity.spec.ts and tests/integration/identity-actions.test.ts (screen). Read: the hook and lockout test files and the hook hits of the others.
