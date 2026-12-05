# Business Overview

## Purpose

A web application that helps one Waldorf kindergarten parent community plan and share its community work, replacing a spreadsheet workflow. It is a personal learning project (README.md). The user interface is Hungarian; code is English. All data in the repository is invented (README.md, SECURITY.md). Anyone who runs it for real people handles parents' and children's personal data.

Current state: it runs on a developer machine against a local Supabase stack. The CI workflow has no deployment job (.github/workflows/ci.yml).

## Users and Roles

| Role (code name) | Meaning |
|---|---|
| `parent` | Member of a family. Takes duties, signs up, borrows, claims tasks |
| `group_admin` | Coordinator of one or more working groups |
| `kindergarten_teacher` | Reads community information |
| `super_admin` | Manages the community: records, school year, rotas, removals |

How a request's role is resolved is in `architecture.md` (Access Model).

## Key Business Functions

This list comes from table names, screen folders and README.md. Only the functions marked in `reverse-engineering-timestamp.md` were studied deeply.

- Family and parent directory with invitations, sign-in, profile and e-mail change
- Working groups and coordinators
- School calendar, four rotas and weekend animal-care picks
- Duties, sign-ups, swaps and cancellations
- Events with sign-ups, roles, food offers, checklists and templates
- To-do list and recurring duties
- Lending library
- Animal care slots and an information page
- Notices with queued e-mail, sent by a command-line timed run (not by web pages)
- Removal of a parent or family, restore within the archive period, later deletion or anonymisation
- One-off load of families, to-dos and books from a spreadsheet

## Business Rules Relevant to Data Safety

- A family's last active parent cannot be removed alone; the whole family is removed.
- A removed family can be restored until it is deleted or anonymised. Sign-ins, claims and freed places do not come back.
- A later lifecycle run deletes a family only when no history record still points at it; otherwise it anonymises it.
- A parent removed alone is renamed to a fixed anonymised label at once and cannot be restored.
- A deactivated sign-in account keeps its e-mail address; tests record this as a documented exception for anonymisation.
- The texts a removed person wrote are emptied; texts of others and of shared work stay (removal-texts.test.ts).
- The real workbook and real names or contact details stay out of the repository (team rule).

Open gaps against these rules are recorded in `code-quality-assessment.md`.
