# Practices Discovery Questions: free hosting

Only what the draft and the repository could not settle. Draft: `team-practices.md`, `evidence.md`.

## Question 1: One hosted copy or a separate trial copy?
Testers could use the only hosted copy, with each change going live after your approval. Or a separate trial copy ("staging") gets changes first. Staging costs a second free database, which can also fall asleep.

A. One hosted copy only; changes go live after my approval
B. A separate trial copy first, then the testers' copy after my approval
X. Other (please specify)

[Answer]: A

## Question 2: Who says "go" for a release, and how?

A. Only me, by pressing an approve button in GitHub before the new version goes live
B. No approval step: every merge to `main` goes live automatically
X. Other (please specify)

[Answer]: A

## Question 3: How do database changes reach the hosted database?

A. Automatically, in the same GitHub release run that deploys the app (the database password is kept in GitHub's secret store)
B. I run them from my own computer just before I approve the app release
X. Other (please specify)

[Answer]: A

## Question 4: Once testers use the site, what may be merged to `main`?

A. Only finished work
B. Half-finished features may still be merged, because every release needs my approval anyway
X. Other (please specify)

[Answer]: A

## Question 5: Which of these become standing rules for the test phase?

A. Both: the hosted site holds invented data only, never real families' details; and we stay at zero cost, accepting free-tier limits (such as the database pausing) instead of upgrading
B. Only the invented-data rule
C. Only the zero-cost rule
D. Neither
X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation
Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
