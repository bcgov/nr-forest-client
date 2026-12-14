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
  return local ? 0 : 5_500;
};

/**
 * Minimum spacing between page loads / fresh contexts. Defaults to 0 on localhost
 * (mocked local runs stay fast) and 5500 ms on deployed routes: with 2 workers,
 * ~40-connection context bursts spaced 5.5 s per worker keep the combined rate
 * at ~44 new TCP connections / 3 s, under the router's 75/3 s limit. Override
 * with PW_MIN_LOAD_INTERVAL_MS (e.g. 0 for dev routes with raised limits).
 */
export const MIN_NEW_CONTEXT_INTERVAL_MS = resolveMinIntervalMs(
  process.env.PW_MIN_LOAD_INTERVAL_MS,
  isLocalBaseUrl,
);

/**
 * Direct out-of-band fetches (route.fetch) are single connections, not asset
 * bursts, so they wait a short gap after the last slot instead of the full
 * context interval (capped by it).
 */
export const DIRECT_FETCH_SPACING_MS = 1_500;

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

  /**
   * Direct route.fetch() calls open their own TCP connection outside the
   * browser pool and draw from the same per-IP budget as page loads, but a
   * single fetch is not the ~40-connection asset burst: a short gap after the
   * last slot keeps the combined rate under the router limit without
   * serialising page loads behind the full context interval.
   */
  async beforeDirectFetch(): Promise<void> {
    await this.takeSlot(Math.min(this.intervalMs, DIRECT_FETCH_SPACING_MS));
  }

  private async takeSlot(intervalMs = this.intervalMs): Promise<void> {
    if (intervalMs <= 0) return;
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
        // Backoff 5 s -> 10 s: clears a router/Entra hiccup without burning the
        // scenario budget the way the former 15 s/30 s waits did.
        await new Promise<void>((resolve) => setTimeout(resolve, 5_000 * (attempt + 1)));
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
