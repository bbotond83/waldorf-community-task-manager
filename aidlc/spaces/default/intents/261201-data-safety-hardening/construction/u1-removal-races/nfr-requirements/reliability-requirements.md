# Reliability Requirements: U1 Removal races and lock order

## Context

Sources: NFR1, NFR3, NFR4 and NFR6 in `requirements.md`; the functional design (`functional-spec.md` error handling and test design; `rules.md` BR3.1, BR4.5). There is no hosted service, so availability targets do not apply; reliability here means every action either completes fully or changes nothing.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR1.1 | Every new or changed database rule has the fixed test list, for each changed command separately | Allowed, refused, out of reach, outdated screen, repeated click, two at once, for each of the six FR1 commands and for the removal and batch changes; a case that cannot apply carries its reason | The fixed-list table in `functional-spec.md`, turned into tests |
| NFR6.6 | All or nothing | A refused action, one that hits the 5-second lock wait limit (NFR6.10 in `performance-requirements.md`), or one refused as a conflict leaves every table unchanged; the same key then succeeds | Existing `40001` test (`removal-races.test.ts` 290-323) stays green; snapshot checks in new refused cases |
| NFR6.7 | Unstable sets end cleanly | After five rounds without a stable set, the removal or batch ends with `VERSION_CONFLICT` and nothing changed | BR3.1 and BR4.5 tests |
| NFR6.8 | Existing behaviour not named in FR1 and FR2 is unchanged | Existing removal, restore, swap and load tests stay green, including step list and order and preview equal to apply | Full database run |
| NFR3.1 | The full local check passes | `npm run verify:local` and the shuffled database run pass; coverage stays at least 80% for lines, branches and functions | Run before merge |
| NFR3.2 | Every new test file runs | Each new file is listed in its `test:database:*` script and in the shuffled run, and every listed path exists | Script check after editing the lists |
| NFR4.1 | Tests do not depend on today's date | New tests set their own dates relative to today or use the shared date helpers; they also pass under `test:database:moved-clock` | Moved-clock run |

## Recovery

A command or removal that gives up on a lock changes nothing; the user can send the same request again. No backup or restore step is affected.
