# NFR Requirements Questions: U2 Spreadsheet load and sign-in after removal

## Why there are no questions

The inception NFRs (NFR1 to NFR6 in `requirements.md`) already give measurable targets for this unit: the fixed six-case test list, forced overlap for two-at-once cases, the full local check and coverage floor, date-independent tests, no widening of reach, and unchanged existing behaviour. The functional design (`functional-spec.md` D1 to D7, `rules.md` BR1 to BR5) settles where the secret key lives, what is blocked, how sign-in is restored and how addresses are erased, and the owner answered the four visible choices there (Q1 to Q4, all A). The remaining technical defaults (a per-call time limit for the sign-in service, retry by the super admin rather than automatic retry) follow from answer Q4 and are recorded in `reliability-requirements.md` and `tech-stack-decisions.md`.

No `[Answer]:` is open.
