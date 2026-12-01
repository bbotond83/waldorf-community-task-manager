# Component Inventory

## Application Components

### Role Area Screens
- **Location**: `app/szulo/`, `app/teacher/`, `app/admin/`, `app/informacio/`
- **Responsibility**: route pages and role-specific actions, including the admin "Ki nem választott?" list, task detail, delivery failures, removal results and the parent's swap requests.
- **Depends on**: Feature Screen Modules, Application Facades.

### Feature Screen Modules
- **Location**: `app/_animal/`, `_checklists/`, `_events/`, `_info/`, `_library/`, `_recurring/`, `_todo/`, `_lib/`
- **Responsibility**: screens, forms, actions and result texts shared across role areas.
- **Depends on**: Application Facades, Runtime Composition.

### Identity Screens
- **Location**: `app/_identity/`, sign-in, password reset, invitation, email confirmation and no-access pages
- **Responsibility**: account flows.
- **Depends on**: Identity Library.

### Request Proxy
- **Location**: `proxy.ts`, `next.config.ts`
- **Responsibility**: session cookie renewal, content security policy, security headers.
- **Depends on**: Identity Library.

### Runtime Composition
- **Location**: `src/runtime/`
- **Responsibility**: configuration, database client, per-request facades, navigation, shared UI including the rota overview and duty card.
- **Depends on**: Application Facades, Data Adapters.

### Application Facades
- **Location**: `src/application/`
- **Responsibility**: one facade per feature, shared pipeline, authorization, contracts, formatting and labels.
- **Depends on**: Access Policy.

### Access Policy
- **Location**: `src/access/`
- **Responsibility**: four roles, scope rules and what each grant allows.
- **Depends on**: nothing.

### Data Adapters
- **Location**: `src/data/`
- **Responsibility**: ports over database functions, envelope reading, error typing.
- **Depends on**: Database Kernel, Runtime Composition (client).

### Identity Library
- **Location**: `src/identity/`
- **Responsibility**: sign-in with lockout, sessions, invitations, reset, email change, mail.
- **Depends on**: sign-in service, Database Kernel, nodemailer.

## Database and Tooling Components

### Database Kernel
- **Location**: `supabase/`
- **Responsibility**: tables, row-level security and functions for identity, directory, duties and rotas, swaps, notices, events, checklists, to-do, recurring duties, animal care, library, removal and audit.
- **Depends on**: Postgres and the sign-in service.

### Database Tooling
- **Location**: `scripts/db/`
- **Responsibility**: local stack control, migration runner, worker schemas, seed, reset, shuffled and moved-clock test runs.
- **Depends on**: Database Kernel.

### Spreadsheet Load
- **Location**: `scripts/spreadsheet-load/`
- **Responsibility**: one-off, local-only load of parents, to-do tasks and books; a separate builder makes the invented test workbook.
- **Depends on**: Database Kernel, SheetJS.

### Timed Run
- **Location**: `scripts/timed-run.ts`
- **Responsibility**: daily and Friday-noon checks and email delivery, run by hand.
- **Depends on**: Database Kernel, SMTP.

### Verification Tooling
- **Location**: `scripts/verification/`, `verification/`, `scripts/start-smoke.mjs`
- **Responsibility**: local acceptance run, evidence reports, privacy, secret, SAST and no-deploy scans.
- **Depends on**: Test Suites.

### Test Suites
- **Location**: `tests/`, `src/**/*.test.ts`, `scripts/**/*.test.ts`, `playwright.config.ts`
- **Responsibility**: domain, delivery, database and browser tests (folder map in `code-structure.md`).
- **Depends on**: all application components; database and browser tests need the local stack.

### CI Workflow
- **Location**: `.github/workflows/ci.yml`
- **Responsibility**: five parallel verification parts behind the `Validate` check; build evidence on `main`.
- **Depends on**: Verification Tooling.

## Components Touched by the Current Intent

| Fix | Components |
|---|---|
| Admin weekend pick | Database Kernel, Test Suites; possibly Data Adapters and Role Area Screens if the contract changes |
| All done wording | Feature Screen Modules, Test Suites |
| Sign-up note hint | Feature Screen Modules, Test Suites |
| Dependency findings | Development dependencies of Verification Tooling (lint chain) |
