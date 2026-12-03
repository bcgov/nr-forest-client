import type { LighthouseEvent } from "../schema.ts";
import type {
  LighthouseGroup,
  LighthouseMeasurement,
  ReportModel,
} from "./model.ts";
import { escapeCell } from "./model.ts";

export function formatTiming(value: number | null | undefined): string {
  if (value == null) return "N/A";
  if (value < 1) return `${Math.round(value * 1000)}ms`;
  return `${(value / 1000).toFixed(2)}s`;
}

export function normalizeLighthousePath(event: LighthouseEvent): string {
  const raw = event.finalUrl || event.url || "";
  let target = raw;

  try {
    const parsed = new URL(raw);
    target = parsed.hash ? parsed.hash.slice(1) : parsed.pathname;
  } catch {
    // A redacted pathname may not be a full URL; use it as given.
  }

  const path = target.split("?")[0].replace(/\/+$/, "");
  if (!path) return "/";
  return path.startsWith("/") ? path : `/${path}`;
}

export function formatLighthouseProfile(event: LighthouseEvent): string {
  const options = event.lighthouseOptions;
  const screen = options?.screenEmulation;
  const settings = event.lighthouseConfigSettings;
  const method =
    typeof settings?.throttlingMethod === "string" && settings.throttlingMethod
      ? settings.throttlingMethod
      : "—";

  return [
    options?.formFactor ?? "—",
    `${screen?.width ?? "—"}x${screen?.height ?? "—"}`,
    `dpr ${screen?.deviceScaleFactor ?? "—"}`,
    `(${method})`,
  ].join(" ");
}

function groupKey(event: LighthouseEvent): string {
  return [
    normalizeLighthousePath(event),
    event.scenario,
    formatLighthouseProfile(event),
  ].join("\u0000");
}

function measurementKey(event: LighthouseEvent): string {
  return [
    event.type,
    event.id,
    event.name,
    event.comparison,
    event.threshold,
    event.severity,
    event.taxonomy,
  ].join("\u0000");
}

function isLater(candidate: LighthouseEvent, current: LighthouseEvent): boolean {
  if (candidate.attempt !== current.attempt) {
    return candidate.attempt > current.attempt;
  }
  if (candidate.recordedAt !== current.recordedAt) {
    return candidate.recordedAt > current.recordedAt;
  }
  return true;
}

function toMeasurement(event: LighthouseEvent): LighthouseMeasurement {
  const isCategory = event.type === "category";
  return {
    name: event.name,
    value: isCategory ? event.value.toFixed(2) : formatTiming(event.value),
    threshold: isCategory
      ? event.threshold.toFixed(2)
      : formatTiming(event.threshold),
    result: event.passed ? "PASS" : isCategory ? "FAIL" : "WARN",
    isCategory,
  };
}

export function selectLighthouseGroups(
  events: readonly LighthouseEvent[],
): LighthouseGroup[] {
  const latestByGroup = new Map<string, Map<string, LighthouseEvent>>();

  events.forEach((event) => {
    const group = groupKey(event);
    const measurement = measurementKey(event);
    let measurements = latestByGroup.get(group);

    if (!measurements) {
      measurements = new Map<string, LighthouseEvent>();
      latestByGroup.set(group, measurements);
    }

    const current = measurements.get(measurement);
    if (!current || isLater(event, current)) {
      measurements.set(measurement, event);
    }
  });

  const groups: LighthouseGroup[] = [];
  for (const measurements of latestByGroup.values()) {
    const first = measurements.values().next().value as LighthouseEvent;
    const rows = [...measurements.values()]
      .map(toMeasurement)
      .sort(
        (left, right) =>
          Number(right.isCategory) - Number(left.isCategory) ||
          left.name.localeCompare(right.name),
      );
    const status = rows.some((row) => row.isCategory && row.result === "FAIL")
      ? "FAIL"
      : rows.some((row) => !row.isCategory && row.result === "WARN")
        ? "WARN"
        : "PASS";

    groups.push({
      path: normalizeLighthousePath(first),
      scenario: first.scenario,
      profile: formatLighthouseProfile(first),
      status,
      measurements: rows,
    });
  }

  const rank: Record<LighthouseGroup["status"], number> = {
    FAIL: 0,
    WARN: 1,
    PASS: 2,
  };
  return groups.sort(
    (left, right) =>
      rank[left.status] - rank[right.status] ||
      left.path.localeCompare(right.path) ||
      left.scenario.localeCompare(right.scenario),
  );
}

export function countLighthouseResults(groups: readonly LighthouseGroup[]): {
  categories: number;
  metrics: number;
} {
  let categories = 0;
  let metrics = 0;

  for (const group of groups) {
    for (const measurement of group.measurements) {
      if (measurement.isCategory && measurement.result === "FAIL") {
        categories += 1;
      }
      if (!measurement.isCategory && measurement.result === "WARN") {
        metrics += 1;
      }
    }
  }

  return { categories, metrics };
}

export function renderLighthouse(model: ReportModel): string {
  if (model.summary.lighthouseEvents.length === 0) return "";

  const lines = ["## Lighthouse checks"];
  for (const group of model.lighthouseGroups) {
    lines.push(
      "",
      `### ${group.path} — ${group.scenario} — ${group.profile}`,
      "",
      "| Check | Value | Threshold | Result |",
      "| --- | --- | --- | --- |",
    );
    for (const measurement of group.measurements) {
      lines.push(
        `| ${escapeCell(measurement.name)} | ${measurement.value} | ${measurement.threshold} | ${measurement.result} |`,
      );
    }
  }

  return lines.join("\n");
}
