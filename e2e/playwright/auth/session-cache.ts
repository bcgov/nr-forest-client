import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { BrowserContext, Page } from "@playwright/test";

const AUTH_DIR = path.resolve(process.cwd(), "test-results/.auth");
const SESSION_PREFIX = "nr-fc:";

export type SsoProvider = string;

interface CachedSession {
  expiresAt: number;
  sessionStorage: Record<string, string>;
  storageState: Awaited<ReturnType<BrowserContext["storageState"]>>;
}

const cachePath = (provider: SsoProvider, workerIndex: number): string =>
  path.join(AUTH_DIR, `${provider}-${workerIndex}.json`);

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

const readCache = async (
  provider: SsoProvider,
  workerIndex: number,
): Promise<CachedSession | null> => {
  try {
    const raw = await readFile(cachePath(provider, workerIndex), "utf8");
    const parsed = parseCache(raw);
    if (parsed) return parsed;
  } catch {
    // fall back to any worker cache for this provider
  }
  try {
    const files = await readdir(AUTH_DIR);
    for (const file of files) {
      if (!file.startsWith(`${provider}-`) || !file.endsWith(".json")) continue;
      if (file === path.basename(cachePath(provider, workerIndex))) continue;
      const raw = await readFile(path.join(AUTH_DIR, file), "utf8");
      const parsed = parseCache(raw);
      if (parsed && !isExpired(parsed.expiresAt)) return parsed;
    }
  } catch {
    return null;
  }
  return null;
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

export const saveSsoSession = async (
  page: Page,
  provider: SsoProvider,
  workerIndex: number,
): Promise<void> => {
  const sessionStorage = await captureSessionStorage(page);
  const expiresAt = expiresAtFromSessionStorage(sessionStorage);
  if (isExpired(expiresAt)) return;

  const storageState = await page.context().storageState();
  const cache: CachedSession = { expiresAt, sessionStorage, storageState };
  await mkdir(AUTH_DIR, { recursive: true });
  await writeFile(cachePath(provider, workerIndex), JSON.stringify(cache), "utf8");
};

export const invalidateSsoSession = async (
  provider: SsoProvider,
  workerIndex: number,
): Promise<void> => {
  await rm(cachePath(provider, workerIndex), { force: true });
};

export const tryRestoreSsoSession = async (
  page: Page,
  provider: SsoProvider,
  workerIndex: number,
  baseOrigin: string,
): Promise<boolean> => {
  const cache = await readCache(provider, workerIndex);
  if (!cache || isExpired(cache.expiresAt)) {
    await invalidateSsoSession(provider, workerIndex);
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

  // Navigate to the app origin so sessionStorage/localStorage can be set, then
  // reload so the app boots with the restored OIDC session already present.
  await page.goto(baseOrigin, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.evaluate(
    ({ origin, sessionEntries, localEntries, prefix }) => {
      if (window.location.origin !== origin) return;
      for (const key of Object.keys(window.sessionStorage)) {
        if (key.startsWith(prefix)) window.sessionStorage.removeItem(key);
      }
      for (const { name, value } of localEntries) {
        window.localStorage.setItem(name, value);
      }
      for (const [key, value] of Object.entries(sessionEntries)) {
        if (key.startsWith(prefix)) window.sessionStorage.setItem(key, value);
      }
    },
    {
      origin: baseOrigin,
      sessionEntries: cache.sessionStorage,
      localEntries: localStorageEntries,
      prefix: SESSION_PREFIX,
    },
  );
  await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 });
  return true;
};
