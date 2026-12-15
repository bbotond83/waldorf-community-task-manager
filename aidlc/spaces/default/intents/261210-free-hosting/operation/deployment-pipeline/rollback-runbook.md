# Rollback runbook: free hosting

## Sources

- `construction/infrastructure-design/cicd-pipeline.md` and `infrastructure-specification.md`.
- `construction/ci-pipeline/ci-config.md` and `quality-gates.md`.
- `docs/hosting-runbook.md` (full provider steps).

## When to roll back

The hosted smoke check fails after a deploy, the uptime check turns red after a release, or testers report that the new
version is broken. Roll back first, then investigate.

The first release has no earlier version: fix the cause and release again. It is expected to end red at the smoke check,
because the smoke accounts do not exist yet (runbook, section 3); that is not a reason to roll back.

## Roll back the app

1. Open the Vercel project, then Deployments.
2. Find the previous production deployment the release workflow made.
3. Promote it to production.
4. Confirm: open the site's readiness address and see a ready answer with the database ok, then sign in.
5. Record the date, the two commit ids and the failed step in a GitHub issue, with no names or addresses.

## Database problems

Do not edit or reverse an applied migration. Write a new migration, merge it through a pull request and release it with
approval. The free database has no backups; if it is lost, rebuild it (runbook, section 9).

## After the rollback

Fix the cause on a branch and release normally. At the first rollback drill, confirm that the next release really goes
live: Vercel may hold new deployments back after a manual rollback until the newer one is promoted.

## Drill

Do one rollback drill after the second successful release. It has not been done yet.

## Contacts

The owner is the only operator. Provider problems go to the provider's status page and support (Vercel, Supabase,
Gmail, GitHub). A failure that stops testers gets a short written note afterwards: timeline, cause, prevention.
