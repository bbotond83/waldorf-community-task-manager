# Business Overview

## Purpose

A web application that replaces a spreadsheet-based way of organising work in one Waldorf kindergarten parent community. The user interface is Hungarian; code is English. It is a personal learning project that runs on a developer machine against a local backend. No hosted site exists.

## Users and Roles

| Role | What they do |
|---|---|
| `parent` | Duties, swaps and cancellations, event sign-ups, checklists, to-do tasks, library, working groups, directory, own profile |
| `group_admin` | Manages the work of their working groups (needs a parent record in the pages) |
| `kindergarten_teacher` | Read-only views: schedule, rota, events, directory, library, to-do |
| `super_admin` | School year, rotas, weekend picks, records, approvals, removal, settings, delivery failures |

## Key Functionality

- School calendar and four yearly rotas (indoor cleaning, front garden, water carrying, weekend animal care), published as duties.
- Weekend picks: the week's indoor-cleaning and front-garden families each pick a weekend opening or closing. A family can change until Friday noon; a super admin can assign until Saturday begins.
- Swaps, cancellations and administrator reassignment of duties.
- Animal-care slots and an editable information page.
- Recurring duties with done marks.
- Events with roles, notices, sign-ups with an optional note, and food offers.
- Event checklists from templates, with helpers and done marks.
- Shared to-do list and "My tasks".
- Lending library; working groups; parent directory.
- Notices in the app and by email through a queue, sent by a command run by hand.
- Delivery-failure screen for the super admin: failed emails by kind and item with a retry, and failed or missing timed checks of the last 30 days, without names or addresses.
- Removal and anonymisation of parents and families.
- A one-off, local-only spreadsheet load.

## Business Facts Relevant to the Current Intent

- **Weekend assignment**: the assigned family's parents get the notice `weekend_pick_assigned`. A timing gap can send it to the family that just gave the week away (see `code-quality-assessment.md`).
- **Checklist completion**: when every task is done, only the organising team sees a completion message. It thanks the community and does not mention the closing round.
- **Sign-up notes**: every account with app access, teachers included, can read every sign-up note on an event. The form hint does not say so.

## Privacy Boundaries

The data is personal (families, contacts, children). The real workbook and any real person's details stay out of the repository. The spreadsheet test fixtures are invented, and a unit test checks their file list and contact details.
