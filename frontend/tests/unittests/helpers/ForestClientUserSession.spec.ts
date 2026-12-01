import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const awsMocks = vi.hoisted(() => ({
  fetchAuthSession: vi.fn(),
  signInWithRedirect: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("aws-amplify/auth", () => ({
  fetchAuthSession: awsMocks.fetchAuthSession,
  signInWithRedirect: awsMocks.signInWithRedirect,
  signOut: awsMocks.signOut,
}));

type SessionConstants = {
  cognitoEnvironment?: string;
  cognitoClientId?: string;
  nodeEnv?: string;
};

const defaultConstants: Required<SessionConstants> = {
  cognitoEnvironment: "DEV",
  cognitoClientId: "test-client-id",
  nodeEnv: "test",
};

const loadSession = async (constants: SessionConstants = {}) => {
  vi.resetModules();

  vi.doMock("@/CoreConstants", () => ({
    ...defaultConstants,
    ...constants,
  }));

  vi.doMock("aws-amplify/auth", () => ({
    fetchAuthSession: awsMocks.fetchAuthSession,
    signInWithRedirect: awsMocks.signInWithRedirect,
    signOut: awsMocks.signOut,
  }));

  const mod = await import("@/helpers/ForestClientUserSession");
  return mod.default as typeof import("@/helpers/ForestClientUserSession").default;
};

const makeJwt = (payload: Record<string, unknown>) => {
  const encodedPayload = btoa(JSON.stringify(payload))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  return `header.${encodedPayload}.signature`;
};

const setIdTokenCookie = (clientId: string, userId: string, token: string) => {
  const base = `CognitoIdentityServiceProvider.${clientId}`;
  document.cookie = `${base}.LastAuthUser=${encodeURIComponent(userId)}`;
  document.cookie = `${base}.${encodeURIComponent(userId)}.idToken=${token}`;
};

const clearAuthCookies = () => {
  document.cookie.split(";").forEach((cookie) => {
    const name = cookie.split("=")[0]?.trim();
    if (name) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  });
};

const basePayload = (overrides: Record<string, unknown> = {}) => ({
  "custom:idp_display_name": "Doe, John",
  "custom:idp_name": "idir",
  "custom:idp_username": "JDOE",
  "custom:idp_user_id": "jdoe-id",
  "custom:idp_business_id": "business-123",
  email: "john.doe@gov.bc.ca",
  given_name: "John",
  family_name: "Doe",
  "cognito:groups": ["CLIENT_EDITOR"],
  exp: Math.floor(Date.now() / 1000) + 3600,
  ...overrides,
});

describe("ForestClientUserSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAuthCookies();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearAuthCookies();
  });

  describe("public/de-facto contract", () => {
    it("exposes the session contract used by the app", async () => {
      const session = await loadSession();

      expect(session).toHaveProperty("user");
      expect(session).toHaveProperty("token");
      expect(session).toHaveProperty("authorities");
      expect(session.isLoggedIn()).toBe(false);
      expect(session.loadDetails()).toBeUndefined();
      expect(session.loadAuthorities()).toEqual([]);
      expect(typeof session.loadUser).toBe("function");
      expect(typeof session.logIn).toBe("function");
      expect(typeof session.logOut).toBe("function");
    });
  });

  describe("loadUser (test env / cookie token path)", () => {
    it("loads user details, provider authority, and cognito groups from token payload", async () => {
      const session = await loadSession({ nodeEnv: "test" });
      const payload = basePayload();
      setIdTokenCookie("test-client-id", "user-1", makeJwt(payload));

      await session.loadUser();

      expect(session.user).toEqual({
        name: "Doe, John",
        provider: "idir",
        userId: "idir\\JDOE",
        businessId: "business-123",
        birthdate: undefined,
        address: {
          locationName: "",
          streetAddress: "",
          city: "",
          country: { value: undefined, text: "" },
          province: { value: undefined, text: "" },
          postalCode: undefined,
        },
        email: "john.doe@gov.bc.ca",
        firstName: "John",
        lastName: "Doe",
        businessName: "",
      });
      expect(session.loadDetails()).toEqual(session.user);
      expect(session.isLoggedIn()).toBe(true);
      expect(session.loadAuthorities()).toEqual(["IDIR_USER", "CLIENT_EDITOR"]);
      expect(session.authorities).toBe(session.loadAuthorities());
    });

    it("normalizes ca.bc.gov.flnr.fam.* provider to bcsc and maps BCSC authority", async () => {
      const session = await loadSession({ nodeEnv: "test" });
      const payload = basePayload({
        "custom:idp_name": "ca.bc.gov.flnr.fam.dev",
        "custom:idp_username": "BCSCUSER",
        "custom:idp_display_name": "Smith, Jane",
        given_name: "Jane",
        family_name: "Smith",
        "cognito:groups": undefined,
      });
      setIdTokenCookie("test-client-id", "user-1", makeJwt(payload));

      await session.loadUser();

      expect(session.user?.provider).toBe("bcsc");
      expect(session.user?.userId).toBe("bcsc\\BCSCUSER");
      expect(session.loadAuthorities()).toEqual(["BCSC_USER"]);
    });

    it("falls back to custom:idp_user_id when custom:idp_username is missing", async () => {
      const session = await loadSession({ nodeEnv: "test" });
      const payload = basePayload({
        "custom:idp_username": undefined,
        "custom:idp_user_id": "idp-user-id",
      });
      setIdTokenCookie("test-client-id", "user-1", makeJwt(payload));

      await session.loadUser();

      expect(session.user?.userId).toBe("idir\\idp-user-id");
    });

    it("clears user when no token is available", async () => {
      const session = await loadSession({ nodeEnv: "test" });

      await session.loadUser();

      expect(session.user).toBeUndefined();
      expect(session.isLoggedIn()).toBe(false);
      expect(session.token).toBeUndefined();
    });

    it("parses formatted address and maps business name when present", async () => {
      const session = await loadSession({ nodeEnv: "test" });
      const payload = basePayload({
        address: {
          formatted: JSON.stringify({
            street_address: "123 main st",
            locality: "victoria",
            country: "CA",
            region: "BC",
            postal_code: "V8V1A1",
          }),
        },
        "custom:idp_business_name": "My Business",
      });
      setIdTokenCookie("test-client-id", "user-1", makeJwt(payload));

      await session.loadUser();

      expect(session.user?.address).toEqual({
        locationName: "",
        streetAddress: "123 Main St",
        city: "Victoria",
        country: { value: "CA", text: "" },
        province: { value: "BC", text: "" },
        postalCode: "V8V1A1",
      });
      expect(session.user?.businessName).toBe("My Business");
    });
  });

  describe("provider/name mapping behavior", () => {
    it("splits IDIR display name into first/last when name parts need parsing", async () => {
      const session = await loadSession({ nodeEnv: "test" });
      const payload = basePayload({
        "custom:idp_name": "idir",
        "custom:idp_display_name": "Doe, John MIN:EX",
        given_name: undefined,
        family_name: undefined,
      });
      setIdTokenCookie("test-client-id", "user-1", makeJwt(payload));

      await session.loadUser();

      expect(session.user?.firstName).toBe("John");
      expect(session.user?.lastName).toBe("Doe");
    });

    it("splits BCeID business display name by space when first/last are missing", async () => {
      const session = await loadSession({ nodeEnv: "test" });
      const payload = basePayload({
        "custom:idp_name": "bceidbusiness",
        "custom:idp_display_name": "John Doe",
        given_name: undefined,
        family_name: undefined,
      });
      setIdTokenCookie("test-client-id", "user-1", makeJwt(payload));

      await session.loadUser();

      expect(session.user?.firstName).toBe("John");
      expect(session.user?.lastName).toBe("Doe");
    });
  });

  describe("token behavior", () => {
    it("sets token from cookie in test env loadUserToken path", async () => {
      const session = await loadSession({ nodeEnv: "test" });
      const token = makeJwt(basePayload());
      setIdTokenCookie("test-client-id", "user-1", token);

      await session.loadUser();

      expect(session.token).toBe(token);
    });

    it("uses fetchAuthSession in non-test env and still sets token from cookie", async () => {
      const session = await loadSession({ nodeEnv: "production" });
      const token = makeJwt(basePayload({ "custom:idp_name": "idir" }));
      setIdTokenCookie("test-client-id", "user-1", token);

      awsMocks.fetchAuthSession.mockResolvedValue({
        tokens: {
          idToken: {
            payload: basePayload({ "custom:idp_name": "idir" }),
          },
        },
      });

      await session.loadUser();

      expect(awsMocks.fetchAuthSession).toHaveBeenCalled();
      expect(session.token).toBe(token);
      expect(session.isLoggedIn()).toBe(true);
    });
  });

  describe("login/logout behavior", () => {
    it("delegates login to signInWithRedirect with uppercased cognito provider", async () => {
      const session = await loadSession({ cognitoEnvironment: "dev" });

      session.logIn("idir");

      expect(awsMocks.signInWithRedirect).toHaveBeenCalledWith({
        provider: { custom: "DEV-IDIR" },
      });
    });

    it("clears session state, calls signOut, and redirects to / in test env", async () => {
      const session = await loadSession({ nodeEnv: "test" });
      setIdTokenCookie("test-client-id", "user-1", makeJwt(basePayload()));
      await session.loadUser();

      const originalLocation = window.location;
      Object.defineProperty(window, "location", {
        configurable: true,
        value: { ...originalLocation, href: "http://localhost/current" },
      });

      session.logOut();

      expect(session.user).toBeUndefined();
      expect(session.token).toBeUndefined();
      expect(session.authorities).toEqual([]);
      expect(awsMocks.signOut).toHaveBeenCalled();
      expect(window.location.href).toBe("/");

      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    });
  });

  describe("refresh behavior", () => {
    it("schedules a refresh at 90% of remaining token lifetime and does not schedule duplicates", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
      const session = await loadSession({ nodeEnv: "test" });
      const exp = Math.floor(Date.now() / 1000) + 1000;
      const payload = basePayload({ exp });
      setIdTokenCookie("test-client-id", "user-1", makeJwt(payload));

      const setIntervalSpy = vi.spyOn(globalThis, "setInterval");

      await session.loadUser();
      const firstIntervalId = session.sessionRefreshIntervalId;

      await session.loadUser();

      expect(setIntervalSpy).toHaveBeenCalledTimes(1);
      expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 900000);
      expect(session.sessionRefreshIntervalId).toBe(firstIntervalId);
    });
  });
});
