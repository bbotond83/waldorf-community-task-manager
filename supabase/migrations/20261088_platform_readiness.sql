-- Hosted readiness check (free hosting, NFR4.9, NFR4.6, NFR2.3). The readiness address asks the database one
-- question through the data API: have the migrations reached this schema? The answer is a single boolean; no file
-- name, row, count or time leaves the function, so a signed-out visitor learns nothing beyond "the database
-- answers". It reads the runner's own record, which no application role can read directly, and takes no lock.

create or replace function platform_readiness() returns boolean
language sql stable security definer set search_path from current
as $$
  select exists (select 1 from migration_runner.applied_migrations m where m.schema_name = current_schema())
$$;

revoke all on function platform_readiness() from public, anon, authenticated, service_role;
grant execute on function platform_readiness() to anon, authenticated;
