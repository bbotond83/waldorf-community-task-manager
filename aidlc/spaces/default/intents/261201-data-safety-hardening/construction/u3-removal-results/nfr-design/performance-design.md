# Performance Design: U3 Removal results and small leaks

## Context

Sources: `performance-requirements.md` (NFR6.1 to NFR6.4) and `scalability-requirements.md`. The list gains a trial per "anonymise" family. Nothing else on the hot path changes. No cache, pool or queue is added.

## Design

| NFR | Design |
|---|---|
| NFR6.1 | The trial runs only for families the plain check calls "anonymise", at most 10 per read (the cap is a constant in the migration). Families past the cap show the plain outcome. |
| NFR6.2 | One time budget of 3 seconds is started when the list read begins (clock read once, `clock_timestamp()`). Before each trial the helper checks the budget left; if none is left it returns the plain outcome. The existing steps carry their own `set lock_timeout = '5s'` (from `20261079`), which overrides any outer setting, and one trial takes several locks in a row. So the code plan must choose one of two ways and state the resulting worst case as a number: (a) give the trial's copy of the steps a lock wait taken from the budget left, or (b) accept the steps' own 5 second wait and bound the read by the cap (worst case is stated as cap times waits, not 3 seconds). Until the code plan fixes this, 3 seconds is the target and not a promise. `lifecycle_list` is recreated as `volatile` because it now calls the volatile trial helper. |
| NFR6.3 | The name lookup before a run uses a per-candidate read (or a list read without the trial) added next to `candidateName` in `src/data/admin-settings.ts`, so a run click never starts trials for other families. The code plan picks between the two after reading the code. |
| NFR6.4 | The run itself takes the same steps as today plus one comparison; no extra query runs when no expected outcome is sent. |

## Trade-offs

- A fixed budget makes the screen predictable but can hide a prediction on a busy day; the run's own check (BR5.3) then catches any difference, so a missing prediction costs one extra click, never wrong data.
- Rejected: caching predictions. They would go stale on any new reference, which is the exact problem U3 removes.
