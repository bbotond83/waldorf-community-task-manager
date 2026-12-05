# Unit Dependencies

Source: `requirements.md` and `unit-of-work.md`. No `components` or `decisions` documents exist, and no `stories`.

## Dependency Graph

| Unit | Depends on | Why |
|---|---|---|
| U1 u1-removal-races | none | |
| U2 u2-load-and-sign-in | U1 | Both redefine removal functions; a later migration must start from U1's version |
| U3 u3-removal-results | U2 | Both change the lifecycle run and the data protection admin page |
| U4 u4-access-and-limits | none | Reads and claim limits only |
| U5 u5-missing-tests | U1 | Its swap and weekend-pick tests must run against U1's lock changes |

```yaml
units:
  - name: u1-removal-races
    kind: service
    depends_on: []
  - name: u2-load-and-sign-in
    kind: service
    depends_on: [u1-removal-races]
  - name: u3-removal-results
    kind: service
    depends_on: [u2-load-and-sign-in]
  - name: u4-access-and-limits
    kind: service
    depends_on: []
  - name: u5-missing-tests
    kind: service
    depends_on: [u1-removal-races]
```

## Integration Points

- Shared database functions: removal steps and lifecycle run (U1, U2, U3). Each change redefines a function from its latest definition.
- Migration numbers are one shared sequence, taken in merge order.
- Shared test lists (`test:database:*` and the shuffled run) and catalogue tests are edited by every unit that adds files or functions.
- U4 and U1 both touch checklist rules (claim limit against `checklist_add_task`).

## Parallel Opportunities

U4 has no dependency on any other unit. After U1, U5 is independent of U2 and U3. Because every unit adds migrations and edits shared test lists, units built side by side must be merged one at a time.
