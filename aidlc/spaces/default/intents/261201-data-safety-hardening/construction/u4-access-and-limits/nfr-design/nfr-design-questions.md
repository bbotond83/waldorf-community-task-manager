# NFR Design Questions: U4 Access, privacy and helper limit

No questions for the owner. The NFR requirements set measurable targets, the owner settled the visible choices in Functional Design (Q1 A, Q2 A), and the open points from the NFR review are technical choices settled from the code:

1. How the catalogue check tells note readers from note writers: a pinned list (security-design.md, S4).
2. The exact refusal each guard test asserts: from the existing refusal calls (security-design.md, S6).
3. The version number on a row: accepted residual risk (security-design.md, S3).
4. Seed re-run: fixed in the seed, not in the guard (reliability-design.md, R3).
5. `src/data/notification-use-cases.test.ts`: no change (security-design.md, S5).
