# Scalability Design: U4 Access, privacy and helper limit

## Context

Implements NFR6.9 and NFR6.10 (`scalability-requirements.md`). One small community, run locally.

## Design

- **Reads (NFR6.9):** per-call work is two lookups (family, team); per-row work is one comparison (performance-design.md, P1). Cost grows with rows exactly as today.
- **Guard (NFR6.10):** bounded by one task: one lock and one count over at most 20 claims through the task index (performance-design.md, P2). Writes on different tasks never wait on each other.

No partitioning, caching or scaling change is needed.
