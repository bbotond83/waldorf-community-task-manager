# Tech Stack Decisions: U3 Removal results and small leaks

## Context

Sources: the functional design (`functional-spec.md` D1 to D7) and the code knowledge base (`technology-stack.md`). U3 adds no language, framework, library, service or tool.

## Decisions

| Area | Decision | Why |
|---|---|---|
| Database | Postgres functions in a new forward-only migration after `20261083`, written as the team template says | Business rules live in the database (team rule); a function cannot be edited once applied |
| The trial | A volatile helper that runs the real steps inside a sub-block with an exception that rolls it back | The list reuses the run's own steps instead of copying their effect, so it cannot drift from them; no new table or queue |
| Outcome words | One agreed set at every boundary, chosen in the migration and the application layer together | Avoids the mismatch the review found between the list, the command input and its answer |
| App layer | TypeScript in the existing facade, action and page files; strict mode, Prettier, ESLint as today | Team code style |
| Copy | Hungarian texts added to `src/data/copy.ts` next to the removal and erasure texts | Existing place for these messages |
| Tests | `node --test` database tests on `worker_3`, Vitest unit tests, the existing browser flows; no new tool | Team testing posture |

## Not chosen

- A read-only copy of the steps' effect in SQL: it would drift from the steps (rejected in D1).
- Deciding "anonymise" before the steps and never deleting after clean-up: it changes what is deleted today; the owner chose option A of Q4, not C.
- A new queue or background job for predictions: not needed at this size.
