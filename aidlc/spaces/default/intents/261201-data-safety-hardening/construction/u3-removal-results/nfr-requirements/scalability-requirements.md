# Scalability Requirements: U3 Removal results and small leaks

## Context

Sources: NFR1 to NFR6 in `requirements.md`; the functional design (`rules.md` BR5.2). One community, a few hundred families, removals now and then; the data protection list holds the removed ones until they are anonymised or deleted.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR6.5 | The trial cap keeps the list page flat as removed families pile up | Work per read grows with the cap (10 families), not with the number of removed families; the plain check is the only per-family cost beyond it | A test with the cap plus more families: the extra families show the plain outcome |
| NFR6.6 | No family becomes impossible to process | A family past the cap whose plain outcome is "anonymise" but whose run would delete is refused once (BR5.3); the refusal carries the actual outcome and the screen is reloaded and shows the actual outcome (no new screen), so reloading the list never repeats the refusal forever | A test that runs such a family, gets the refusal, then runs it again with the actual outcome and succeeds |

## Not applicable

Scaling triggers, capacity planning and data growth: no new tables or stored data, and no hosted site yet.
