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

const readFixture = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(FIXTURES_DIR, name), "utf8"));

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
}

interface Reply {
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

const resolveReply = (stub: Stub): Reply => {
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

const hits = new WeakMap<Page, Set<string>>();

const markHit = (page: Page, alias: string): void => {
  const seen = hits.get(page) ?? new Set<string>();
  seen.add(alias);
  hits.set(page, seen);
};

/** Port of cy.wait("@alias"): resolves once the aliased stub has answered a request. */
export const waitForAlias = async (page: Page, alias: string, timeout = 30_000): Promise<void> => {
  const name = alias.replace(/^@/, "");
  await expect
    .poll(() => hits.get(page)?.has(name) ?? false, { timeout, message: `alias @${name} was never hit` })
    .toBe(true);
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
      if (stub.method && route.request().method() !== stub.method) return route.fallback();
      markHit(page, stub.alias);
      return fulfill(route, resolveReply(stub));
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

export const PRESETS: Record<string, Stub[]> = {
  "BCeID form": BCEID_FORM,
  "BCSC form": BCSC_FORM,
  "staff form submission": STAFF_FORM_SUBMISSION,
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
