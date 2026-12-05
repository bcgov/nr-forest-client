import type { BrowserContext, Page, Response } from "@playwright/test";
import { devices } from "@playwright/test";
import { test as base, createBdd } from "playwright-bdd";

import { baseURL } from "../playwright/env.ts";
import { ENDED_FLAG } from "../playwright/auth/mock-session.ts";
import { connectionBudget, isLocalBaseUrl } from "../playwright/helpers/connection-budget.ts";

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

type ContextKind = "anonymous" | "editor" | "admin" | "viewer" | "bceid" | "bcsc";

const kindFromTags = (tags: readonly string[]): ContextKind => {
  if (tags.includes("@loginAsEditor")) return "editor";
  if (tags.includes("@loginAsAdmin")) return "admin";
  if (tags.includes("@loginAsViewer")) return "viewer";
  if (tags.includes("@loginAsBCeID")) return "bceid";
  if (tags.includes("@loginAsBCSC")) return "bcsc";
  return "anonymous";
};

interface SharedContexts {
  get(kind: ContextKind): Promise<BrowserContext>;
  invalidate(kind: ContextKind): void;
}

type SharedContextWorkerFixtures = {
  sharedContexts: SharedContexts;
};

export const test = base.extend<{ ctx: ScenarioContext; diagnostics: void }, SharedContextWorkerFixtures>({
  sharedContexts: [
    async ({ browser }, use) => {
      if (isLocalBaseUrl) {
        // Local mocked runs keep Playwright's default per-test context isolation.
        await use({
          async get() {
            throw new Error("sharedContexts unused on localhost");
          },
          invalidate() {
            // no-op
          },
        });
        return;
      }

      const contexts = new Map<ContextKind, BrowserContext>();
      const stale = new Set<ContextKind>();
      await use({
        async get(kind) {
          if (stale.has(kind)) {
            const invalid = contexts.get(kind);
            if (invalid) await invalid.close().catch(() => undefined);
            contexts.delete(kind);
            stale.delete(kind);
          }
          const existing = contexts.get(kind);
          if (existing) return existing;

          await connectionBudget.beforeNewContext();
          // Explicit options: browser.newContext() inherits NOTHING from the
          // project `use` block (baseURL, Desktop Chrome viewport/UA) - relying
          // on incidental inheritance was EGM finding F-01.
          const context = await browser.newContext({
            baseURL,
            viewport: devices["Desktop Chrome"].viewport,
            userAgent: devices["Desktop Chrome"].userAgent,
            deviceScaleFactor: devices["Desktop Chrome"].deviceScaleFactor,
          });
          if (kind === "anonymous") {
            // Anonymous contexts live for the whole worker, so the clear must run
            // on EVERY document, not once per context (EGM F-17/V-15). The mock
            // session's ENDED flag survives the wipe deliberately: endMockSession
            // relies on it to suppress re-seeding after reload - clearing it would
            // resurrect the mock user and break "I should be logged out".
            await context.addInitScript((endedKey) => {
              try {
                window.localStorage.clear();
                const ended = window.sessionStorage.getItem(endedKey);
                window.sessionStorage.clear();
                if (ended !== null) window.sessionStorage.setItem(endedKey, ended);
              } catch {
                // Storage unavailable on opaque origins.
              }
            }, ENDED_FLAG);
          }
          contexts.set(kind, context);
          return context;
        },
        invalidate(kind) {
          stale.add(kind);
        },
      });

      await Promise.all([...contexts.values()].map((context) => context.close().catch(() => undefined)));
    },
    { scope: "worker" },
  ],

  context: async ({ context, sharedContexts, $tags }, use) => {
    if (isLocalBaseUrl) {
      await use(context);
      return;
    }

    const kind = kindFromTags($tags);
    const shared = await sharedContexts.get(kind);
    if (kind === "anonymous") {
      await shared.clearCookies().catch(() => undefined);
      await shared.clearPermissions().catch(() => undefined);
      await shared.unrouteAll({ behavior: "ignoreErrors" }).catch(() => undefined);
    }
    const existingPages = new Set(shared.pages());
    try {
      await use(shared);
    } finally {
      await Promise.all(
        shared
          .pages()
          .filter((page) => !existingPages.has(page))
          .map((page) => page.close().catch(() => undefined)),
      );
    }
  },

  ctx: async ({ $tags }, use) => {
    const external = $tags.some((tag) => tag === "@loginAsBCeID" || tag === "@loginAsBCSC");
    await use({ idir: !external });
  },
  // Adapted from nr-waste-plus diagnostics.fixture.ts: capture console/page/http
  // issues, attach on failure. Do not fail solely on pageerror to keep mocked
  // flows stable.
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
    },
    { auto: true },
  ],
});

export const { Given, When, Then, Before, After } = createBdd(test);
