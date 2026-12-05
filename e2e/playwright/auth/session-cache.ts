import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { BrowserContext, Page } from "@playwright/test";

import { budgetedPageGoto } from "../helpers/connection-budget.ts";

const AUTH_DIR = path.resolve(process.cwd(), ".auth");
const SESSION_PREFIX = "nr-fc:";
const LOCK_STALE_MS = 5 * 60_000;

export type SsoProvider = string;

interface CachedSession {
  expiresAt: number;
  sessionStorage: Record<string, string>;
  storageState: Awaited<ReturnType<BrowserContext["storageState"]>>;
}

const cachePath = (provider: SsoProvider): string => path.join(AUTH_DIR, `${provider}.json`);
const lockPath = (provider: SsoProvider): string => path.join(AUTH_DIR, `${provider}.lock`);

const isExpired = (expiresAt: number): boolean =>
  !Number.isFinite(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000) + 30;

const parseCache = (raw: string): CachedSession | null => {
  try {
    const parsed = JSON.parse(raw) as Partial<CachedSession>;
    if (
      typeof parsed.expiresAt !== "number" ||
      !parsed.sessionStorage ||
      typeof parsed.sessionStorage !== "object" ||
      !parsed.storageState ||
      !Array.isArray(parsed.storageState.cookies)
    ) {
      return null;
    }
    return parsed as CachedSession;
  } catch {
    return null;
  }
};

export const readSsoSession = async (provider: SsoProvider): Promise<CachedSession | null> => {
  try {
    const raw = await readFile(cachePath(provider), "utf8");
    return parseCache(raw);
  } catch {
    return null;
  }
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const withProviderLock = async <T>(provider: SsoProvider, fn: () => Promise<T>): Promise<T> => {
  await mkdir(AUTH_DIR, { recursive: true });
  const lock = lockPath(provider);
  const deadline = Date.now() + LOCK_STALE_MS;
  while (true) {
    try {
      await writeFile(lock, String(Date.now()), { flag: "wx" });
      break;
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code !== "EEXIST") throw error;
      try {
        const created = Number(await readFile(lock, "utf8"));
        if (Number.isFinite(created) && Date.now() - created > LOCK_STALE_MS) {
          await rm(lock, { force: true });
          continue;
        }
      } catch {
        // Lock may have been released; retry.
      }
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for SSO lock: ${provider}`);
      }
      await sleep(250 + Math.floor(Math.random() * 250));
    }
  }
  try {
    return await fn();
  } finally {
    await rm(lock, { force: true });
  }
};

const captureSessionStorage = async (page: Page): Promise<Record<string, string>> =>
  page.evaluate((prefix) => {
    const entries: Record<string, string> = {};
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(prefix)) {
        const value = window.sessionStorage.getItem(key);
        if (value !== null) entries[key] = value;
      }
    }
    return entries;
  }, SESSION_PREFIX);

const expiresAtFromSessionStorage = (entries: Record<string, string>): number => {
  for (const [key, value] of Object.entries(entries)) {
    if (!key.startsWith("nr-fc:oidc:user:")) continue;
    try {
      const parsed = JSON.parse(value) as { expires_at?: number };
      if (typeof parsed.expires_at === "number") return parsed.expires_at;
    } catch {
      // ignore malformed cache entries
    }
  }
  return 0;
};

export const saveSsoSession = async (page: Page, provider: SsoProvider): Promise<void> => {
  const sessionStorage = await captureSessionStorage(page);
  const expiresAt = expiresAtFromSessionStorage(sessionStorage);
  if (isExpired(expiresAt)) return;

  const storageState = await page.context().storageState();
  const cache: CachedSession = { expiresAt, sessionStorage, storageState };
  await mkdir(AUTH_DIR, { recursive: true });
  await writeFile(cachePath(provider), JSON.stringify(cache), "utf8");
};

export const invalidateSsoSession = async (provider: SsoProvider): Promise<void> => {
  await rm(cachePath(provider), { force: true });
};

export const tryRestoreSsoSession = async (
  page: Page,
  provider: SsoProvider,
  baseOrigin: string,
): Promise<boolean> => {
  const cache = await readSsoSession(provider);
  if (!cache || isExpired(cache.expiresAt)) {
    await invalidateSsoSession(provider);
    return false;
  }

  const context = page.context();
  await context.clearCookies();
  if (cache.storageState.cookies.length > 0) {
    await context.addCookies(cache.storageState.cookies);
  }

  const localStorageEntries = cache.storageState.origins.flatMap((origin) =>
    origin.origin === baseOrigin ? origin.localStorage : [],
  );

  // Seed storage via an init script BEFORE the single navigation, so the app
  // boots already authenticated: no half-booted first load, no reload, and half
  // the asset bursts against the rate-limited route (EGM finding F-04).
  // Init scripts live for the whole context, so the previous seed must be
  // removed before re-registering: otherwise a later restore in the same
  // context would run the stale payload first and the fresh one second.
  const seed = {
    origin: baseOrigin,
    prefix: SESSION_PREFIX,
    session: Object.fromEntries(
      Object.entries(cache.sessionStorage).filter(([key]) => key.startsWith(SESSION_PREFIX)),
    ),
    local: Object.fromEntries(localStorageEntries.map((e) => [e.name, e.value])),
  };
  // Each script clears all prefixed keys then writes its payload, so registering
  // a newer seed simply overrides older ones (last-registered wins). Accumulation
  // is bounded by restores-per-worker (<= one per scenario) and each script is
  // two tiny object walks.
  await context.addInitScript(`
    (() => {
      const seed = ${JSON.stringify(seed)};
      if (window.location.origin !== seed.origin) return;
      for (const key of Object.keys(window.sessionStorage)) {
        if (key.startsWith(seed.prefix)) window.sessionStorage.removeItem(key);
      }
      for (const [key, value] of Object.entries(seed.session)) {
        window.sessionStorage.setItem(key, value);
      }
      for (const [key, value] of Object.entries(seed.local)) {
        window.localStorage.setItem(key, value);
      }
    })();
  `);

  await budgetedPageGoto(page, baseOrigin, { waitUntil: "domcontentloaded", timeout: 30_000 });
  return true;
};

export const clearAllSsoSessions = async (): Promise<void> => {
  try {
    const files = await readdir(AUTH_DIR);
    await Promise.all(
      files
        .filter((file) => file.endsWith(".json") || file.endsWith(".lock"))
        .map((file) => rm(path.join(AUTH_DIR, file), { force: true })),
    );
  } catch {
    // no auth dir
  }
};
