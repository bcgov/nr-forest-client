import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import type { QualitySummary } from "./aggregate.ts";
import type { LighthouseEvent, UiuxEvent } from "./schema.ts";

import { normalizeDisplayPath } from "./renderers/failures.ts";
import { escapeCell } from "./renderers/model.ts";
import {
  buildReportModel,
  renderQualityMarkdown,
  SECTION_ORDER,
} from "./renderers/index.ts";
import {
  formatTiming,
  selectLighthouseGroups,
} from "./renderers/lighthouse.ts";
import { formatGeneratedAt, formatRunDuration } from "./renderers/summary.ts";

const GOLDEN_DIR = path.resolve(
  process.cwd(),
  "playwright/reporters/quality/__golden__",
);

function fixture(name: string): QualitySummary {
  return JSON.parse(
    fs.readFileSync(path.join(GOLDEN_DIR, `input-${name}.json`), "utf8"),
  ) as QualitySummary;
}

function expected(name: string): string {
  return fs.readFileSync(path.join(GOLDEN_DIR, name), "utf8");
}

const lighthouseBase = {
  schemaVersion: 1,
  kind: "lighthouse",
  feature: "lighthouse.feature",
  scenario: "audits the home page",
  attempt: 0,
  recordedAt: "2026-11-26T12:00:00.000Z",
  type: "metric",
  id: "lcp",
  name: "LCP",
  value: 2100,
  threshold: 2500,
  comparison: "<=",
  passed: true,
  severity: "info",
  taxonomy: "web-vitals",
  url: "https://example.gov.bc.ca/#/home?source=audit",
  finalUrl: "https://example.gov.bc.ca/#/home?source=audit",
  lighthouseOptions: {
    formFactor: "mobile" as const,
    screenEmulation: { width: 412, height: 823, deviceScaleFactor: 1.75 },
  },
  lighthouseConfigSettings: { throttlingMethod: "simulate" },
} satisfies LighthouseEvent;

test("full summary matches the golden markdown", () => {
  assert.equal(
    renderQualityMarkdown(fixture("with-events")),
    expected("summary.expected.md"),
  );
});

test("empty run matches the golden markdown with only the gate H2", () => {
  const markdown = renderQualityMarkdown(fixture("empty"));
  assert.equal(markdown, expected("summary-empty.expected.md"));
  assert.equal(markdown.match(/^# Quality summary$/gm)?.length, 1);
  assert.deepEqual([...markdown.matchAll(/^## (.+)$/gm)].map((m) => m[1]), [
    "Gate status",
  ]);
  assert.equal(
    (markdown.match(/^\| (Tests|Accessibility|UI\/UX|Lighthouse) \| NOT RUN \|/gm) ?? [])
      .length,
    4,
  );
  assert.equal(markdown.includes("No checks recorded"), false);
  assert.match(markdown, /^\*\*VERDICT: NOT RUN\*\* — no gates ran\.$/m);
});

test("section order is summary, failures, a11y, uiux, lighthouse, gate", () => {
  assert.deepEqual([...SECTION_ORDER], [
    "summary",
    "failures",
    "a11y",
    "uiux",
    "lighthouse",
    "gate",
  ]);
  const markdown = renderQualityMarkdown(fixture("with-events"));
  assert.deepEqual([...markdown.matchAll(/^## (.+)$/gm)].map((m) => m[1]), [
    "Failed tests",
    "Accessibility violations",
    "UI/UX violations",
    "Lighthouse checks",
    "Gate status",
  ]);
  assert.equal(/^#### /m.test(markdown), false);
  assert.equal(/^---$/m.test(markdown), false);
});

test("first screen has one H1, verdict, the six-row totals table and no banned copy", () => {
  const markdown = renderQualityMarkdown(fixture("with-events"));
  assert.equal(markdown.match(/^# Quality summary$/gm)?.length, 1);
  assert.match(markdown, /^\*\*VERDICT: FAIL\*\* — /m);
  assert.match(markdown, /^\| Metric \| Value \|$/m);
  assert.match(markdown, /^\| --- \| ---: \|$/m);
  for (const row of [
    "| Tests | 5 |",
    "| Passed | 2 |",
    "| Failed | 1 |",
    "| Flaky | 1 |",
    "| Skipped | 1 |",
    "| Duration | 1m 5s |",
  ]) {
    assert.ok(markdown.includes(row), `${row} is missing`);
  }
  assert.match(markdown, /^Generated at: 2026-11-26 12:00 UTC$/m);

  for (const banned of [
    "No checks recorded",
    "# Test Summary",
    "Other failed tests",
    "Checks executed",
    "Total violations",
    "Flaky (passed after retry)",
    "#### Failures in",
    "## Top accessibility violations",
    "## Lighthouse Quality Report",
    "## UI/UX Report Summary",
  ]) {
    assert.equal(markdown.includes(banned), false, `banned copy: ${banned}`);
  }
  for (const prefix of ["/Users/", "/home/", "C:\\", "worktrees/"]) {
    assert.equal(markdown.includes(prefix), false, `absolute path: ${prefix}`);
  }
  assert.equal(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(markdown), false);
});

test("formatRunDuration follows the redesign cases", () => {
  assert.equal(formatRunDuration(0), "0s");
  assert.equal(formatRunDuration(1), "<1s");
  assert.equal(formatRunDuration(999), "<1s");
  assert.equal(formatRunDuration(1000), "0m 1s");
  assert.equal(formatRunDuration(65432), "1m 5s");
  assert.equal(formatRunDuration(3_600_000), "1h 0m");
  assert.equal(formatRunDuration(3_661_000), "1h 1m");
});

test("formatGeneratedAt derives UTC from the supplied timestamp only", () => {
  assert.equal(formatGeneratedAt("2026-11-26T12:00:00.000Z"), "2026-11-26 12:00 UTC");
  assert.equal(formatGeneratedAt("bad timestamp"), "—");
});

test("formatTiming keeps the Cypress millisecond and second split", () => {
  assert.equal(formatTiming(null), "N/A");
  assert.equal(formatTiming(undefined), "N/A");
  assert.equal(formatTiming(0.2), "200ms");
  assert.equal(formatTiming(2100), "2.10s");
});

test("normalizeDisplayPath never prints an absolute path", () => {
  assert.equal(normalizeDisplayPath(""), "—");
  assert.equal(normalizeDisplayPath(undefined), "—");
  assert.equal(
    normalizeDisplayPath(
      "/Users/pcruz/Worktrees/bcgov/nr-waste-plus/feat-playwright-bdd-migration/e2e/search.feature",
    ),
    "e2e/search.feature",
  );
  assert.equal(
    normalizeDisplayPath("C:\\repo\\playwright\\a.feature"),
    "playwright/a.feature",
  );
  assert.equal(
    normalizeDisplayPath("./user-journeys/playwright/x.feature"),
    "e2e/playwright/x.feature",
  );
  assert.equal(
    normalizeDisplayPath("/tmp/orphan.feature"),
    "orphan.feature (outside workspace)",
  );
});

test("failed-test errors drop ANSI colour codes", () => {
  const base = fixture("with-events");
  const summary: QualitySummary = {
    ...base,
    failures: [
      { ...base.failures[0], error: "\u001b[31mError: visible\u001b[39m" },
    ],
  };
  const markdown = renderQualityMarkdown(summary);
  assert.match(
    markdown,
    /^\| search\.feature > finds a record \| e2e\/search\.feature \| 3210 ms \| Error: visible \|$/m,
  );
  assert.equal(markdown.includes("\u001b["), false);
});

test("verdict FAIL lists every contributing cause in order", () => {
  const verdict = buildReportModel(fixture("with-events")).verdict;
  assert.equal(verdict.status, "FAIL");
  assert.equal(
    verdict.reason,
    "1 failed test, 2 accessibility violations, 1 UI/UX violation, " +
      "1 Lighthouse category, 1 flaky test, 1 skipped test, 2 Lighthouse timing metrics",
  );
});

test("verdict WARN covers flaky tests and advisory timing metrics", () => {
  const empty = fixture("empty");
  const summary: QualitySummary = {
    ...empty,
    totals: { ...empty.totals, total: 1, flaky: 1 },
    lighthouse: { checks: 1, passed: 0, failed: 1 },
    lighthouseEvents: [{ ...lighthouseBase, value: 3000, passed: false }],
  };
  const model = buildReportModel(summary);
  assert.equal(model.verdict.status, "WARN");
  assert.match(model.verdict.reason, /^1 flaky test, 1 Lighthouse timing metric; timing checks are advisory$/);
  const markdown = renderQualityMarkdown(summary);
  assert.equal(markdown.includes("| LCP | 3.00s | 2.50s | FAIL |"), false);
  assert.match(markdown, /\| LCP \| 3\.00s \| 2\.50s \| WARN \|/);
});

test("verdict PASS is used when at least one gate ran clean", () => {
  const empty = fixture("empty");
  const summary: QualitySummary = {
    ...empty,
    totals: { ...empty.totals, total: 2, passed: 2 },
  };
  const verdict = buildReportModel(summary).verdict;
  assert.equal(verdict.status, "PASS");
  assert.equal(verdict.reason, "all gates passed");
});

test("gate status always prints exactly four rows", () => {
  for (const name of ["empty", "with-events"]) {
    const markdown = renderQualityMarkdown(fixture(name));
    const rows = [...markdown.matchAll(/^\| (Tests|Accessibility|UI\/UX|Lighthouse) \| (PASS|WARN|FAIL|NOT RUN) \|/gm)];
    assert.equal(rows.length, 4, `${name} gate rows`);
  }
  const markdown = renderQualityMarkdown(fixture("with-events"));
  assert.match(markdown, /^\| Tests \| FAIL \| 2 passed, 1 flaky, 1 skipped \|$/m);
  assert.match(markdown, /^\| Accessibility \| FAIL \| 2 violations across 1 check \|$/m);
});

test("Lighthouse dedupe keeps the highest attempt", () => {
  const first = { ...lighthouseBase, attempt: 0, recordedAt: "2026-11-26T12:00:00.000Z", value: 2100, passed: true };
  const retry = {
    ...lighthouseBase,
    attempt: 1,
    recordedAt: "2026-11-26T12:00:01.000Z",
    value: 3000,
    passed: false,
  };
  const [group] = selectLighthouseGroups([first, retry]);
  assert.equal(group.measurements.length, 1);
  assert.equal(group.measurements[0].value, "3.00s");
  assert.equal(group.measurements[0].result, "WARN");
});

test("Lighthouse dedupe breaks attempt ties by latest recordedAt", () => {
  const early = { ...lighthouseBase, attempt: 0, recordedAt: "2026-11-26T12:00:00.000Z", value: 1000 };
  const late = { ...lighthouseBase, attempt: 0, recordedAt: "2026-11-26T12:00:09.000Z", value: 1700 };
  const [group] = selectLighthouseGroups([late, early]);
  assert.equal(group.measurements[0].value, "1.70s");
});

test("two scenarios on one path yield two groups and one category row each", () => {
  const markdown = renderQualityMarkdown(fixture("with-events"));
  const sections = markdown.split(/^### /m).slice(1);
  assert.equal(sections.length, 2);
  for (const section of sections) {
    assert.ok(section.startsWith("/home — "));
    assert.equal((section.match(/\| Performance \|/g) ?? []).length, 1);
  }
});

test("accessibility rows cap at ten with an ellipsis marker", () => {
  const base = fixture("with-events").a11yEvents[0];
  const violations = Array.from({ length: 11 }, (_, index) => ({
    id: `rule-${index}`,
    impact: "minor",
    nodes: index + 1,
    help: "",
    helpUrl: "",
  }));
  const summary: QualitySummary = {
    ...fixture("empty"),
    a11y: { checks: 1, violations: 11 },
    a11yEvents: [{ ...base, violations }],
  };
  const markdown = renderQualityMarkdown(summary);
  assert.equal((markdown.match(/\| rule-/g) ?? []).length, 10);
  assert.match(markdown, /^\| … \| \| \| \| \|$/m);
});

test("UI/UX violations sort by severity, keep critical and escape pipes", () => {
  const base = fixture("with-events").uiuxEvents[1];
  const events: UiuxEvent[] = [
    { ...base, property: "a", severity: "info", expected: null, actual: "x", selector: undefined },
    { ...base, property: "b", severity: "critical", expected: null, actual: "y|z", selector: undefined },
  ];
  const summary: QualitySummary = {
    ...fixture("empty"),
    uiux: { checks: 2, violations: 2, major: 0, minor: 0, info: 0 },
    uiuxEvents: events,
  };
  const markdown = renderQualityMarkdown(summary);
  assert.deepEqual(
    [...markdown.matchAll(/^\| [^|]+ \/ [^|]+ \(([^)]+)\) \|/gm)].map((m) => m[1]),
    ["critical", "info"],
  );
  assert.match(markdown, /^\| spacing \/ b \(critical\) \| header \| — \| y\\\|z \| FAIL \|$/m);
});

test("a skipped-only run explains the skipped tests", () => {
  const model = buildReportModel({
    ...fixture("empty"),
    totals: { ...fixture("empty").totals, total: 1, skipped: 1 },
  });
  assert.equal(model.verdict.status, "WARN");
  assert.equal(
    model.verdict.reason,
    "1 skipped test; review the skipped tests",
  );
});

test("markdown cells escape backslashes and pipes together", () => {
  assert.equal(escapeCell("a|b"), "a\\|b");
  assert.equal(escapeCell("a\\b"), "a\\\\b");
  assert.equal(escapeCell("a\\|b"), "a\\\\\\|b");
});
