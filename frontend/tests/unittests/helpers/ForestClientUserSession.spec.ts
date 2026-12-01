import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const oidcMocks = vi.hoisted(() => ({
  getOidcUser: vi.fn(),
  isRedirectCallback: vi.fn(),
  handleSigninCallback: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/auth/oidc", () => ({
  getOidcUser: oidcMocks.getOidcUser,
  isRedirectCallback: oidcMocks.isRedirectCallback,
  handleSigninCallback: oidcMocks.handleSigninCallback,
  signIn: oidcMocks.signIn,
  signOut: oidcMocks.signOut,
  getAccessToken: (user: any) => user?.access_token ?? undefined,
  getIdToken: (user: any) => user?.id_token ?? undefined,
  getUserProfile: (user: any) => (user?.profile ?? {}) as Record<string, unknown>,
}));

type SessionConstants = {
  nodeEnv?: string;
  keycloakAuthority?: string;
  keycloakClientId?: string;
  zone?: string;
};

const defaultConstants: Required<SessionConstants> = {
  nodeEnv: "test",
  keycloakAuthority: "https://dev.loginproxy.gov.bc.ca/auth/realms/standard",
  keycloakClientId: "test-client-id",
  zone: "DEV",
};

const loadSession = async (constants: SessionConstants = {}) => {
  vi.resetModules();

  vi.doMock("@/CoreConstants", () => ({
    nodeEnv: constants.nodeEnv ?? defaultConstants.nodeEnv,
    keycloakAuthority:
      constants.keycloakAuthority ?? defaultConstants.keycloakAuthority,
    keycloakClientId:
      constants.keycloakClientId ?? defaultConstants.keycloakClientId,
    zone: constants.zone ?? defaultConstants.zone,
    mockAuthEnabled: false,
    oidcConfig: {
      authority:
        constants.keycloakAuthority ?? defaultConstants.keycloakAuthority,
      client_id:
        constants.keycloakClientId ?? defaultConstants.keycloakClientId,
      redirect_uri: "http://localhost:3000/dashboard",
      post_logout_redirect_uri: "http://localhost:3000/logout",
      scope: "openid profile email",
      response_type: "code",
    },
    frontendUrl: "http://localhost:3000",
    backendUrl: "http://localhost:8080",
  }));

  vi.doMock("@/auth/oidc", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/auth/oidc")>();
    return {
      ...actual,
      getOidcUser: oidcMocks.getOidcUser,
      isRedirectCallback: oidcMocks.isRedirectCallback,
      handleSigninCallback: oidcMocks.handleSigninCallback,
      signIn: oidcMocks.signIn,
      signOut: oidcMocks.signOut,
    };
  });

  const mod = await import("@/helpers/ForestClientUserSession");
  return mod.default as typeof import("@/helpers/ForestClientUserSession").default;
};

const makeOidcUser = (profile: Record<string, unknown>, overrides: Record<string, unknown> = {}) => ({
  access_token: "access-token",
  id_token: "id-token",
  token_type: "Bearer",
  session_state: "session-state",
  state: "state",
  profile,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  expired: false,
  scopes: ["openid", "profile", "email"],
  toStorageString: () => "",
  ...overrides,
});

const baseProfile = (overrides: Record<string, unknown> = {}) => ({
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
    oidcMocks.getOidcUser.mockResolvedValue(null);
    oidcMocks.isRedirectCallback.mockReturnValue(false);
    oidcMocks.handleSigninCallback.mockResolvedValue(undefined);
    oidcMocks.signIn.mockResolvedValue(undefined);
    oidcMocks.signOut.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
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

  describe("loadUser (OIDC profile path)", () => {
    it("loads user details, provider authority, and roles/groups from profile", async () => {
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(makeOidcUser(baseProfile()));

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
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(
        makeOidcUser(
          baseProfile({
            "custom:idp_name": "ca.bc.gov.flnr.fam.dev",
            "custom:idp_username": "BCSCUSER",
            "custom:idp_display_name": "Smith, Jane",
            given_name: "Jane",
            family_name: "Smith",
            "cognito:groups": undefined,
          }),
        ),
      );

      await session.loadUser();

      expect(session.user?.provider).toBe("bcsc");
      expect(session.user?.userId).toBe("bcsc\\BCSCUSER");
      expect(session.loadAuthorities()).toEqual(["BCSC_USER"]);
    });

    it("normalizes BC Gov standard-realm BCSC identity_provider (client ID) to bcsc", async () => {
      const session = await loadSession({ keycloakClientId: "my-bcsc-client-id" });
      oidcMocks.getOidcUser.mockResolvedValue(
        makeOidcUser(
          baseProfile({
            "custom:idp_name": undefined,
            identity_provider: "my-bcsc-client-id",
            "custom:idp_username": "BCSCUSER",
            "custom:idp_display_name": "Smith, Jane",
            given_name: "Jane",
            family_name: "Smith",
            "cognito:groups": undefined,
          }),
        ),
      );

      await session.loadUser();

      expect(session.user?.provider).toBe("bcsc");
      expect(session.user?.userId).toBe("bcsc\\BCSCUSER");
      expect(session.loadAuthorities()).toEqual(["BCSC_USER"]);
    });

    it("normalizes BC Gov standard-realm azureidir identity_provider to idir", async () => {
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(
        makeOidcUser(
          baseProfile({
            "custom:idp_name": undefined,
            identity_provider: "azureidir",
            "custom:idp_username": "JDOE",
            "cognito:groups": ["CLIENT_EDITOR"],
          }),
        ),
      );

      await session.loadUser();

      expect(session.user?.provider).toBe("idir");
      expect(session.user?.userId).toBe("idir\\JDOE");
      expect(session.loadAuthorities()).toEqual(["IDIR_USER", "CLIENT_EDITOR"]);
    });

    it("falls back to custom:idp_user_id when custom:idp_username is missing", async () => {
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(
        makeOidcUser(
          baseProfile({
            "custom:idp_username": undefined,
            "custom:idp_user_id": "idp-user-id",
          }),
        ),
      );

      await session.loadUser();

      expect(session.user?.userId).toBe("idir\\idp-user-id");
    });

    it("clears user when no OIDC user is available", async () => {
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(null);

      await session.loadUser();

      expect(session.user).toBeUndefined();
      expect(session.isLoggedIn()).toBe(false);
      expect(session.token).toBeUndefined();
    });

    it("parses formatted address and maps business name when present", async () => {
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(
        makeOidcUser(
          baseProfile({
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
          }),
        ),
      );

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
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(
        makeOidcUser(
          baseProfile({
            "custom:idp_name": "idir",
            "custom:idp_display_name": "Doe, John MIN:EX",
            given_name: undefined,
            family_name: undefined,
          }),
        ),
      );

      await session.loadUser();

      expect(session.user?.firstName).toBe("John");
      expect(session.user?.lastName).toBe("Doe");
    });

    it("splits BCeID business display name by space when first/last are missing", async () => {
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(
        makeOidcUser(
          baseProfile({
            "custom:idp_name": "bceidbusiness",
            "custom:idp_display_name": "John Doe",
            given_name: undefined,
            family_name: undefined,
          }),
        ),
      );

      await session.loadUser();

      expect(session.user?.firstName).toBe("John");
      expect(session.user?.lastName).toBe("Doe");
    });
  });

  describe("token behavior", () => {
    it("sets token from OIDC access token", async () => {
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(
        makeOidcUser(baseProfile(), { access_token: "my-access-token" }),
      );

      await session.loadUser();

      expect(session.token).toBe("my-access-token");
    });

    it("handles redirect callback when no stored user exists", async () => {
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(null);
      oidcMocks.isRedirectCallback.mockReturnValue(true);
      oidcMocks.handleSigninCallback.mockResolvedValue(
        makeOidcUser(baseProfile(), { access_token: "callback-token" }),
      );

      await session.loadUser();

      expect(oidcMocks.handleSigninCallback).toHaveBeenCalled();
      expect(session.token).toBe("callback-token");
      expect(session.isLoggedIn()).toBe(true);
    });

    it("cleans code/state from URL after successful redirect callback while preserving other params", async () => {
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(null);
      oidcMocks.isRedirectCallback.mockReturnValue(true);
      oidcMocks.handleSigninCallback.mockResolvedValue(
        makeOidcUser(baseProfile(), { access_token: "callback-token" }),
      );

      const replaceStateSpy = vi.spyOn(window.history, "replaceState");
      const originalLocation = window.location;
      Object.defineProperty(window, "location", {
        configurable: true,
        value: {
          ...originalLocation,
          href: "http://localhost:3000/dashboard?code=abc&state=xyz&fd_to=%2Fsubmissions",
          pathname: "/dashboard",
          search: "?code=abc&state=xyz&fd_to=%2Fsubmissions",
          hash: "",
        },
      });

      await session.loadUser();

      expect(replaceStateSpy).toHaveBeenCalledWith(
        window.history.state,
        document.title,
        "/dashboard?fd_to=%2Fsubmissions",
      );

      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    });
  });

  describe("login/logout behavior", () => {
    it("delegates login to OIDC signin with provider key", async () => {
      const session = await loadSession();

      session.logIn("idir");

      expect(oidcMocks.signIn).toHaveBeenCalledWith("idir");
    });

    it("clears session state, calls OIDC signOut, and redirects to /logout (D-010 final leg)", async () => {
      const session = await loadSession();
      oidcMocks.getOidcUser.mockResolvedValue(makeOidcUser(baseProfile()));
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
      expect(oidcMocks.signOut).toHaveBeenCalled();
      expect(window.location.href).toBe("/logout");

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
      const session = await loadSession();
      const exp = Math.floor(Date.now() / 1000) + 1000;
      oidcMocks.getOidcUser.mockResolvedValue(
        makeOidcUser(baseProfile({ exp }), { expires_at: exp }),
      );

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
