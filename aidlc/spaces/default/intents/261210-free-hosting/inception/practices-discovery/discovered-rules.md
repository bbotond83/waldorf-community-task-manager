# Discovered Rules

> Hard constraints the owner stated in the practices interview for the free-hosting test phase
> (`practices-discovery-questions.md`, Q1 to Q5). Rules already recorded in
> `aidlc/spaces/default/memory/project.md` are not repeated here.

## Mandated

- ALWAYS require the owner's GitHub approval before a release or its migrations reach the hosted site.
- ALWAYS apply database migrations in the same approved release run, before the app deploy.

## Forbidden

- NEVER put real families' or real people's details on the hosted site during the test phase.
- NEVER upgrade a hosting service to a paid plan during the test phase; accept the free-tier limits instead.
- NEVER merge unfinished work to `main` once testers use the hosted site.

## Sources

- `aidlc/spaces/default/intents/261210-free-hosting/inception/practices-discovery/practices-discovery-questions.md` (owner answers Q1 to Q5)
- `aidlc/spaces/default/memory/project.md` (`## Mandated`, `## Forbidden`, `## Deployment`)
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/business-overview.md` (no hosted site exists yet)
