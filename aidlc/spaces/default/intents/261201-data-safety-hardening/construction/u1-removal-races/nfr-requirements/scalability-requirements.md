# Scalability Requirements: U1 Removal races and lock order

## Context

Sources: NFR2 in `requirements.md` (forced two-at-once tests), the functional design (`functional-spec.md` D1, D3; `rules.md` BR1.1, BR4.1, BR4.2). One community, a few hundred families, people acting at the same moment now and then. Scale here means concurrency, not volume.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR2.1 | Two-at-once safety is proved with forced overlap | Each FR1 and FR2 case holds one action at the real overlapping point while the other starts, or runs each order on purpose; for FR2, a test in which one side takes all its locks before the other starts does not count | Test review at code generation against the functional design's test table |
| NFR2.2 | Shared locks never block each other | Two commands naming the same family, or a family's own commands, never wait for one another | A forced test with two named commands on the same family while no removal runs: both complete without waiting |
| NFR2.3 | No deadlock on any covered path | No `40P01` in any FR1 or FR2 test, in both orders | The forced-overlap tests |
| NFR2.4 | The number of named families per command stays small | Every command except the to-do pull names one or two families; the pull is capped at 50 (NFR5.8 in `security-requirements.md`) | The NFR5.8 test |
| NFR2.5 | Each deadlock is reproduced before it is fixed | For FR2.1 and FR2.3, the forced test fails against the current code with a deadlock, and the rows each side waited on are written into the code generation notes, before the fix is applied | Code generation summary (moved here from observability; it belongs with the forced-overlap requirement) |

## Capacity

No change to data growth. The wider removal lock set grows with the family's open requests; NFR6.2 in `performance-requirements.md` bounds it.
