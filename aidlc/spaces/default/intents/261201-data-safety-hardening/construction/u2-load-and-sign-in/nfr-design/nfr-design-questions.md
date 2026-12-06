# NFR Design Questions: U2 Spreadsheet load and sign-in after removal

No questions for the owner. The NFR requirements set measurable targets, the owner settled the visible choices in Functional Design (Q1 to Q4, all A), and the six open points from the NFR requirements review are technical choices settled from the code:

1. R-01, the time limit per deletion call: the existing 8-second limit of the admin client, no port change (reliability-design.md, R2).
2. R-02, how "already gone" is detected: a 404 answer to the delete call counts as done; every other refusal stays pending as `rejected` (reliability-design.md, R3).
3. R-03, the total wait after commit: a 20-second budget for all deletions of one action; the rest stay pending (performance-design.md, P4).
4. R-04, how the key is written: 64 hexadecimal characters (32 bytes), checked the same way by the load script and the app server (security-design.md, S1).
5. R-05, a lost or different key: always refused, never read as "no blocks"; the owner keeps a copy in the password manager (security-design.md, S2 and S3).
6. R-06, what a failed deletion logs: the existing security event line with a keyed hash of the account and the failure kind, never the address or the raw user id (observability-design.md, O3).
