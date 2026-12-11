import type { QualitySummary } from "../aggregate.ts";

import { renderA11y } from "./a11y.ts";
import { renderFailures } from "./failures.ts";
import { renderGate } from "./gate.ts";
import { countLighthouseResults, renderLighthouse, selectLighthouseGroups } from "./lighthouse.ts";
import type { ReportModel, Verdict } from "./model.ts";
import { plural } from "./model.ts";
import { renderSummary } from "./summary.ts";
import { renderUiux } from "./uiux.ts";

export const SECTION_ORDER = [
  "summary",
  "failures",
  "a11y",
  "uiux",
  "lighthouse",
  "gate",
] as const;

export type SectionName = (typeof SECTION_ORDER)[number];

export const renderers: Record<SectionName, (model: ReportModel) => string> = {
  summary: renderSummary,
  failures: renderFailures,
  a11y: renderA11y,
  uiux: renderUiux,
  lighthouse: renderLighthouse,
  gate: renderGate,
};

export function computeVerdict(
  summary: QualitySummary,
  groups: ReportModel["lighthouseGroups"],
): Verdict {
  const { categories, metrics } = countLighthouseResults(groups);
  const failedTests = summary.totals.failed;
  const a11yViolations = summary.a11y.violations;
  const uiuxViolations = summary.uiux.violations;
  const flaky = summary.totals.flaky;
  const skipped = summary.totals.skipped;
  const runErrors = summary.run?.errors ?? [];
  const runFailed =
    !!summary.run?.status && summary.run.status !== "passed";

  const causes: string[] = [];
  if (failedTests > 0) {
    causes.push(`${failedTests} failed ${plural(failedTests, "test")}`);
  }
  if (runFailed) {
    causes.push(`Playwright run ${summary.run?.status}`);
  }
  if (runErrors.length > 0) {
    causes.push(`${runErrors.length} global ${plural(runErrors.length, "error")}`);
  }
  if (a11yViolations > 0) {
    causes.push(
      `${a11yViolations} accessibility ${plural(a11yViolations, "violation")}`,
    );
  }
  if (uiuxViolations > 0) {
    causes.push(`${uiuxViolations} UI/UX ${plural(uiuxViolations, "violation")}`);
  }
  if (categories > 0) {
    causes.push(`${categories} Lighthouse ${plural(categories, "category", "categories")}`);
  }
  if (flaky > 0) causes.push(`${flaky} flaky ${plural(flaky, "test")}`);
  if (skipped > 0) causes.push(`${skipped} skipped ${plural(skipped, "test")}`);
  if (metrics > 0) {
    causes.push(`${metrics} Lighthouse timing ${plural(metrics, "metric")}`);
  }

  const hardFail =
    failedTests > 0 ||
    a11yViolations > 0 ||
    uiuxViolations > 0 ||
    categories > 0 ||
    runFailed ||
    runErrors.length > 0;
  const advisory = flaky > 0 || skipped > 0 || metrics > 0;
  const ran =
    summary.totals.total > 0 ||
    summary.a11y.checks > 0 ||
    summary.uiux.checks > 0 ||
    summary.lighthouseEvents.length > 0 ||
    runFailed ||
    runErrors.length > 0;

  if (hardFail) return { status: "FAIL", reason: causes.join(", ") };
  if (advisory) {
    const advice = metrics > 0 ? "timing checks are advisory" : "review the skipped tests";
    return {
      status: "WARN",
      reason: causes.length > 0 ? `${causes.join(", ")}; ${advice}` : advice,
    };
  }
  if (ran) return { status: "PASS", reason: "all gates passed" };
  return { status: "NOT RUN", reason: "no gates ran" };
}

export function buildReportModel(summary: QualitySummary): ReportModel {
  const lighthouseGroups = selectLighthouseGroups(summary.lighthouseEvents);
  return {
    summary,
    lighthouseGroups,
    verdict: computeVerdict(summary, lighthouseGroups),
  };
}

export function renderQualityMarkdown(data: QualitySummary): string {
  const model = buildReportModel(data);
  return SECTION_ORDER.map((name) => renderers[name](model))
    .filter((section) => section.length > 0)
    .join("\n\n");
}
