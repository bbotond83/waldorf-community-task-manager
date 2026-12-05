# Risk and Sequencing Rationale

A Bolt is one build pass over a piece of the work, ending in something that runs. Sources: `requirements.md`, `unit-of-work-dependency.md`.

## Heuristic

Risk first (Q1: U1, U2, U3, U4, U5). No scoring model.

- U1 is the least certain (lock design) and later units redefine the same functions.
- U2 holds the block needed before real data, and comes as early as its dependency allows.
- U3 builds on U2's lifecycle changes.
- U4 is independent; placing it fourth keeps one branch open at a time.
- U5 runs last so its tests exercise the final behaviour, including U4's helper limit.

The order respects the dependency graph.

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| A lock change breaks existing timing tests or adds a deadlock | Medium | High | Follow the team lock order; no wrapper standing locks; forced two-at-once tests |
| U2 is too large for one pull request | Medium | Medium | Ship FR3 first as its own pull request |
| Erasing addresses breaks restore or leaves copies behind | Medium | High | FR5.5 lists every storage place; FR5.9 runs the real sequence |
| A later migration overwrites an earlier unit's function change | Low | High | Always start from the latest definition; one branch at a time |
| Weekly plan usage limit interrupts a Bolt | Medium | Low | Choose the model per unit; pause between Bolts |
