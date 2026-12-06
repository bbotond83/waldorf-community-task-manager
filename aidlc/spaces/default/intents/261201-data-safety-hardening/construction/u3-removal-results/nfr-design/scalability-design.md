# Scalability Design: U3 Removal results and small leaks

## Context

Sources: `scalability-requirements.md` (NFR6.5, NFR6.6). The community is a few hundred families at most; the design bounds the trial instead of scaling it out.

## Design

| NFR | Design |
|---|---|
| NFR6.5 | The trial count per read is capped at 10 families, taken in a fixed order (newest removal first, as BR5.2 says; the cap applies after the filter to families whose plain outcome is "anonymise") so the same families are predicted on every read. Cost grows with the cap, not with the number of removed families. |
| NFR6.6 | A family past the cap shows the plain outcome. If its real outcome differs, the run is refused once with the actual outcome in the answer. The refusal answer's actual outcome is carried back to the screen (shown in the refusal message and used as the expected outcome of the next form), because a reloaded list would run no trial for that family and show the plain outcome again. No new screen. |

## Not chosen

- Background prediction jobs or stored predictions: no queue exists and a stored value can go stale.
