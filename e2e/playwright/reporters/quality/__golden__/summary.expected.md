# Quality summary

**VERDICT: FAIL** — 1 failed test, 2 accessibility violations, 1 UI/UX violation, 1 Lighthouse category, 1 flaky test, 1 skipped test, 2 Lighthouse timing metrics.

| Metric | Value |
| --- | ---: |
| Tests | 5 |
| Passed | 2 |
| Failed | 1 |
| Flaky | 1 |
| Skipped | 1 |
| Duration | 1m 5s |

Generated at: 2026-11-26 12:00 UTC

## Failed tests

| Test | File | Duration (ms) | Error |
| --- | --- | --- | --- |
| search.feature > finds a record | e2e/search.feature | 3210 ms | locator.resolve: expected visible \| timeout |

## Accessibility violations

| Rule | Impact | Nodes | Checks | Reference |
| --- | --- | --- | --- | --- |
| color-contrast | serious | 4 | 1 | [Guidance](https://dequeuniversity.com/rules/axe/4.10/color-contrast) |
| image-alt | critical | 2 | 1 | Images must have alternate text |

## UI/UX violations

| Check | Element | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| spacing / margin (major) | header (#root header) | 1rem | 2rem | FAIL |

## Lighthouse checks

### /home — audits the home page — mobile 412x823 dpr 1.75 (simulate)

| Check | Value | Threshold | Result |
| --- | --- | --- | --- |
| Performance | 0.85 | 0.90 | FAIL |
| CLS | 200ms | 100ms | WARN |
| LCP | 3.00s | 2.50s | WARN |

### /home — audits the dashboard — mobile 412x823 dpr 1.75 (simulate)

| Check | Value | Threshold | Result |
| --- | --- | --- | --- |
| Performance | 0.94 | 0.90 | PASS |
| LCP | 1.70s | 2.50s | PASS |

## Gate status

| Gate | Result | Detail |
| --- | --- | --- |
| Tests | FAIL | 2 passed, 1 flaky, 1 skipped |
| Accessibility | FAIL | 2 violations across 1 check |
| UI/UX | FAIL | 1 violation across 2 checks |
| Lighthouse | FAIL | 4 passed, 4 failed |