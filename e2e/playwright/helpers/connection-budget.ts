// The HAProxy/OpenShift route rate-limits per client IP (nr-waste-plus guide §0).
// Fresh browser contexts loading the app use ~40+ connections, so page loads
// against a deployed env must be spaced out.
import { baseURL } from "../env.ts";

const parsedInterval = Number(process.env.PW_MIN_LOAD_INTERVAL_MS);
export const isLocalBaseUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(baseURL);

export const resolveMinIntervalMs = (envValue: string | undefined, local: boolean): number => {
  if (envValue !== undefined) {
    const parsed = Number(envValue);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return local ? 0 : 3_500;
};

/**
 * Minimum spacing between page loads / fresh contexts. Defaults to 0 on localhost
 * (mocked local runs stay fast) and 3500 ms on deployed routes. Override with
 * PW_MIN_LOAD_INTERVAL_MS (e.g. 0 for dev routes with raised limits).
 */
export const MIN_NEW_CONTEXT_INTERVAL_MS = resolveMinIntervalMs(
  process.env.PW_MIN_LOAD_INTERVAL_MS,
  isLocalBaseUrl,
);

export class ConnectionBudget {
  private lastSlotAt: number | undefined;
  private readonly intervalMs: number;

  constructor(intervalMs = MIN_NEW_CONTEXT_INTERVAL_MS) {
    this.intervalMs = intervalMs;
  }

  /** A fresh context reopens the app's asset burst, so it needs the same gap. */
  async beforeNewContext(): Promise<void> {
    await this.takeSlot();
  }

  /** Each new page load reopens the app's asset burst, so it needs the same gap. */
  async beforePageLoad(): Promise<void> {
    await this.takeSlot();
  }

  private async takeSlot(): Promise<void> {
    if (this.intervalMs <= 0) return;
    const now = Date.now();
    if (this.lastSlotAt !== undefined) {
      const remaining = this.intervalMs - (now - this.lastSlotAt);
      if (remaining > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, remaining));
      }
    }
    this.lastSlotAt = Date.now();
  }
}

/** One instance per worker process. */
export const connectionBudget = new ConnectionBudget();

/** Gate budget use on deployed targets only (localhost mocked runs stay fast). */
export const shouldBudgetPageLoad = (): boolean => !isLocalBaseUrl;

const TRANSIENT_NAVIGATION =
  /net::ERR_(CONNECTION_REFUSED|EMPTY_RESPONSE|CONNECTION_RESET|NETWORK_CHANGED|TIMED_OUT)|ECONNREFUSED|Timeout \d+ms exceeded.*goto|page\.goto: Timeout/i;

const withNavigationRetry = async <T>(navigate: () => Promise<T>): Promise<T> => {
  const maxAttempts = isLocalBaseUrl ? 1 : 3;
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (shouldBudgetPageLoad()) await connectionBudget.beforePageLoad();
    try {
      return await navigate();
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (!TRANSIENT_NAVIGATION.test(message)) throw error;
      if (attempt < maxAttempts - 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 15_000 * (attempt + 1)));
      }
    }
  }
  throw lastError;
};

export const budgetedPageGoto = async (
  page: { goto: (...args: any[]) => Promise<any> },
  url: string,
  options?: Parameters<import("@playwright/test").Page["goto"]>[1],
): Promise<ReturnType<import("@playwright/test").Page["goto"]>> =>
  withNavigationRetry(() => page.goto(url, options));

/** Session restore reloads the app too - same burst, same saturation exposure. */
export const budgetedPageReload = async (
  page: { reload: (...args: any[]) => Promise<any> },
  options?: Parameters<import("@playwright/test").Page["reload"]>[0],
): Promise<ReturnType<import("@playwright/test").Page["reload"]> | null> =>
  withNavigationRetry(() => page.reload(options));
