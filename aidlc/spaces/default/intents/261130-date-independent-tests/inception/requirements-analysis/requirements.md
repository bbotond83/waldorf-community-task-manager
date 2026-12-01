# Requirements: Date-Independent Tests

## Intent Analysis

Some database and browser tests only work because today is before certain dates. They will start failing although the app has not changed, and then the required `Validate` check blocks every pull request. The goal is that the tests keep passing on any later date.

- **Type:** bug fix in test code. **Scope:** many test files, no app behaviour. **Depth:** Minimal.
- **Deadline:** merged before **2026-12-19 00:00 Budapest**, the first failing date found. This replaces the 2027-03-01 date in the input document (`ovis-tabla-open-issues-plan.md`, issue #1 and Intent 1).
- **Sources:** the initial request, the input document, the questions file (Q1 to Q7), and the code summary: `business-overview`, `architecture`, `code-structure` and the "Date Dependencies in Tests" section of `code-quality-assessment` (the dates behind each affected file). All listed dates come from reading code; none was observed in a run.

## Files in Scope

- **Database tests** (`tests/database/`): `weekend-picks-races`, `swaps-propose-answer`, `swaps-for-later-units`, `notifications-functions`, `animal-slot-races`, `weekend-picks`, `rota-contracts`, `swaps-rota`, `swaps-picks`, `rota-checks`, `data-adapters`, `animal-checks`, `animal-fair-share`, `animal-calendar-slots`, `animal-sign-up-give-up`, `info-links-duty-card`, `info-sections`, `swaps-admin`, `library-for-later-units`, `removal-reads`, `seed.test` and `library-timing`, plus the shared helpers they need.
- **Browser specs that CI runs** (`tests/browser/`): `swaps`, `rota` (weekend picker), `animal-care` (first and teacher tests), `recurring` (bottle line).
- **Screenshot specs** that CI does not run (Q6: B): `swap-screenshots`, `recurring-screenshots`, `rota-screenshots`.

## Functional Requirements

- **FR1** Every database test file in "Files in Scope" sets up the dates it needs relative to the current date.
  - Pass: each file passes in the normal run (FR4.1) and the moved-clock runs (FR3.2), and for each changed file the change notes show that its dates come from the current date and that no remaining fixed date or fixed school year can make it fail later. Passing on the pretend dates alone is not enough.
  - **FR1.1** Tests about the clock changes (`swaps-for-later-units`, the `notifications-functions` reminder test) still cover both a spring and an autumn clock change, calculated from the current date, including the day-after case in the reminder test. The change notes show this.
  - **FR1.2** The `library-timing` speed check sets up its own dates and shows that it still measures real work under the pretend dates.
  - **FR1.3** `seed.test` still checks what the unchanged seed script really produces (Q5: A).
  - **FR1.4** `seed.test` works out from the current date what to expect (Q7: A; a stated exception to NFR1). While the seed year has future weekends that can be picked, it checks the picks as now. When none are left, it expects no picks and the pick check lapses. The same applies to any other `seed.test` check that depends on future weeks of the seed year, such as the water-week check. The change notes list each check that lapses, from which date, and which relative-date database test still covers the rule behind it; if none does, one is added or extended. All other `seed.test` checks stay as strong as now.
- **FR2** Every browser spec in "Files in Scope" gets its dates relative to the current date.
  - Pass for CI specs: they pass in the normal run, and for each one the change notes show why no fixed date can make it fail later (Q1: A, no moved-clock browser run).
  - Pass for screenshot specs: each runs successfully by hand once on the real current date, the pictures from all three are checked to show the intended screens with no error or unintended empty page, and the change notes give the same evidence.
- **FR3** A test-only way runs the database tests as if today were a later date.
  - **FR3.1** One documented command, run by hand, takes the pretend date (Q2: A). It is named in the README.
  - **FR3.2** All database test files in the `test:database:*` lists pass with the pretend date set to 2027-07-06 and to 2027-10-05. The first is after the last first-failure date found, the second after the later `seed.test` failure (about 2027-09-29). Both results are recorded.
  - **FR3.3** These clocks **must move**: every source of time or date that database rules and test SQL read in the test schemas (`now()`, `current_timestamp`, `current_date`, `clock_timestamp()`, `school_today()` and time-based column defaults), and the JavaScript time of the database test process. These **may stay real**: the sign-in and mail services' own clocks and the clock used for secure connections and sign-in tokens, as long as no test compares them with a date rule; a test that does is treated as needing a moved clock. The record lists any other clock left real, with the reason.
  - **FR3.4** Each moved-clock run first checks every required clock separately and stops if one still shows the real date. As a further control, at least one unfixed date-dependent test fails under a pretend date before its fix.
  - **FR3.5** If no method meets FR3.3 and FR3.4, the owner is told by **2026-12-07**. The date fixes still ship before the deadline, with the FR1 change-note evidence and a passing normal run. The work then counts as done only if the owner explicitly accepts the missing or partial moved-clock proof, and the record states which clocks did not move.
  - **FR3.6** A test that fails only because of the clock-shift method itself (not because of the date) is recorded with its cause and needs the owner's explicit acceptance, as in FR3.5. It must still pass in the normal run and is not weakened to suit the method.
- **FR4** Nothing else regresses.
  - **FR4.1** `npm run verify:local` passes on the real current date.
  - **FR4.2** The moved-clock inventory run is the authority: a further database test that fails only because of the date is fixed in this change.
- **FR5** The change reaches `main` as one pull request from branch `fix/date-independent-tests`, which includes the input document (Q3: A).

## Non-Functional Requirements

- **NFR1** Apart from the stated FR1.4 exception, no test is deleted, skipped or made weaker: each keeps checking the same rule, including any special date case it was written for, and no time limit or threshold is relaxed. A test that passes while checking nothing counts as weakened, whether the change or the passing of time causes it.
- **NFR2** The fixed tests do not depend on the weekday or time of day they run, beyond what they did before this change.
  - Pass: the change notes record, for each new date calculation, a review of all seven weekdays and of a run just before and just after midnight.
- **NFR3** The moved-clock command works only against the local test database and cannot affect the app in normal use.
  - Pass: after a successful, a failed and an interrupted moved-clock run, no pretend-date setting or database object remains, or the next start of the command and a documented cleanup step remove it; a check shows this.
  - The command does not change the system clock of the Mac or of Docker.

## Constraints

- No change to app behaviour, database migrations or product limits.
- The seed script and its seed-year checks do not change (Q5: A).
- Moving the shared fixed test year for all tests is not allowed to break tests that assert facts about that year; fix tests individually or through helpers.
- Day-to-day database test runs use separate worker copies. The full runs for FR3.2 and FR4.1 empty the local app's data (`public`), so the owner is asked before each such run (Q4: A). This also applies to any other run that wipes it.
- Guards must stay satisfied: both database test lists match, new files are listed in both, new `test:`, `db:` or `verify:` scripts are named in the README, and the pinned production file count stays correct.
- The owner is asked before any commit, push or pull request. The older uncommitted audit files are not committed or discarded without asking.

## Assumptions

- The listed dates are correct enough to plan with; the moved-clock run corrects them (owner of check: Build and Test).
- A suitable way to move the clock exists on the local Supabase stack. This is unproven: it is tried first, before the test fixes. FR3.5 covers the case where it does not.

## Out of Scope

- Moved-clock runs for browser tests or the rest of the local check (Q1: A).
- Scheduled or CI moved-clock runs (Q2: A).
- Product behaviour after 2027-06-30 with no active school year (book notice text, info-section owner groups, admin swap list, the possible silent clearing of an info section's owner). Follow-up work.
- Issues #2 to #25 of the input document.

## Open Questions

- Which clock-shift method meets FR3? To be settled at the start of Code Generation, and by 2026-12-07 at the latest (FR3.5).
