# Reliability Design: free hosting

## Sources

- NFR requirements: `construction/nfr-requirements/reliability-requirements.md` (NFR4, NFR7, NFR8), `performance-requirements.md`, `security-requirements.md`, `scalability-requirements.md`, `observability-requirements.md`, `tech-stack-decisions.md`
- Components: `construction/nfr-design/logical-components.md`
- Code read: `app/api/readiness/route.ts` and `src/runtime/composition.ts` (readiness checks configuration only today), `scripts/timed-run.ts`

## Health check design (NFR4.6 to NFR4.9)

- **Readiness address:** `app/api/readiness/route.ts` keeps its configuration check and adds one database query: a named read-only function (for example `platform_schema_version()`) that returns the latest applied migration file name. The route answers `{"status":"ready","database":"ok"}` when both pass, or a 503 with `{"status":"not-ready","database":"unavailable"}` (or the configuration code) otherwise. No data or server text is returned (NFR4.9). The query has a 5-second timeout.
- **Limit on database queries:** the readiness address is public, so each server instance keeps its last database answer for 30 seconds and reuses it. Calls in that window run no query, and at most one query is in flight per instance at a time. The uptime check, 6 hours apart, always gets a fresh answer. A burst spread across many new instances could still run one query each. This is accepted, because Vercel Hobby starts only a small number of instances and each query is a single short read.
- **New database function:** it follows the team's function template (starts with `revoke all`, then an explicit `grant execute` to the role the app uses for reads), reads only the applied-migration record, and gets the fixed must-have tests where they apply (allowed, refused, out of reach). The smoke check reuses it for "latest migration applied" (FR9.1).
- **Uptime check workflow (LC7):** runs at minute 17 of every sixth hour (UTC) and by hand. It requests the readiness address with a 10-second timeout; anything other than a ready answer fails the job, and GitHub e-mails the owner (NFR4.8). It holds no secret.
- **SLO counting (NFR4.7):** passing checks / all checks over 30 days, read from the uptime workflow's run list; at most 6 failures in 30 days meets 95%.

## Keeping the database awake (NFR4.1)

The uptime check (4 times a day) and the daily timed run both query the database. If a pause still happens, the runbook's restore procedure applies (NFR4.5).

## Unavailable page (NFR4.13)

The data layer already maps unexpected infrastructure errors at the application boundary. A connection failure or a "project paused" answer from Supabase maps to one "temporarily unavailable" result, which the app shows as a Hungarian page with status 503 instead of an error page.

## Release workflow (NFR4.4, NFR4.11, NFR4.12)

```mermaid
flowchart TD
  V["Validate passed on main"] --> W["Wait for owner approval (hosted-release)"]
  W --> C{"Commit newer than deployed?"}
  C -- no --> X1["Refuse, change nothing"]
  C -- yes --> M["Apply pending migrations in file-name order"]
  M -- a file fails --> X2["Stop: name the file, no deploy"]
  M -- all applied --> D["Deploy the app"]
  D --> S["Hosted smoke check"]
  S -- fails --> X3["Run fails; owner rolls back by promoting the previous deployment"]
  S -- passes --> OK["Release done"]
```

<!-- Text fallback: After Validate passes on main, the release waits for the owner's approval. It then refuses if its commit is not newer than the deployed one. Otherwise it applies pending migrations in file-name order; if a file fails it stops, names the file and does not deploy. If all apply, it deploys the app and runs the hosted smoke check; a failing smoke check fails the run and the owner rolls back by promoting the previous deployment. -->

- **One at a time:** the release uses one concurrency group without cancelling a running release. GitHub keeps at most one run waiting in the group, so a newer waiting release replaces an older waiting one (FR2.9).
- **Trigger checks:** before anything else, the run confirms it came from a real push to this repository's `main` and checks out exactly the validated commit (see `security-design.md`, GitHub environments and workflows).
- **Older than deployed:** the deploy step records the commit SHA in the Vercel deployment's metadata; before migrating, the run reads the current production deployment's SHA and refuses unless its own commit descends from it.
- **Migrations:** each file runs in its own transaction; the applied-migration record stores the file name and SHA-256 checksum; a changed applied file or a failing file stops the run, and the log names only the file (FR2.4, FR2.6). Where the record lives is decided in Infrastructure Design.
- **Compatible migrations:** every migration keeps the live app working (add first, remove later), so a failed deploy or a rollback leaves a working site (FR2.10, NFR4.4).
- **Rollback (NFR4.11):** the owner promotes the previous production deployment in Vercel's web page; the runbook shows how. A database problem is fixed by a new forward migration.

## Timed runs (NFR4.2, NFR4.3, NFR4.12)

- **Schedules:** each mode has two cron lines, one for winter time (UTC+1) and one for summer time (UTC+2). A first step checks the Budapest time (`Europe/Budapest`) and ends the run as skipped when the line does not match the current offset, so a run never starts before its Budapest time.
- **Late runs:** a run within 3 hours counts as on time; a later run still completes, because the timed run is idempotent; the log prints the actual start time.
- **No overlap:** one concurrency group per mode, without cancelling a running run; a second run of the same mode waits.
- **No automatic retry:** a failed run fails its job and e-mails the owner; the next scheduled run or a manual run repeats the work safely.
- **Schedules turned off:** GitHub turns schedules off after 60 days without repository activity; the runbook shows how to turn them back on. The owner is the last person to edit the schedule lines, so GitHub's failure e-mails reach the owner.

## Dependency failures (NFR4.14)

| Dependency down | Behaviour |
|---|---|
| Sentry | Reports dropped silently; pages unaffected |
| Gmail | Existing retry; counted as failed sends |
| Supabase | Unavailable page; uptime check and timed runs fail and alert |
| GitHub Actions | No releases or timed runs until it recovers; the live site keeps running |

## Backup and recovery (NFR4.5, NFR4.10)

- No backups on the free plan, accepted for invented data.
- **Rebuild:** create a new Supabase project, apply all migrations through a release, load the invented test set, re-invite testers. Dry-run once against a disposable database.
- **Paused database:** restore from Supabase's page before the restore window in the pause e-mail ends.
- **Same-day target:** each runbook procedure fits in under an hour; the owner aims to finish the same day an outage is noticed during waking hours.

## Verification (NFR7.1 to NFR7.3)

- `npm run verify:local` and 80/80/80 coverage stay required on every pull request (NFR7.1).
- New code gets tests in the same change: the readiness database check and its 30-second reuse, the error-report route with its byte cap and scrub step, the browser-file key scan, the release trigger checks, the time-window skip, the "older than deployed" refusal, the migration checksum check, SMTP login, the 30-day sign-out and notice acceptance (NFR7.2).
- First release checklist (NFR7.3): smoke check passes; one notice e-mail arrives through Gmail; one scheduled timed run completes; one deliberately raised test error reaches Sentry scrubbed.

## Runbook (NFR8.1, NFR8.2)

`docs/` gains one runbook with a section per procedure: approve a release; roll back; restore a paused database; rebuild a lost database; re-enable a schedule; run a timed run by hand; rotate each secret; read an error report; count the uptime SLO; delete all hosted data at the end. Each section uses the providers' web pages or one copy-paste command, and ends with how to confirm it worked.
