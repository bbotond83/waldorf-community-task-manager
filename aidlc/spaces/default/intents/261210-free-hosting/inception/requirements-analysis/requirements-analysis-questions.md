# Requirements Analysis Questions: free hosting

Settled already (not asked again): one hosted site, owner approval in GitHub per release, migrations in the same approved run before the app, only finished work merged once testers use the site, invented data only, zero cost (`practices-discovery-questions.md`, Q1 to Q5).

## Question 1: How many people will test?
The free mail service sends at most 300 e-mails a day, and the timed runs send notices to everyone affected, so the size of the test group decides whether that is enough.

A. Up to about 20 people
B. About 20 to 100 people
C. More than 100 people
X. Other (please specify)

[Answer]: A

## Question 2: Which web address should testers use?
A free address ending in `.vercel.app` costs nothing. A subdomain of the school's own domain looks more trustworthy but needs the school's domain administrator to add one record. Buying a new domain costs money, so it breaks the zero-cost rule.

A. The free `.vercel.app` address
B. A subdomain of the school's existing domain, if its administrator agrees (fall back to A otherwise)
X. Other (please specify)

[Answer]: A

## Question 3: Which address should notice e-mails come from?
Brevo sends only from an address you prove you own. Mail sent through Brevo "from" a free Gmail or similar address often lands in spam, because those providers do not let others send in their name. An address on the school's domain delivers reliably but needs the domain administrator to add a few records.

A. An address on the school's domain, with the records added by its administrator
B. A free mailbox address of mine, accepting that some notices may land in spam during the test
C. No e-mail during the test; notices only inside the app
X. Other (please specify)

[Answer]: B

## Question 4: What if the 30-day sign-out does not work on the free plan?
Today the 30-day "signed out after 30 days without use" rule is enforced by Supabase's sign-in service. As far as we know, Supabase offers that setting only on paid plans (to be confirmed against its documentation). On the free plan a session would then stay valid until the person signs out.

A. Build it into the app: the app records each person's last activity and signs them out after 30 days without use
B. Accept longer sessions during the test phase and note it in the privacy notice
X. Other (please specify)

[Answer]: A

## Question 5: Is Vercel's free plan acceptable for a school community app?
Vercel's free (Hobby) plan is meant for personal, non-commercial use. A free, nonprofit test for the school community has no income, but it is not strictly personal either. Other hosts with free plans allow this use but would need a different setup.

A. Use Vercel Hobby for the test phase; revisit before any real use
B. Choose a free host whose terms clearly allow this use, even if setup takes longer
X. Other (please specify)

[Answer]: A

## Question 6: How should testers see the privacy notice?
The notice says the data is invented, what the test records (for example sign-in attempts and e-mail addresses used for test accounts), how long it is kept, and whom to contact. The contact is a role and an address kept in the hosting settings, never a real name in the repository.

A. A notice page linked from the sign-in screen, which testers accept once on their first sign-in
B. A notice page linked from the sign-in screen and the footer, with no acceptance step
X. Other (please specify)

[Answer]: A

## Question 7 (follow-up from review): Real tester e-mail addresses
About 20 real testers need a working e-mail address, which conflicts with "invented data only".

A. Narrow exception: each tester's own e-mail address is the only real detail; deleted at the end of the test; stated in the privacy notice
B. Testers use a separate throwaway address made for the test
C. No real addresses; shared invented logins only
X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

- Up to about 20 testers, so Brevo's 300 e-mails a day is enough.
- Testers use the free `.vercel.app` address.
- Notices come from the owner's free mailbox, verified in Brevo; some may land in spam during the test.
- Supabase confirms the inactivity timeout is a paid-plan feature, so the app enforces "signed out after 30 days without use" itself.
- Vercel Hobby is used for the test phase and revisited before any real use.
- A Hungarian privacy notice page, linked from the sign-in screen, which each tester accepts once on first sign-in.

Does this all look correct before I generate the requirements artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
