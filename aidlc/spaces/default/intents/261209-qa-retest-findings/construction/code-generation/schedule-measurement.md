# Unfiltered /teacher/schedule measurement (FR3, read-only)

QA stack, fictitious data (4,020 tasks), viewport 390x844, teacher-1, measured 2026-12-09.

| Browser | Entries (table rows) | Page elements | HTML size | Page load | Accessibility scan | Serious/critical findings |
|---|---|---|---|---|---|---|
| Chromium | 2,842 | 119,950 | 14.95 MB | 2.1 s | 191 s | none |
| Mobile Chrome | 2,842 | 119,950 | 14.95 MB | 1.7 s | 214 s | none |
| Firefox | 2,842 | not captured | not captured | not captured | did not finish; the 5-minute limit closed the page | not captured |

Reading: the page loads fast but ships every entry twice (table plus card list), about 120,000 elements. The scan takes over 3 minutes against a 30-second test limit. No accessibility violations were found where the scan finished, so the failure is page weight (a real performance and accessibility-tooling problem), not a rules violation.
