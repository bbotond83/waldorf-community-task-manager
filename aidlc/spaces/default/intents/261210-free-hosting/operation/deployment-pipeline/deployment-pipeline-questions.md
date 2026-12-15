# Deployment Pipeline: questions

## Already settled (not asked again)

- Strategy: direct deploy to one production site; no blue-green or canary, no staging copy.
- Gate: the owner approves each release in the `hosted-release` GitHub environment.
- Order: database migrations first, then the app; migrations are forward-only.
- App rollback: promote the previous Vercel deployment. Database problems get a new forward migration.
- Feature flags: none. Unfinished work stays on its branch.

## Q1. [operations] When the hosted smoke check fails

The smoke check runs after the new version is already live. What should the owner do when it fails?

A. Roll back first: promote the previous Vercel deployment at once, then investigate. Exception: the first release, which has no earlier version.
B. Investigate first: read the failed step, and roll back only if testers are affected.
X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
