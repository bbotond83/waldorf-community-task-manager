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

- Family and parent directory with invitations, sign-in, password reset, profile and e-mail change (`bejelentkezes`, `jelszo-visszaallitas`, `meghivas`, `szulo/fiokom`)
- Working groups and coordinators (`munkacsoportok`)
- School year, four rotas and weekend animal-care picks (`beosztas`, `tanev`)
- Duties (`feladatok`), sign-ups, swaps (`cserek`) and cancellation requests with approvals (`jovahagyasok`)
- Events with sign-ups, roles, food offers, checklists and templates (`esemenyek`, `sablonok`)
- To-do list and recurring duties (`teendok`, `ismetlodo`)
- Lending library (`konyvtar`)
- Animal care slots and an information page (`allatok`, `informacio`)
- Notices with queued e-mail, sent by a command-line timed run, not by web pages
- Removal of a parent or family, restore within 30 days, later deletion or anonymisation
- One-off load of families, to-dos and books from a spreadsheet (scripts/spreadsheet-load)
- Teacher area: read-only schedule (now paged, 50 entries a page) and community information (`app/teacher/`)

## Business Rules

- **Sign-in lockout (BR2.3):** five wrong passwords within 15 minutes lock the sign-in for 15 minutes counted from the fifth attempt; while locked even the right password is refused and attempts are not recorded (the lock never extends itself); a right password, a completed password reset or a password change clears the count. The person sees one generic "wrong e-mail or password" answer for wrong data, unknown address and deactivated account, and a "try again in 15 minutes" answer when locked (src/identity/copy.ts). Where the rule is enforced is in `architecture.md` (Sign-in Lockout).
- A family's last active parent cannot be removed alone; the whole family is removed. A removed family can be restored only strictly before 30 days after removal; after that the data lifecycle deletes or anonymises it.
- A parent can sign up for a duty only while it is open and has not started.
- A cancellation request keeps the place until an administrator decides; a request within 48 hours before the start is marked urgent.
- Notice e-mail goes out only through `npm run timed:run`; one pass sends at most 50 emails; a failed try is retried after 15 minutes, up to 3 tries per round.
- A teacher reads the whole community's schedule; an unfiltered view has no date limit, a date window over 31 days is refused.
- The real workbook and any real person's name or contact details stay out of the repository (team rule).

## Open Findings

Findings carried from earlier intents are in `code-quality-assessment.md` (Earlier Findings). The retest findings IQA-02-08 and COMP-A11Y and the fresh-QA-seed finding were addressed by the commits since the last full scan (PR 43 and 7646f32); not re-run here.
