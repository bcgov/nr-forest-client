import type { ReportModel } from "./model.ts";

export function formatRunDuration(durationMs: number): string {
  if (durationMs <= 0) return "0s";
  if (durationMs < 1000) return "<1s";
  if (durationMs < 3_600_000) {
    const minutes = Math.floor(durationMs / 60_000);
    const seconds = Math.floor((durationMs % 60_000) / 1000);
    return `${minutes}m ${seconds}s`;
  }
  const hours = Math.floor(durationMs / 3_600_000);
  const minutes = Math.floor((durationMs % 3_600_000) / 60_000);
  return `${hours}h ${minutes}m`;
}

export function formatGeneratedAt(generatedAt: string): string {
  const parsed = new Date(generatedAt);
  if (Number.isNaN(parsed.getTime())) return "—";
  const iso = parsed.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export function renderSummary(model: ReportModel): string {
  const { summary, verdict } = model;
  const totals = summary.totals;

  return [
    "# Quality summary",
    "",
    `**VERDICT: ${verdict.status}** — ${verdict.reason}.`,
    "",
    "| Metric | Value |",
    "| --- | ---: |",
    `| Tests | ${totals.total} |`,
    `| Passed | ${totals.passed} |`,
    `| Failed | ${totals.failed} |`,
    `| Flaky | ${totals.flaky} |`,
    `| Skipped | ${totals.skipped} |`,
    `| Duration | ${formatRunDuration(totals.durationMs)} |`,
    "",
    `Generated at: ${formatGeneratedAt(summary.generatedAt)}`,
  ].join("\n");
}
