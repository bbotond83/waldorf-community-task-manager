# NFR Design Questions: U1 Removal races and lock order

## Why there are no questions

Every NFR for this unit already has a measurable target and a chosen mechanism in `performance-requirements.md`, `security-requirements.md`, `scalability-requirements.md`, `reliability-requirements.md`, `observability-requirements.md` and `tech-stack-decisions.md`, built on the decisions in `functional-spec.md`. The app runs only on the owner's computer, with no hosting, caching tier, scaling or monitoring service to choose. The three small points left open by the NFR review are settled here from the code, not by the owner (see `performance-design.md`, `scalability-design.md` and `security-design.md`).

No `[Answer]:` is open.
