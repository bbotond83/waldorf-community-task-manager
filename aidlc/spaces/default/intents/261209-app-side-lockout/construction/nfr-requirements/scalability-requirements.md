# Scalability Requirements: app-side sign-in lockout

## Sources

`requirements.md` FR1.2, FR6.1 and NFR4; answer Q4 in `nfr-requirements-questions.md`; the existing clean-up in `supabase/migrations/20261045_audit_purge_isolation.sql`.

## Requirements

| ID | Requirement | Pass / fail check |
|---|---|---|
| NFR4.5 | Design load: a community of a few hundred families, up to 50 sign-ins a minute across all addresses and 10 simultaneous attempts on one address. No load test beyond the concurrency test (Q4). | The 10-at-once database test and app test. |
| NFR4.6 | Table growth stays bounded: a locked address gets no new row, so a made-up or attacked address adds at most 5 rows per 15 minutes; the existing daily clean-up deletes rows older than 30 minutes and keeps at most 20 per address; the reserve function also trims to the newest 20 for its address, as `sign_in_attempt_record` does today. | Database test: after 25 reserve-and-fail cycles spread over time, at most 20 rows remain for the address. |
