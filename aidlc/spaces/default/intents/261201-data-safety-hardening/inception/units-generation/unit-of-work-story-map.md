# Requirement to Unit Map

No `stories` were written, so rows are keyed by functional requirement from `requirements.md`. No `components` or `decisions` documents exist.

| ID | Unit | Also touches |
|---|---|---|
| FR1.1 | U1 u1-removal-races | |
| FR1.2 | U1 u1-removal-races | |
| FR1.3 | U1 u1-removal-races | |
| FR1.4 | U1 u1-removal-races | |
| FR1.5 | U1 u1-removal-races | |
| FR1.6 | U1 u1-removal-races | |
| FR1.7 | U1 u1-removal-races | |
| FR2.1 | U1 u1-removal-races | |
| FR2.2 | U1 u1-removal-races | |
| FR2.3 | U1 u1-removal-races | |
| FR2.4 | U1 u1-removal-races | |
| FR3.1 | U2 u2-load-and-sign-in | |
| FR3.2 | U2 u2-load-and-sign-in | |
| FR3.3 | U2 u2-load-and-sign-in | |
| FR3.4 | U2 u2-load-and-sign-in | |
| FR3.5 | U2 u2-load-and-sign-in | |
| FR4.1 | U2 u2-load-and-sign-in | |
| FR4.2 | U2 u2-load-and-sign-in | |
| FR4.3 | U2 u2-load-and-sign-in | |
| FR4.4 | U2 u2-load-and-sign-in | |
| FR4.5 | U2 u2-load-and-sign-in | |
| FR5.1 | U2 u2-load-and-sign-in | |
| FR5.2 | U2 u2-load-and-sign-in | |
| FR5.3 | U2 u2-load-and-sign-in | |
| FR5.4 | U2 u2-load-and-sign-in | |
| FR5.5 | U2 u2-load-and-sign-in | |
| FR5.6 | U2 u2-load-and-sign-in | |
| FR5.7 | U2 u2-load-and-sign-in | |
| FR5.8 | U2 u2-load-and-sign-in | |
| FR5.9 | U2 u2-load-and-sign-in | |
| FR6.1 | U3 u3-removal-results | |
| FR6.2 | U3 u3-removal-results | |
| FR6.3 | U3 u3-removal-results | |
| FR6.4 | U3 u3-removal-results | |
| FR7.1 | U3 u3-removal-results | |
| FR7.2 | U3 u3-removal-results | |
| FR7.3 | U3 u3-removal-results | |
| FR8.1 | U4 u4-access-and-limits | |
| FR8.2 | U4 u4-access-and-limits | |
| FR9.1 | U4 u4-access-and-limits | |
| FR9.2 | U4 u4-access-and-limits | |
| FR9.3 | U4 u4-access-and-limits | |
| FR9.4 | U4 u4-access-and-limits | |
| FR10.1 | U4 u4-access-and-limits | |
| FR10.2 | U4 u4-access-and-limits | |
| FR11.1 | U3 u3-removal-results | |
| FR11.2 | U3 u3-removal-results | |
| FR11.3 | U3 u3-removal-results | |
| FR12.1 | U5 u5-missing-tests | |
| FR12.2 | U5 u5-missing-tests | |
| FR12.3 | U5 u5-missing-tests | |
| FR12.4 | U5 u5-missing-tests | |
| FR12.5 | U5 u5-missing-tests | |
| FR13.1 | U5 u5-missing-tests | |
| FR13.2 | U5 u5-missing-tests | |

## Order Within Each Unit

- U1: removal races (FR1), then lock order (FR2).
- U2: the re-load block (FR3) first, then erasure (FR5), then restore (FR4).
- U3: messages (FR6), label (FR7), leaks (FR11).
- U4: coordinator tests (FR8), notes (FR9), helper limit (FR10).
- U5: two-at-once (FR12), clock change (FR13).

## Coverage

All 55 functional sub-requirements are assigned, and every unit has rows. NFR1 to NFR6 apply to every unit.
