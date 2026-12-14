import type { ReportModel } from "./model.ts";
import { escapeCell } from "./model.ts";

const SEVERITY_RANK: Record<string, number> = {
  critical: 0,
  major: 1,
  minor: 2,
  info: 3,
};

export function renderUiux(model: ReportModel): string {
  const { summary } = model;
  if (summary.uiux.violations <= 0) return "";

  const violations = summary.uiuxEvents
    .filter((event) => event.event === "violation")
    .sort(
      (left, right) =>
        (SEVERITY_RANK[left.severity ?? "info"] ?? 4) -
          (SEVERITY_RANK[right.severity ?? "info"] ?? 4) ||
        left.feature.localeCompare(right.feature) ||
        left.scenario.localeCompare(right.scenario) ||
        left.property.localeCompare(right.property),
    );

  const lines = [
    "## UI/UX violations",
    "",
    "| Check | Element | Expected | Actual | Result |",
    "| --- | --- | --- | --- | --- |",
  ];

  for (const event of violations) {
    const check = `${event.taxonomy} / ${event.property} (${event.severity ?? "—"})`;
    const element = event.selector
      ? `${event.element} (${event.selector})`
      : event.element;
    const expected = event.expected === null ? "—" : event.expected;
    lines.push(
      `| ${escapeCell(check)} | ${escapeCell(element)} | ${escapeCell(expected)} | ${escapeCell(event.actual)} | FAIL |`,
    );
  }

  return lines.join("\n");
}
