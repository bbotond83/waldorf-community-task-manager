# Environment Provisioning: questions

## Already settled (not asked again)

- Environments: one hosted site (Production) plus the local stack; no staging copy.
- Method: no infrastructure code; the owner set up each provider by hand from `docs/hosting-runbook.md`.
- Evidence rule: a hosted setting counts as verified only after it is exercised against the real service. Until then it is listed as outstanding.
- Switch: `HOSTED_RELEASE_ENABLED` stays unset until Deployment Execution.

## Q1. [infrastructure] Mail provider changed from Brevo to Gmail

During setup the owner chose to send notice and password-reset e-mail through the owner's own Gmail account (SMTP, app password, about 500 e-mails a day) because Brevo rewrites or spam-filters mail sent from a free Gmail address. The approved Infrastructure Specification and several earlier records still name Brevo. How should this be recorded?

A. Record it as a deviation in the environment inventory now, and correct the earlier records (infrastructure specification, requirements, tech-stack decisions) in one pass during this stage.
B. Record it as a deviation in the environment inventory only; leave the earlier records as history.
X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

Does this all look correct before I generate the artifacts?

- Looks correct
- Request changes

[Answer]: Looks correct
