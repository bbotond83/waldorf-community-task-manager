# Component Inventory

## Coverage Note

Built from the full rescan of 2026-12-09 (commit fee83a1), extended by a focused scan of the QA harness at commit f46ab04 (intent 261209-fresh-qa-seed); only the QA Retest Harness entry changed. Depth per component is given in each entry: "Read" means files opened and understood; "Structure" means file lists, names and targeted search only. Full detail is in `reverse-engineering-timestamp.md` and the scan's Scan Coverage. Dependencies marked as seen come from imports read or an import search.

## Application Components

### Web Delivery
app/ (250 files): routes for the parent, coordinator, teacher and sign-in areas, 21 server-action files, Hungarian copy, globals.css, and proxy.ts (nonce content security policy, session cookie renewal). Uses facades, data ports, identity and runtime. Read: proxy.ts, app/teacher/schedule/. Structure: the rest.

### Application Facades
src/application/ (67 files): `FacadePipeline` (authorize, validate, invoke, project), 16 facades (admin, animal care, checklist, directory, event, information, library, parent, recurring, removal, rota, teacher, todo, working group and others), result mapping, idempotency, approval urgency, formatting. Imports Access Policy. Read: facade-pipeline.ts (head), teacher-facade.ts, approval-urgency.ts (exports). Structure: the rest.

### Data Ports
src/data/ (51 files): one port per area over `DataGateway.call` (a named database function) or table reads, error mapping, shared texts, session reading. Imports application types, access types and the database client. Read: gateway.ts, session.ts (head), teacher-port.ts, notifications.ts. Structure: the rest.

### Access Policy
src/access/ (17 files): current roles (parent, group_admin, kindergarten_teacher, super_admin), scopes, grants, access service, adapters. Read: role-policy.ts (head). Structure: the rest.

### Identity
src/identity/ (36 files): sign-in service (8 s service timeout), invitations, accounts, password and e-mail change, session cookies and refresh, mail (SMTP transport and notice mailer), erasures. Imports application and runtime. Structure only; scripts/timed-run.ts uses its mail and admin client.

### Runtime Composition
src/runtime/ (30 files): configuration validation, database client and redaction, composition, production services (per-request facades on a client acting as the signed-in person), production access resolution, shared screens (shell, navigation, status badge). Read: composition.ts, production/composition.ts and services.ts (heads). Structure: the rest.

### Notice Delivery and Timed Run
scripts/timed-run.ts (+ test), and in M050 the `email_deliveries` table, its due index, `notice_email_claim`, `notice_email_sweep`, `notice_email_record` and `email_delivery_record`; the notice producers `notice_send` (M050) and the in-app hooks (M038, redefined in M085). src/data/notifications.ts reads the parent's notice list and the super admin's delivery problems; it sends nothing. Read: timed-run.ts and the M050 delivery section. Structure: the producers.

### Teacher Schedule
app/teacher/ (27 files), `TeacherApplicationFacade.getSchedule` and `getScheduleEntry`, `DatabaseTeacherPort` over `schedule_get` (M073). The list renders every entry as a table row and as a card. Read: schedule page, ScheduleCollection, filters, facade, port. Structure: the other teacher pages.

## Database Components

### Database Domain Functions
supabase/migrations/ (79 files, 44,410 lines, 539 functions, 90 tables): access and roles, audit, idempotency, identity, directory, coordination, kernel sign-up and swaps, schedule, lifecycle, notifications, import, community foundation, rotas and weekend picks, working groups, events, library, swaps and duty changes, recurring duties, checklists, animal care, to-do, removal and anonymisation, spreadsheet load, fingerprint, sign-in erasure, restore re-invite, QA-36 fixes. Read: M050 delivery section, M073 `schedule_get`, M085 header. Structure: headers and function names of every file.

## Tooling Components

### Database Tooling
scripts/db/ (35 files): stack start and stop, migrate and runner, seed (small: 6 families; large: 30 families), reset, worker schemas, local guard, shuffled and moved-clock runs. Read: migrate.ts and runner.ts (heads), seed data comments.

### Spreadsheet Load Script
scripts/spreadsheet-load/ (32 files): silent shell, workbook reading, file gate, layout check, planners, loader, report. Read: main.ts (head). Structure: the rest.

### Verification Pipeline
scripts/verification/ and .github/workflows/ci.yml, independent-qa.yml: step list, parts (`checks`, `database-shuffled`, `browser`), privacy, secret, SAST and no-deploy scans, evidence. Read: parts.ts, the step list, ci.yml (head).

### QA Retest Harness
scripts/qa/ (QA stack: ports, schema `worker_1`, seeding, mail catcher, evidence), playwright.independent.config.ts, tests/independent/ (specs and `support/` with `pilot-target.ts`, `pilot-fixtures.ts`, `full-target.ts`). Read: the config, support files, `pilots-duty` and `complete-visible` specs, and the parts of cli.ts naming ports and seeding. Focused scan of 2026-12-09 (f46ab04) also read cli.ts `prepare` (about lines 328-492), verification/independent/config.json and the seed-dependent parts of `complete-visible` and `complete-routes`. The seed size and the checks that depend on it are in `code-quality-assessment.md`, Fresh QA Seed Findings.

### Test Suites
tests/ and colocated tests: unit (22), integration (52), coverage (24), database (189, real local stack), browser (70 Playwright specs, own schema and server per project). Read: the three teacher specs and timed-run.test.ts. Structure: the rest.
