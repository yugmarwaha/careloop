# Browser tests

Playwright runs these checks in CI with synthetic API responses. See the [frontend commands](../README.md#check-it).

| File | Coverage |
| --- | --- |
| `sign-in.pw.ts`, `sign-in-states.pw.ts` | Sign-in, autofill, redirects, errors, retries and the signed-in notification. |
| `patient-header.pw.ts`, `patient-chart.pw.ts` | Staff navigation, list alignment, directory search, empty card spacing, responsive rows, chart loading, tab alignment, chart positions at four widths through loading, refusals and closed panels, chart interactions and Spotlight search with controlled loading, retry, source links and focus for both staff roles. |
| `admin.pw.ts` | Shared admin and account alignment, inline creation on phones, pending assignments, keyboard confirmation, and controls that stay put through validation, saving, failure and success at four widths in both languages. |
| `account.pw.ts` | Sidebar alignment across roles and widths, keyboard navigation, account preferences, password validation, saving and retry. |
| `controls.pw.ts` | Dropdown, button and calendar sizes and behavior, and the invalid field's edge, that hold on every screen. |
| `my-health.pw.ts` | Category navigation at phone width and printed coverage of all categories. |
| `portal-home.pw.ts` | Portal heading alignment through loading and retry, keyboard navigation, document cards and the two-step concern dialog. |
| `portal-stability.pw.ts` | Positions of the Home illustration, My health filter, concern dialog and item and document cards through every state, at seven sizes in both languages. |
| `reader-controls.pw.ts` | Staff Reader keyboard navigation, inline replies on a phone in dark mode, and portal visibility confirmation, retry and restoration. |
