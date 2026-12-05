# Reliability Design: U1 Removal races and lock order

## Sources

`reliability-requirements.md` (NFR1.1, NFR3.1, NFR3.2, NFR4.1, NFR6.6 to NFR6.8), `performance-requirements.md` (NFR6.10), `functional-spec.md` (D2, error handling, test design), `tech-stack-decisions.md`. Also read for context: `security-requirements.md`, `scalability-requirements.md`, `observability-requirements.md`.

## Design

### All or nothing (NFR6.6, NFR6.7)

- Every changed command and removal stays one database transaction. A coded refusal, a lock wait past 5 seconds, or `VERSION_CONFLICT` after five unstable rounds rolls the whole transaction back.
- The idempotency record is stored only on success, so the same key can be sent again after any of these and is treated as new.

### Retry policy

No automatic retry in the database or the app. The person sees the existing "try again" message and sends again; the same key makes a second success impossible.

### Unchanged behaviour (NFR6.8)

- The removal steps keep their list and order; only how rows are chosen and locked changes. Preview stays equal to apply, because the preview reads the same rows without locking.
- The swap answer and every command not listed in `functional-spec.md` ("Functions changed") are untouched.

### Test plan (NFR1.1, NFR3.1, NFR3.2, NFR4.1)

- One new test file for the FR1 commands and one for FR2 lock order, each listed in its `test:database:*` script and in the shuffled run; every listed path is checked to exist after editing the lists.
- Each FR1 command gets the six fixed cases; the removal and batch changes get theirs with recorded reasons where a case cannot apply (as in `functional-spec.md`).
- Dates come from the shared helpers in `relative-dates.ts`; the files also run under `test:database:moved-clock`.
- Tests run on worker copies only.
