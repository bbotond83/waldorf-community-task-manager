# Business Overview

## Purpose

A web application that helps one Waldorf kindergarten parent community plan and share its community work, replacing a spreadsheet workflow. It is a personal learning project (README.md). The user interface is Hungarian; code is English. All data in the repository is invented (README.md, SECURITY.md). Anyone who runs it for real people handles parents' and children's personal data.

Current state: it runs on a developer machine against a local Supabase stack. The CI workflow has no deployment job (.github/workflows/ci.yml).

## Users and Roles

| Role (code name) | Meaning |
|---|---|
| `parent` | Member of a family. Takes duties, signs up, swaps, cancels, borrows, claims tasks |
| `group_admin` | Coordinator of one or more working groups |
| `kindergarten_teacher` | Reads the community's schedule and information, read only |
| `super_admin` | Manages the community: records, school year, rotas, approvals, removals, data lifecycle |

Scopes are organization, group and family (src/access/role-policy.ts). How a request's role is resolved is in `architecture.md` (Access Model).

## Key Business Functions

From the app/ route folders, the migration headers and README.md.

- Family and parent directory with invitations, sign-in, profile and e-mail change (`bejelentkezes`, `meghivas`, `szulo/fiokom`)
- Working groups and coordinators (`munkacsoportok`)
- School year, four rotas and weekend animal-care picks (`beosztas`, `tanev`)
- Duties (`feladatok`), sign-ups, swaps (`cserek`) and cancellation requests with approvals (`jovahagyasok`)
- Events with sign-ups, roles, food offers, checklists and templates (`esemenyek`, `sablonok`)
- To-do list and recurring duties (`teendok`, `ismetlodo`)
- Lending library (`konyvtar`)
- Animal care slots and an information page (`allatok`, `informacio`)
- Notices with queued e-mail, sent by a command-line timed run, not by web pages (`ertesitesek`, `emlekeztetok`, delivery problems for the super admin)
- Removal of a parent or family, restore within 30 days, later deletion or anonymisation (`archivum`, `adatvedelem`)
- One-off load of families, to-dos and books from a spreadsheet (scripts/spreadsheet-load)
- Teacher area: read-only schedule and community information (`app/teacher/`)

## Business Rules

- A family's last active parent cannot be removed alone; the whole family is removed. A removed family can be restored only strictly before 30 days after removal; after that the data lifecycle deletes or anonymises it (M085 `family_in_restore_window`).
- A parent can sign up for a duty only while it is open and has not started; the duty view now says why a sign-up would be refused (M085).
- A cancellation request keeps the place until an administrator decides; a request within 48 hours before the start is marked urgent ("Sürgős", src/application/approval-urgency.ts).
- A successful sign-up, an administrator's assignment and an administrator's removal of a place are told to the family as an in-app notice and a queued e-mail (M085, `notice_send`).
- Notice e-mail goes out only through `npm run timed:run`; one pass sends at most 50 emails; a failed try is retried after 15 minutes, up to 3 tries per round.
- A teacher reads the whole community's schedule. The unfiltered view has no date limit (comment W6, app/teacher/_lib/filters.ts); a date window over 31 days is refused.
- The real workbook and any real person's name or contact details stay out of the repository (team rule).

## Open Findings (retest of 2026-12-09, and fresh QA seed of 2026-12-09)

A fresh QA stack fails four independent checks because of seed size: COMP-NFR (3 projects) and COMP-ROUTE. Details in `code-quality-assessment.md`, Fresh QA Seed Findings.

Earlier retest findings:

IQA-02-08 (mail not delivered in one pass because of an accumulated queue) and COMP-A11Y (unfiltered teacher schedule too heavy for the axe scan within 30 seconds). Details in `code-quality-assessment.md`, Retest Findings.
