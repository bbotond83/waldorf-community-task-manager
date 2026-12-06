<!-- INVARIANT: examples are single-line HTML comments so a fresh template parses to total=0 (MEMORY_EMPTY). Do NOT un-comment or split across lines. t100 guards this. -->
> This file is kept up to date automatically while the stage runs. Add observations at the review step, not by editing here directly.

## Interpretations
<!-- example: 2026-05-29T10:14:32Z — chose REST over GraphQL; the consuming team only needs CRUD, revisit if subscriptions land -->

- 2026-12-01T18:03:45Z — [unit u1-removal-races] Asked no design questions; FR1 and FR2 already state every outcome and the unit says design settles the lock approach, so the questions file records why none were asked.
- 2026-12-05T09:30:00Z — [unit u4-access-and-limits] Built U4 before U2 and U3 at the owner's choice, while U1 waits in review; U4 has no dependency on them.
- 2026-12-05T09:30:00Z — [unit u4-access-and-limits] Read "the event's organisers" as the existing checklist organising-team check; it already matches FR9.1 and Q10 and avoids a second organiser list.
- 2026-12-05T10:48:38Z — [unit u2-load-and-sign-in] Decided the secret key location in design instead of asking: a local setting read by the load script and app server, with only a check value in the database. The unit notes say design settles it, and FR3.3 and FR3.4 assume a key that can be missing or different, which only fits a key kept outside the database.
- 2026-12-05T10:48:38Z — [unit u2-load-and-sign-in] Found that family removal clears each parent's account link at once, so the later anonymise-or-delete run finds no accounts to deactivate or erase; FR5.3 asks for a kept link, which design adds.

- 2026-12-05T19:40:00Z — [unit u5-missing-tests] Found the pick-change races already tested (U7 Step 24); read FR12.4 as the gap left: the first pick (no pick yet) on both picking jobs, against acceptance, reassignment and approved cancellation.
- 2026-12-05T19:40:00Z — [unit u5-missing-tests] Owner answers: keep claim-then-delete refused (TASK_HAS_CLAIMS); keep a first pick moving with its week and no new request (FR12.5 asserted on the no-pick order); the slot give-up cut-off question was asked on a wrong premise.
- 2026-12-06T08:00:00Z — [unit u5-missing-tests] Design review showed animal-care slots exist only Monday to Friday while the clocks change on a Sunday, so my question 3 was wrong; the owner was asked again and kept the 24-hour limit, test only, no migration. Lesson: check which days a rule can actually apply to before asking the owner to choose.

## Deviations
<!-- example: 2026-05-29T10:14:32Z — skipped the optional caching layer the stage prose suggested; the dataset is small enough that it adds risk -->
- 2026-12-01T18:03:45Z — [unit u1-removal-races] Left the exact family-row lock mode and any swap-answer lock change to a forced reproduction in code generation (D4); the reviews recorded the deadlocks but not the waits, so fixing blind could miss the real crossing.
- 2026-12-01T18:15:10Z — [unit u1-removal-races] After review, replaced the "decide after reproduction" branches with defaults: removals take family and parent rows in the no-key-update mode, the swap answer stays unchanged, and the only owner trigger is a reproduction that needs the swap answer to take the standing lock.

## Tradeoffs
<!-- example: 2026-05-29T10:14:32Z — picked TDD over BDD this run; the team is unit-first and the domain is well-understood -->
- 2026-12-01T18:03:45Z — [unit u1-removal-races] Chose a shared standing (advisory) lock on each named family over a family-row share lock; it is not a row lock, so existing lock timing tests are unaffected, and it also covers a parent removed alone.

- 2026-12-05T09:30:00Z — [unit u4-access-and-limits] Chose a database guard that locks the task row over a counter column or a check constraint; every current writer already holds that lock, so timing tests stay unaffected. Also guarded lowering the limit, beyond the two claim functions, because it is another way to go over.

- 2026-12-05T11:05:00Z — [unit u2-load-and-sign-in] Chose to reuse a restored parent's old sign-in account on acceptance at the same address over deleting it and creating a new one; history keeps pointing to a real account, and the sign-in service would refuse a second user with that address anyway.

## Open questions
- 2026-12-05T11:05:00Z — [unit u2-load-and-sign-in] Code generation must check whether the local sign-in service writes addresses into its own log rows, and confirm that audit rows and stored command results hold none.
- 2026-12-05T10:05:00Z — [unit u4-access-and-limits] Design review left five points for code generation: a second invented-data seed run would trip the claim guard (on conflict do nothing); some test setups write more claims than the limit and need their limit raised; the claim writers are checklist_claim, checklist_claim_typed and checklist_add_task (to-do pull), not the spreadsheet load; an empty family never matches for notes (teachers must not read typed-claim notes); name the guard functions, their rights and grants, and extend the identity catalogue test.
<!-- example: 2026-05-29T10:14:32Z — confirm the retention window with compliance before the next stage hardens the schema -->
