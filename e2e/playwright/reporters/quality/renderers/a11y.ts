import type { A11yEvent } from "../schema.ts";
import type { ReportModel } from "./model.ts";
import { escapeCell } from "./model.ts";

interface RuleAggregate {
  id: string;
  impact: string;
  nodes: number;
  events: Set<A11yEvent>;
  help: string;
  helpUrl: string;
}

export function renderA11y(model: ReportModel): string {
  const { summary } = model;
  if (summary.a11y.violations <= 0) return "";

  const byRule = new Map<string, RuleAggregate>();
  for (const event of summary.a11yEvents) {
    for (const violation of event.violations) {
      const id = violation.id || "unknown-rule";
      const impact = violation.impact || "unknown";
      const key = `${id}::${impact}`;
      let current = byRule.get(key);

      if (!current) {
        current = {
          id,
          impact,
          nodes: 0,
          events: new Set<A11yEvent>(),
          help: violation.help,
          helpUrl: violation.helpUrl,
        };
        byRule.set(key, current);
      }

      current.nodes += violation.nodes;
      current.events.add(event);
    }
  }

  const rows = [...byRule.values()]
    .sort(
      (left, right) =>
        right.nodes - left.nodes ||
        right.events.size - left.events.size ||
        left.id.localeCompare(right.id),
    )
    .slice(0, 10);

  const lines = [
    "## Accessibility violations",
    "",
    "| Rule | Impact | Nodes | Checks | Reference |",
    "| --- | --- | --- | --- | --- |",
  ];

  for (const row of rows) {
    const reference = row.helpUrl
      ? `[Guidance](${row.helpUrl})`
      : row.help || "—";
    lines.push(
      `| ${escapeCell(row.id)} | ${escapeCell(row.impact)} | ${row.nodes} | ${row.events.size} | ${escapeCell(reference)} |`,
    );
  }

  if (byRule.size > 10) lines.push("| … | | | | |");
  return lines.join("\n");
}
