import { countLighthouseResults } from "./lighthouse.ts";
import type { GateResult, ReportModel } from "./model.ts";
import { plural } from "./model.ts";

export function renderGate(model: ReportModel): string {
  const { summary, lighthouseGroups } = model;
  const totals = summary.totals;
  const { categories, metrics } = countLighthouseResults(lighthouseGroups);

  const runErrors = summary.run?.errors ?? [];
  const runFailed = !!summary.run?.status && summary.run.status !== "passed";
  const tests: GateResult =
    totals.failed > 0 || runFailed || runErrors.length > 0
      ? "FAIL"
      : totals.flaky > 0 || totals.skipped > 0
        ? "WARN"
        : totals.total > 0
          ? "PASS"
          : "NOT RUN";
  const accessibility: GateResult =
    summary.a11y.violations > 0
      ? "FAIL"
      : summary.a11y.checks > 0
        ? "PASS"
        : "NOT RUN";
  const uiux: GateResult =
    summary.uiux.violations > 0
      ? "FAIL"
      : summary.uiux.checks > 0
        ? "PASS"
        : "NOT RUN";
  const lighthouse: GateResult =
    categories > 0
      ? "FAIL"
      : metrics > 0
        ? "WARN"
        : summary.lighthouseEvents.length > 0
          ? "PASS"
          : "NOT RUN";

  const violationDetail = (violations: number, checks: number): string =>
    `${violations} ${plural(violations, "violation")} across ${checks} ${plural(checks, "check")}`;

  return [
    "## Gate status",
    "",
    "| Gate | Result | Detail |",
    "| --- | --- | --- |",
    `| Tests | ${tests} | ${totals.passed} passed, ${totals.flaky} flaky, ${totals.skipped} skipped |`,
    `| Accessibility | ${accessibility} | ${violationDetail(summary.a11y.violations, summary.a11y.checks)} |`,
    `| UI/UX | ${uiux} | ${violationDetail(summary.uiux.violations, summary.uiux.checks)} |`,
    `| Lighthouse | ${lighthouse} | ${summary.lighthouse.passed} passed, ${summary.lighthouse.failed} failed |`,
  ].join("\n");
}
