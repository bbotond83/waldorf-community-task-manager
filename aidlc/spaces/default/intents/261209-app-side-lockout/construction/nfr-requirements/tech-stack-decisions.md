# Tech Stack Decisions: app-side sign-in lockout

## Sources

Answer Q5 in `nfr-requirements-questions.md`; `aidlc/spaces/default/codekb/waldorf-community-task-manager/technology-stack.md`; requirements Q1 and Q3.

## Decisions

| ID | Decision | Rationale |
|---|---|---|
| NFR1.10 | The reserve and release steps are PL/pgSQL functions in the existing Postgres 17, added by one new forward-only migration that also drops the hook and the replaced functions and gives `sign_in_attempt_clear` the per-address lock. | Team rule: business rules live in named Postgres functions; the per-address transaction lock is only possible inside the database. |
| NFR1.11 | The TypeScript side calls them through the existing admin client (`deps.admin.callFunction`) in `sign-in.ts` and `account-changes.ts`; `reset.ts` keeps calling `sign_in_attempt_clear`. | Reuses the existing port and its 8-second timeout; no new dependency. |
| NFR1.12 | No new library, service, setting or paid feature. `supabase/config.toml` only loses the hook block; `[auth.rate_limit] sign_in_sign_ups` stays 30. | Q5 and FR5.1; must work on the Supabase Free plan. |

## Alternatives considered

- Keeping the hook locally: rejected in requirements Q1, because the local and hosted setups would behave differently.
- Lock and re-check inside the record step: rejected in requirements Q3, because some attempts could still slip past the limit in a burst.
