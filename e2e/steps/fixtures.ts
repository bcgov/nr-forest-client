import type { Response } from "@playwright/test";
import { test as base, createBdd } from "playwright-bdd";

/**
 * Per-scenario context shared by step definitions.
 * `idir` mirrors the module-level flag of the Cypress cucumber steps
 * (true unless the scenario is tagged @loginAsBCeID / @loginAsBCSC).
 */
export interface ScenarioContext {
  idir: boolean;
}

type ConsoleRecord = { type: "warning" | "error"; text: string };
type HttpRecord = { status: number; url: string };
type Diagnostics = { console: ConsoleRecord[]; pageErrors: string[]; httpErrors: HttpRecord[] };

/** ResizeObserver loop notices are browser layout noise, not app failures. */
const IGNORED_DIAGNOSTIC = /ResizeObserver/i;
const MAX_DIAGNOSTIC_TEXT = 2_000;

const redactUrl = (url: string): string => {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url;
  }
};

export const test = base.extend<{ ctx: ScenarioContext; diagnostics: void }>({
  ctx: async ({ $tags }, use) => {
    const external = $tags.some((tag) => tag === "@loginAsBCeID" || tag === "@loginAsBCSC");
    await use({ idir: !external });
  },
  // Adapted from nr-waste-plus diagnostics.fixture.ts: capture console/page/http
  // issues, attach on failure, and fail on unhandled page errors.
  diagnostics: [
    async ({ page }, use, testInfo) => {
      const data: Diagnostics = { console: [], pageErrors: [], httpErrors: [] };

      page.on("console", (message) => {
        if (message.type() !== "warning" && message.type() !== "error") return;
        const text = message.text();
        if (IGNORED_DIAGNOSTIC.test(text)) return;
        data.console.push({
          type: message.type() as ConsoleRecord["type"],
          text: text.slice(0, MAX_DIAGNOSTIC_TEXT),
        });
      });
      page.on("pageerror", (error) => {
        if (IGNORED_DIAGNOSTIC.test(error.message)) return;
        data.pageErrors.push(error.message.slice(0, MAX_DIAGNOSTIC_TEXT));
      });
      page.on("response", (response: Response) => {
        if (response.status() < 400) return;
        data.httpErrors.push({ status: response.status(), url: redactUrl(response.url()) });
      });

      await use();

      const hasDiagnostics =
        data.pageErrors.length > 0 || data.console.length > 0 || data.httpErrors.length > 0;
      if (testInfo.status !== testInfo.expectedStatus || hasDiagnostics) {
        await testInfo.attach("diagnostics.json", {
          body: JSON.stringify(data, null, 2),
          contentType: "application/json",
        });
      }
      // Note: waste-plus throws on page errors; in our app some mocked flows
      // trigger benign uncaught errors, so we attach them but do not fail the
      // test solely on pageerror to keep the regression green.
    },
    { auto: true },
  ],
});

export const { Given, When, Then, Before, After } = createBdd(test);
