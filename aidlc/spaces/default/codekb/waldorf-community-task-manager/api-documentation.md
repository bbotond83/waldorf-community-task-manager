# API Documentation

## HTTP Surface

| Route | Behaviour |
|---|---|
| `app/api/readiness/route.ts` (GET) | 200 `ready` or 503 `not-ready` with a configuration code; used as the web-server health URL by Playwright |
| `app/munkatars/beosztas/route.ts` (GET) | 307 redirect to the teacher area, keeping the query |
| `app/munkatars/beosztas/[id]/route.ts` | Redirect to a teacher schedule entry (not opened) |

There is no public REST or GraphQL API of the application's own. Screens change data through Next.js server actions: 21 files with a `use server` directive (app/szulo/, app/admin/, app/_events, _checklists, _library, _todo, _recurring, _animal, _info, _identity, sign-in, password reset, invitation, e-mail confirmation).

## Database Function API

The real write contract: application roles read through row-level security and change data only through named functions (team rule). The migrations define 539 distinct function names and 90 tables. Command contract:

- First argument is an idempotency key; commands on versioned records take an expected version.
- Answer is an envelope (`platform_result`): `state` (success, denied, validation, conflict, invalidated, empty), `reference`, `code`, plus extra fields. The data port parses it in src/data/gateway.ts; unexpected failures become a retryable or terminal data failure.
- A repeated key with the same content replays; with other content it answers `idempotency_key_reused`.
- Expected refusals travel through SQLSTATE `U3R00`; every function ends with `revoke all` and an explicit `grant execute`.

## Notice Delivery and Schedule Functions (scanned in this run)

| Function | Purpose | Latest definition |
|---|---|---|
| `notice_email_claim(p_limit)` | Service only. 1 to 50 due emails (`queued` or `retry_wait`, `next_attempt_at <= now()`), `order by next_attempt_at, id`, `for update skip locked`; counts the try; cancels rows of inactive parents; returns addresses for this call only | M050:741-785 |
| `notice_email_sweep()` | Service only. Records tries claimed over 10 minutes ago as failed `claim_expired` | M050:787-811 |
| `notice_email_record(delivery, round, attempt, outcome, reason)` | Service only. Records `sent` or `failed`; a stale or repeated record is ignored | M050:813-840 |
| `email_delivery_record(...)` | Internal. Moves a delivery to `sent`, `retry_wait` (next try in 15 minutes) or `failed` after 3 tries | M050, about lines 710-739 |
| `notice_send(parents, kind, target_type, target, once_key)` | Internal. In-app notice plus queued e-mail row | M050 |
| `schedule_get(scope, group, from, to)` | Teacher schedule: every task of the organisation (not animal slots), ordered by start, no limit or paging; the window is capped at 31 days only when both dates are given | M073, about lines 164-240 |
| `coordination_duty_view(task, family)` | Duty fields, `signup_open`, `signup_block`, `state` (available only when a sign-up would succeed) | M085 |
| `family_restore`, `family_restore_window`, `family_in_restore_window` | Restore only strictly before archived_at plus 30 days; refusal `RESTORE_WINDOW_PASSED` | M085 |

Other families of functions (not catalogued one by one): directory, coordination and kernel (sign-up, swaps), rotas and weekend picks, events, library, recurring, checklists, animal care, to-do, removal and lifecycle, spreadsheet load (`migration_load_*`, service only).

Application side: `TeacherApplicationFacade.getSchedule` and `getScheduleEntry` (src/application/teacher-facade.ts), `DatabaseTeacherPort.getSchedule` (src/data/teacher-port.ts). src/data/notifications.ts: `listNotifications` (one page of 50), `markNotificationRead`, `listDeliveryProblems`, `retryDeliveries`.

## Command-line Interfaces

`npm run timed:run -- --mode <daily|friday_noon|deliver> [--schema <name>]`: one pass takes at most 50 emails in batches of 10 and starts no new batch after 2 minutes; exit code 0 means no failed check or mail, not that the queue is empty. `qa:prepare` migrates schemas public and worker_1..worker_4, seeds worker_1 (small size today) and writes `actors.json`; `qa:reset` only clears the mail queue. Others in package.json: `db:start`, `db:stop`, `db:migrate`, `db:worker`, `db:seed`, `db:seed:large`, `db:reset`, `db:first-super-admin`, `migration:load`, `fingerprint-key:*`, `qa:*`, `verify:*`, `scan:*`, `smoke:start`, and the test commands.
