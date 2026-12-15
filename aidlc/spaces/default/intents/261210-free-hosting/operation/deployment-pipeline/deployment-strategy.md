# Deployment strategy: free hosting

## Sources

- `construction/infrastructure-design/infrastructure-specification.md` (one Vercel and one Supabase environment).
- `construction/infrastructure-design/cicd-pipeline.md` (release stages).
- `construction/ci-pipeline/ci-config.md` and `quality-gates.md`.
- `deployment-pipeline-questions.md` (Q1 = A).

## Strategy

Direct deploy to the one production site. No blue-green, canary or staged traffic: Vercel Hobby and about 20 testers do
not justify it. Each Vercel deployment is immutable, so the previous one stays ready to be promoted.

## Database changes

Migrations are forward-only and run before the app. Each must keep working with the app version live at that moment:
add first, remove only in a later release. This is what makes the app rollback safe. A release that fails after the
migrations leaves the old app running on the new database.

## Health check and abort

- Abort before going live: a failed guard, migration or build.
- After going live: the hosted smoke check. When it fails, the owner rolls back first and investigates afterwards
  (see `rollback-runbook.md`). Rollback is by hand; nothing rolls back automatically.
- Between releases: the uptime check every 6 hours.

## Feature flags

None. Unfinished work stays on its branch and is not merged to `main` once testers use the site.

## Release timing

No fixed window or freeze. The owner approves a release only when able to watch it finish, about 15 minutes.

## Security

The release is the only path to the hosted database and site. It never runs on a pull request, holds secrets only in
the approved job, and pins every action and the Vercel command line tool.
