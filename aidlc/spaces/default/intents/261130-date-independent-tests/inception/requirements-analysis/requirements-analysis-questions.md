# Requirements Analysis Questions

## Q1. [quality engineer] How far must the moved-clock proof reach?

The open-issues plan says the full local check must pass with the clock moved past 2027-06-30; your task asks for the database tests only. No way to fake the date exists yet, and faking it in the browser tests is harder.

A. Database tests only with the clock moved; browser tests are fixed too, but proven by a normal run and review
B. Database tests and browser tests both with the clock moved
C. The whole local check (every step) with the clock moved
X. Other (please specify)

[Answer]: A

## Q2. [quality engineer] Should the moved-clock run stay in the project afterwards?

It decides whether this is a one-time proof or a guard against new date-dependent tests.

A. Keep it as a command anyone can run by hand
B. Keep it and also run it automatically in the weekly check on GitHub
C. Use it once as proof and do not keep it
X. Other (please specify)

[Answer]: A

## Q3. [product owner] Should the open-issues plan document go into this pull request?

`aidlc/spaces/default/knowledge/documents/ovis-tabla-open-issues-plan.md` is the input for this work and is not yet saved in git.

A. Yes, include it in this pull request
B. No, leave it uncommitted
X. Other (please specify)

[Answer]: A

## Q4. [quality engineer] How should the full test runs that empty the local app's data (`public`) be handled?

Added after the review of the requirements.

A. Ask before each run that wipes local app data
B. Allow it for all runs needed by this work
C. Never wipe it; use only the spare test copies
X. Other (please specify)

[Answer]: A

## Q5. [product owner] May the script that creates the sample (seed) data change?

Added after the review of the requirements.

A. Keep it unchanged; only the tests change
B. It may change, which also changes the local sample data
X. Other (please specify)

[Answer]: A

## Q6. [product owner] Should the three screenshot scripts that the automatic checks do not run be fixed too?

Added after the review of the requirements.

A. Leave them as follow-up work
B. Fix them in this work
X. Other (please specify)

[Answer]: B

## Q7. [quality engineer] What should the sample-data test prove once the sample school year has ended?

Added after the second review. The test expects six weekend picks, but the unchanged sample data makes picks only for weeks after today.

A. Work out the expectation from today's date: check the picks while future weekends remain, expect none afterwards, and record that the check lapses
B. Keep the full check by running this test as if inside the sample year
C. Allow the sample-data script to change
X. Other (please specify)

[Answer]: A
