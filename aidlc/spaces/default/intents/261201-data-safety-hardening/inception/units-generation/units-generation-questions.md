# Units Generation Questions

Already settled, so not asked: one app deployed as today; one squash-merged pull request per unit-sized piece (team rules); the four suggested units in the initial request.

## Q1. [Architect] The removal, restore and load safety unit

The suggested second unit (issues #5 to #8 and #18) became much larger after the requirements added e-mail erasure with retry (FR3 to FR7, FR11). Should it stay one unit?

A. Split it in two: first the "never load again" block, restore and e-mail erasure; then the removal messages, the anonymise/delete label and the small leaks (Recommended)
B. Keep it as one unit, as originally suggested
X. Other (please specify)

[Answer]: A
