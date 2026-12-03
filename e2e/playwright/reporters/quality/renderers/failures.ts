import type { ReportModel } from "./model.ts";
import { escapeCell } from "./model.ts";

const ANSI_COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

export function normalizeDisplayPath(raw: string | undefined): string {
  if (!raw) return "—";

  const slashed = raw
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/user-journeys\//g, "e2e/");
  const markers = [
    slashed.indexOf("e2e/"),
    slashed.indexOf("playwright/"),
  ].filter((index) => index >= 0);

  if (markers.length === 0) {
    const segments = slashed.split("/").filter(Boolean);
    return `${segments[segments.length - 1] ?? "—"} (outside workspace)`;
  }

  return slashed.slice(Math.min(...markers));
}

function firstErrorLine(error: string): string {
  return (error.split(/\r?\n/, 1)[0] ?? "")
    .replace(ANSI_COLOUR, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function renderFailures(model: ReportModel): string {
  const failures = [...model.summary.failures].sort(
    (left, right) =>
      right.durationMs - left.durationMs || left.title.localeCompare(right.title),
  );
  if (failures.length === 0) return "";

  const lines = [
    "## Failed tests",
    "",
    "| Test | File | Duration (ms) | Error |",
    "| --- | --- | --- | --- |",
  ];

  for (const failure of failures) {
    const error = firstErrorLine(failure.error) || "—";
    lines.push(
      `| ${escapeCell(failure.title)} | ${escapeCell(normalizeDisplayPath(failure.file))} | ${failure.durationMs} ms | ${escapeCell(error)} |`,
    );
  }

  return lines.join("\n");
}
