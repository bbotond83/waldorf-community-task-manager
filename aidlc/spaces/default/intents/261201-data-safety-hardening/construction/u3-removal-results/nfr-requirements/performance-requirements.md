# Performance Requirements: U3 Removal results and small leaks

## Context

Sources: NFR1 to NFR6 in `requirements.md`; the functional design (`functional-spec.md` D1, D2, W1, W2; `rules.md` BR5.1 to BR5.3) and its review (the trial's lock and time limits). The app runs locally with a few dozen removed families at most. Performance here means the data protection page and the run stay quick and never wait long on a lock.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR6.1 | The list's trial is bounded in families | At most 10 families per read are tried; the rest show the plain check's outcome (BR5.2) | A test with more than 10 removed families that counts the tried ones |
| NFR6.2 | The list's trial is bounded in time | One total budget for all trials of one read, at most 3 seconds; when it is spent, the remaining families show the plain check's outcome. Each lock wait inside a trial is the smaller of 5 seconds and the budget left, so one read takes at most 3 seconds plus the plain checks (worst case stated as a number in the code plan). `lifecycle_list` is recreated as volatile, because it now runs the volatile trial | A test that holds a lock and checks the read answers within the budget; a test where the trial's outcome differs from the plain check and the list shows the trial's |
| NFR6.3 | A run click does not trigger trials | Finding the candidate's name before a run does not run trials for every removed family: the name lookup uses a read without the trial (or a per-candidate read), chosen in the code plan | A test or code review of the name lookup path |
| NFR6.4 | The run costs what it costs today | The expected-outcome check adds one comparison after the steps; no extra step, lock or query | Existing lifecycle timing tests stay green |

## Not applicable

Page weight, throughput and caching: no new screen, no new data. The removal and result pages gain no extra data call beyond the one that reads the record and the one that reads the flagged items today.
