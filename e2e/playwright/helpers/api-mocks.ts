import { readFileSync } from "node:fs";
import * as path from "node:path";

import { expect, type Page, type Route } from "@playwright/test";

import { escapeRegExp } from "./form";

/**
 * Route-level API doubles for the BDD steps. Ports the Cypress `cy.intercept`
 * lists: every /api/** call a page makes is answered here so the mock session
 * never hits the backend (an unstubbed call would 401 and log the user out).
 *
 * Route precedence: Playwright runs the most recently registered route first and
 * `route.fallback()` hands unmatched requests to the next one. The catch-all is
 * therefore registered first and every specific stub is registered after it.
 */

/** Cypress fixtures, shared with the frontend suite; resolved from this file. */
export const FIXTURES_DIR = path.resolve(__dirname, "../../../frontend/cypress/fixtures");
/** Wiremock response bodies the local stub server serves (frontend/stub/__files). */
export const STUB_FILES_DIR = path.resolve(__dirname, "../../../frontend/stub/__files");

const readFixture = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(FIXTURES_DIR, name), "utf8"));

const readStubFile = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(STUB_FILES_DIR, name), "utf8"));

/** Reads a JSON fixture (e.g. testdata/contactBaseData.json) relative to the fixtures dir. */
export const readFixtureJson = <T = unknown>(name: string): T => readFixture(name) as T;

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-expose-headers": "*",
};

export interface Stub {
  /** Name used by the `I wait for "@<alias>"` step (Cypress `.as()`). */
  alias: string;
  /** Cypress-style glob matched against the whole URL; `?query` is optional. */
  url: string;
  method?: string;
  /** Body loaded from frontend/cypress/fixtures/<fixture>. */
  fixture?: string;
  /** StaticResponse ({ statusCode, headers, body }) loaded from the fixtures. */
  response?: string;
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  delayMs?: number;
  /** Extra request filter (e.g. "has no page param"); unmatched requests fall through. */
  when?: (url: URL) => boolean;
  /** Dynamic reply computed from the request; takes precedence over the static fields. */
  reply?: (url: URL) => Reply;
}

export interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  delayMs?: number;
}

/** `**` crosses path segments, `*` does not; a trailing query string is allowed. */
export const globToRegExp = (glob: string): RegExp => {
  const body = glob
    .split("**")
    .map((chunk) => chunk.split("*").map(escapeRegExp).join("[^/]*"))
    .join(".*");
  return new RegExp(`^${body}(\\?.*)?$`);
};

const lowerKeys = (headers: Record<string, string> = {}): Record<string, string> =>
  Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));

const resolveReply = (stub: Stub, url: URL): Reply => {
  if (stub.reply) return stub.reply(url);
  if (stub.response) {
    const fixture = readFixture(stub.response) as { statusCode?: number; headers?: Record<string, string>; body?: unknown };
    return { status: fixture.statusCode, headers: fixture.headers, body: fixture.body };
  }
  return {
    status: stub.status,
    headers: stub.headers,
    body: stub.fixture ? readFixture(stub.fixture) : stub.body,
    delayMs: stub.delayMs,
  };
};

const fulfill = async (route: Route, reply: Reply): Promise<void> => {
  if (reply.delayMs) await new Promise((resolve) => setTimeout(resolve, reply.delayMs));
  const { status = 200, body } = reply;
  const isText = typeof body === "string";
  const headers: Record<string, string> = { ...CORS_HEADERS };
  if (body !== undefined && !isText) headers["content-type"] = "application/json";
  await route.fulfill({
    status,
    headers: { ...headers, ...lowerKeys(reply.headers) },
    body: body === undefined ? undefined : isText ? body : JSON.stringify(body),
  });
};

/** What a stub saw last: the request URL/method/body and the reply it sent. */
export interface LastHit {
  url: string;
  method: string;
  postData: string | null;
  status: number;
  body: unknown;
}

interface HitRecord {
  count: number;
  last?: LastHit;
}

/** Per-page request registry: the api-mocks equivalent of cy.intercept counters and aliases. */
const hits = new WeakMap<Page, Map<string, HitRecord>>();

const recordHit = (page: Page, alias: string, hit: LastHit): void => {
  const byAlias = hits.get(page) ?? new Map<string, HitRecord>();
  const record = byAlias.get(alias) ?? { count: 0 };
  record.count += 1;
  record.last = hit;
  byAlias.set(alias, record);
  hits.set(page, byAlias);
};

const normalizeAlias = (alias: string): string => alias.replace(/^@/, "");

/** Number of requests answered by the alias so far. */
export const hitCount = (page: Page, alias: string): number =>
  hits.get(page)?.get(normalizeAlias(alias))?.count ?? 0;

/** Last request/response seen by the alias (undefined before the first hit). */
export const lastHit = (page: Page, alias: string): LastHit | undefined =>
  hits.get(page)?.get(normalizeAlias(alias))?.last;

/** Port of cy.wait("@alias"): resolves once the aliased stub has answered a request. */
export const waitForAlias = async (page: Page, alias: string, timeout = 30_000): Promise<void> => {
  await expect
    .poll(() => hitCount(page, alias) > 0, { timeout, message: `alias @${normalizeAlias(alias)} was never hit` })
    .toBe(true);
};

/**
 * Bounded wait for an exact request count (replaces Cypress `cy.wrap(counter).should('eq', n)`).
 * Polls, so it passes as soon as the count settles and fails after `timeout`.
 */
export const waitForHitCount = async (
  page: Page,
  alias: string,
  count: number,
  timeout = 10_000,
): Promise<void> => {
  await expect
    .poll(() => hitCount(page, alias), {
      timeout,
      message: `alias @${normalizeAlias(alias)} expected ${count} hit(s)`,
    })
    .toBe(count);
};

const catchAllInstalled = new WeakSet<Page>();

/** Answers any unstubbed /api/** call with an empty 200 JSON (204 for preflight). */
export const installCatchAll = async (page: Page): Promise<void> => {
  if (catchAllInstalled.has(page)) return;
  catchAllInstalled.add(page);
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      if (route.request().method() === "OPTIONS") return fulfill(route, { status: 204 });
      return fulfill(route, { status: 200, body: {} });
    },
  );
};

export const installStub = async (page: Page, stub: Stub): Promise<void> => {
  const pattern = globToRegExp(stub.url);
  await page.route(
    (url) => pattern.test(url.href),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (stub.method && request.method() !== stub.method) return route.fallback();
      if (stub.when && !stub.when(url)) return route.fallback();
      const reply = resolveReply(stub, url);
      recordHit(page, stub.alias, {
        url: request.url(),
        method: request.method(),
        postData: request.postData(),
        status: reply.status ?? 200,
        body: reply.body,
      });
      return fulfill(route, reply);
    },
  );
};

const BCEID_FORM: Stub[] = [
  { alias: "getDistricts", method: "GET", url: "**/api/codes/districts?page=0&size=250", fixture: "districts.json" },
  { alias: "searchCompany", url: "**/api/clients/name/*", fixture: "business.json" },
  { alias: "selectCompany", method: "GET", url: "**/api/clients/XX9016140", fixture: "example.json" },
  { alias: "getIndividual", url: "**/api/clients/individual/*", status: 200, body: {} },
  { alias: "getProvinces", method: "GET", url: "**/api/codes/countries/CA/provinces?page=0&size=250", fixture: "provinces.json" },
  { alias: "getCountries", method: "GET", url: "**/api/codes/countries?page=0&size=250", fixture: "countries.json" },
  {
    alias: "getValidRegisteredSubmissionDuplicationCheck",
    method: "GET",
    url: "**/api/clients/submissions/duplicate-check/R/XX9016140",
    fixture: "submissionDuplicationCheckRegisteredValid.json",
  },
  {
    alias: "getValidUnregisteredSubmissionDuplicationCheck",
    method: "GET",
    url: "**/api/clients/submissions/duplicate-check/U/NaN",
    fixture: "submissionDuplicationCheckUnregisteredValid.json",
  },
  { alias: "getValidSubmissionLimit", method: "GET", url: "**/api/submission-limit", fixture: "submissionLimitValid.json" },
];

const BCSC_FORM: Stub[] = [
  { alias: "getDistricts", method: "GET", url: "**/api/codes/districts?page=0&size=250", fixture: "districts.json" },
  { alias: "searchCompany", url: "**/api/clients/name/*", fixture: "business.json" },
  { alias: "selectCompany", method: "GET", url: "**/api/clients/XX9016140", fixture: "example.json" },
  { alias: "getCanadaByCode", method: "GET", url: "**/api/codes/countries/CA", fixture: "countryCodeCA.json" },
  {
    alias: "getValidUnregisteredSubmissionDuplicationCheck",
    method: "GET",
    url: "**/api/clients/submissions/duplicate-check/U/NaN",
    fixture: "submissionDuplicationCheckUnregisteredValid.json",
  },
  { alias: "getValidSubmissionLimit", method: "GET", url: "**/api/submission-limit", fixture: "submissionLimitValid.json" },
  {
    alias: "submitForm",
    method: "POST",
    url: "**/api/clients/submissions",
    status: 201,
    headers: {
      location: "http://localhost:3000/clients/submissions/1",
      "Access-Control-Expose-Headers": "x-sub-count, location",
      "x-sub-id": "123456",
    },
    body: {},
    delayMs: 1000,
  },
  { alias: "getIndividual", method: "GET", url: "**/api/clients/individual/**", status: 200, body: {} },
  {
    alias: "getContactTypes",
    method: "GET",
    url: "**/api/codes/contact-types?page=0&size=250",
    status: 200,
    body: [{ code: "P", name: "Person" }],
  },
];

const STAFF_FORM_SUBMISSION: Stub[] = [
  { alias: "getIdentificationTypes", method: "GET", url: "**/api/codes/identification-types", fixture: "identificationTypes.json" },
  { alias: "getCountries", method: "GET", url: "**/api/codes/countries?page=0&size=250", fixture: "countries.json" },
  { alias: "getProvinces", method: "GET", url: "**/api/codes/countries/CA/provinces?page=0&size=250", fixture: "provinces.json" },
  // One stub covers the three Cypress address searches (297, the full street, the selected value).
  {
    alias: "getAddressAutoComplete",
    method: "GET",
    url: "**/api/addresses?country=CA&maxSuggestions=10&searchTerm=*",
    fixture: "addressSearch.json",
  },
  { alias: "getAddressValue", method: "GET", url: "**/api/addresses/V8T5J9", fixture: "address.json" },
  { alias: "getRoles", method: "GET", url: "**/api/codes/contact-types?page=0&size=250", fixture: "roles.json" },
  { alias: "getClientType", method: "GET", url: "**/api/codes/client-types/I", fixture: "clientTypeIndividual.json" },
  { alias: "doMatch", method: "POST", url: "**/api/clients/matches", status: 204 },
];

/**
 * Mirrors frontend/stub/mappings/client_search.json: keyword "error" -> 404, "empty" -> [],
 * predictive (no page param) -> the CAR/generic list, paged -> response-client-search-page<N>.
 */
const searchReply = (url: URL): Reply => {
  const keyword = url.searchParams.get("keyword") ?? "";
  if (/error/.test(keyword)) {
    return { status: 404, headers: { "x-total-count": "0" }, body: "Page not found", delayMs: 500 };
  }
  if (/empty/.test(keyword)) {
    return { status: 200, headers: { "x-total-count": "0" }, body: [] };
  }
  if (url.searchParams.has("page")) {
    const page = Math.min(Number(url.searchParams.get("page")) || 0, 2);
    return {
      status: 200,
      headers: { "x-total-count": "30" },
      body: readStubFile(`response-client-search-page${page}.json`),
    };
  }
  const file = /car/i.test(keyword) ? "response-client-search-keyword-CAR.json" : "response-client-search.json";
  return { status: 200, body: readStubFile(file) };
};

const CLIENT_SEARCH: Stub[] = [
  {
    alias: "predictiveSearch",
    method: "GET",
    url: "**/api/clients/search",
    when: (url) => !url.searchParams.has("page"),
    reply: searchReply,
  },
  {
    alias: "basicSearch",
    method: "GET",
    url: "**/api/clients/search",
    when: (url) => url.searchParams.has("page"),
    reply: searchReply,
  },
  {
    alias: "advancedSearch",
    method: "POST",
    url: "**/api/clients/advanced-search",
    reply: () => ({ status: 200, headers: { "x-total-count": "30" }, body: readStubFile("response-client-search-page0.json") }),
  },
  { alias: "getClientUsers", method: "GET", url: "**/api/clients/client-users", fixture: "clientUsers-autocomplete.json" },
  // Code lists the advanced-search modal renders its multi-selects from (no items, no field).
  { alias: "getIdentificationTypesLegacy", method: "GET", url: "**/api/codes/identification-types/legacy", fixture: "legacyIdentificationTypes.json" },
  { alias: "getClientTypesLegacy", method: "GET", url: "**/api/codes/client-types/legacy", fixture: "legacyClientTypes.json" },
  { alias: "getClientStatuses", method: "GET", url: "**/api/codes/client-statuses", fixture: "clientStatuses.json" },
];

const SUBMISSION_REVIEW: Stub[] = [
  {
    alias: "loadSubmissions",
    method: "GET",
    url: "**/api/clients/submissions",
    body: [
      {
        id: "1d676db1-7b48-4ed3-bdd3-10718bb39c5b",
        requestType: "Review new client",
        name: "Test Case",
        clientType: "Corporation",
        submittedAt: "2024-07-24 15:27:12",
        status: "New",
        user: "Test User",
        district: "DCC - Cariboo-Chilcotin Natural Resource District",
      },
    ],
  },
  {
    alias: "duplicatedClientCheck",
    method: "GET",
    url: "**/api/clients/details-by-id/*",
    reply: (url) => {
      const id = url.pathname.split("/").pop() ?? "";
      if (id === "GP12345678") {
        return { status: 200, body: readStubFile("response-client-details-GP12345678.json") };
      }
      if (id === "FM1234567") {
        return { status: 200, body: readStubFile("response-client-details-FM1234567.json") };
      }
      return { status: 200, body: readStubFile("response-client-details-review.json") };
    },
  },
];

export const PRESETS: Record<string, Stub[]> = {
  "BCeID form": BCEID_FORM,
  "BCSC form": BCSC_FORM,
  "staff form submission": STAFF_FORM_SUBMISSION,
  "client search": CLIENT_SEARCH,
  "submission review": SUBMISSION_REVIEW,
};

/** Installs the catch-all, then the named preset (later stubs win over the catch-all). */
export const installApiMocks = async (page: Page, preset: string): Promise<void> => {
  const stubs = PRESETS[preset];
  if (!stubs) throw new Error(`Unknown API mock preset "${preset}". Known: ${Object.keys(PRESETS).join(", ")}`);
  await installCatchAll(page);
  for (const stub of stubs) {
    await installStub(page, stub);
  }
};
