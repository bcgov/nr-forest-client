import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  User,
  UserManager,
  WebStorageStateStore,
} from "oidc-client-ts";
import {
  OIDC_STORAGE_KEY_PREFIX,
  MOCK_USER_STORAGE_KEY,
  MOCK_USER_OVERRIDES_KEY,
  buildMockUser,
  seedMockUser,
  clearMockUser,
  getMockOidcUser,
  createOidcSettings,
  getUserManager,
  setUserManager,
  getOidcUser,
  isRedirectCallback,
  cleanCallbackParams,
  resolveIdpHint,
  signIn,
  handleSigninCallback,
  signOut,
  getAccessToken,
  getIdToken,
  getUserProfile,
} from "@/auth/oidc";

/**
 * `mockAuthEnabled` is a live binding that oidc.ts reads at call time, so the
 * mock exposes it through a getter: flipping `constants.mockAuthEnabled` makes
 * the next `signIn`/`getOidcUser`/`signOut` call take the other branch without
 * re-importing the module.
 */
const constants = vi.hoisted(() => ({
  mockAuthEnabled: false,
  oidcConfig: {
    authority: "https://dev.loginproxy.gov.bc.ca/auth/realms/standard",
    client_id: "client-forest-client-management-6732",
    redirect_uri: "http://localhost:3000/authCallback",
    post_logout_redirect_uri: "http://localhost:3000/logout",
    scope: "openid profile email",
    response_type: "code",
  },
}));

vi.mock("@/CoreConstants", () => ({
  get mockAuthEnabled() {
    return constants.mockAuthEnabled;
  },
  get oidcConfig() {
    return constants.oidcConfig;
  },
}));

/** A `URL` exposes the same `href`/`search`/`hash` members oidc.ts reads off Location. */
const asLocation = (href: string): Location => new URL(href) as unknown as Location;

/**
 * jsdom defines `location.assign` as an own, non-configurable property of the
 * location object, so `vi.spyOn(window.location, "assign")` cannot install a
 * spy. Swapping the whole (configurable) `window.location` accessor instead.
 */
const locationDescriptor = Object.getOwnPropertyDescriptor(window, "location")!;
const realLocation = window.location;

const mockLocationAssign = () => {
  const assign = vi.fn<[string], void>();
  Object.defineProperty(window, "location", {
    configurable: true,
    writable: true,
    value: { ...realLocation, assign },
  });
  return assign;
};

/** Stand-in for UserManager: only the members oidc.ts actually calls. */
const injectManager = (overrides: Partial<UserManager> = {}): UserManager => {
  const manager = {
    getUser: vi.fn().mockResolvedValue(null),
    removeUser: vi.fn().mockResolvedValue(undefined),
    signinRedirect: vi.fn().mockResolvedValue(undefined),
    signinRedirectCallback: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as UserManager;
  setUserManager(manager);
  return manager;
};

beforeEach(() => {
  constants.mockAuthEnabled = false;
  sessionStorage.clear();
  Object.defineProperty(window, "location", locationDescriptor);
  // The singleton is module state; the exported seam is the supported reset path.
  setUserManager(undefined);
});

afterEach(() => {
  // Must run before touching `window`: some tests stub it to undefined.
  vi.unstubAllGlobals();
  Object.defineProperty(window, "location", locationDescriptor);
  vi.restoreAllMocks();
});

describe("resolveIdpHint", () => {
  it("maps IDIR to the CSS azureidir broker alias", () => {
    expect(resolveIdpHint("idir")).toBe("azureidir");
  });

  it("keeps bceidbusiness", () => {
    expect(resolveIdpHint("bceidbusiness")).toBe("bceidbusiness");
  });

  it("maps BC Services Card to the CSS integration client id", () => {
    expect(resolveIdpHint("bcsc")).toBe("client-forest-client-management-6732");
  });

  it("passes unknown providers through lower-cased", () => {
    expect(resolveIdpHint("Other")).toBe("other");
  });
});

describe("createOidcSettings", () => {
  it("mirrors oidcConfig and keeps the public-client PKCE choices", () => {
    const settings = createOidcSettings();

    expect(settings).toMatchObject({
      authority: constants.oidcConfig.authority,
      client_id: constants.oidcConfig.client_id,
      redirect_uri: constants.oidcConfig.redirect_uri,
      post_logout_redirect_uri: constants.oidcConfig.post_logout_redirect_uri,
      response_type: "code",
      scope: "openid profile email",
      automaticSilentRenew: false,
      loadUserInfo: false,
    });
  });

  it("stores OIDC state in sessionStorage under the module's own key prefix", async () => {
    const store = createOidcSettings().userStore;

    expect(store).toBeInstanceOf(WebStorageStateStore);
    await store?.set("probe", "payload");
    expect(sessionStorage.getItem(`${OIDC_STORAGE_KEY_PREFIX}probe`)).toBe(
      "payload",
    );
    // Must not collide with the library default ("oidc.") nor leak to localStorage.
    expect(sessionStorage.getItem(`oidc.probe`)).toBeNull();
    expect(localStorage.getItem(`${OIDC_STORAGE_KEY_PREFIX}probe`)).toBeNull();
  });

  it("omits userStore when there is no window", () => {
    vi.stubGlobal("window", undefined);

    expect(createOidcSettings().userStore).toBeUndefined();
  });
});

describe("getUserManager / setUserManager", () => {
  it("builds the manager once and returns the same instance", () => {
    const first = getUserManager();

    expect(first).toBeInstanceOf(UserManager);
    expect(getUserManager()).toBe(first);
  });

  it("accepts an injected manager and clears back to lazy construction", () => {
    const manager = injectManager();
    expect(getUserManager()).toBe(manager);

    setUserManager(undefined);
    const rebuilt = getUserManager();
    expect(rebuilt).toBeInstanceOf(UserManager);
    expect(rebuilt).not.toBe(manager);
  });
});

describe("getOidcUser", () => {
  it("reads the seeded mock user without touching the UserManager", async () => {
    constants.mockAuthEnabled = true;
    seedMockUser("idir");
    const manager = injectManager();

    const user = await getOidcUser();

    expect(user?.profile["custom:idp_username"]).toBe("JDOE");
    expect(manager.getUser).not.toHaveBeenCalled();
  });

  it("returns null in mock mode when no mock user is seeded", async () => {
    constants.mockAuthEnabled = true;
    injectManager();

    await expect(getOidcUser()).resolves.toBeNull();
  });

  it("delegates to the UserManager when mock auth is off", async () => {
    const real = buildMockUser("idir");
    const manager = injectManager({
      getUser: vi.fn().mockResolvedValue(real) as unknown as UserManager["getUser"],
    });

    const user = await getOidcUser();

    expect(manager.getUser).toHaveBeenCalledTimes(1);
    expect(user).toBe(real);
  });
});

describe("isRedirectCallback", () => {
  it("is true only when both code and state are present", () => {
    expect(
      isRedirectCallback(asLocation("https://app/authCallback?code=a&state=b")),
    ).toBe(true);
  });

  it.each([
    ["only code", "https://app/authCallback?code=a"],
    ["only state", "https://app/authCallback?state=b"],
    ["no params", "https://app/authCallback"],
    ["unrelated params", "https://app/authCallback?fd_to=123"],
  ])("is false with %s", (_label, href) => {
    expect(isRedirectCallback(asLocation(href))).toBe(false);
  });

  it("defaults to the current location", async () => {
    window.history.replaceState({}, "", "/authCallback?code=a&state=b");
    expect(isRedirectCallback()).toBe(true);

    window.history.replaceState({}, "", "/clients");
    expect(isRedirectCallback()).toBe(false);
  });
});

describe("cleanCallbackParams", () => {
  it("leaves the URL alone when there are no callback params", () => {
    const replaceState = vi.spyOn(window.history, "replaceState");

    cleanCallbackParams(asLocation("https://app/clients?fd_to=123"));

    expect(replaceState).not.toHaveBeenCalled();
  });

  it("drops code and state but keeps other params and the hash", () => {
    const replaceState = vi.spyOn(window.history, "replaceState");

    cleanCallbackParams(
      asLocation("https://app/authCallback?code=a&fd_to=123&state=b#frag"),
    );

    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState.mock.calls[0]?.[2]).toBe("/authCallback?fd_to=123#frag");
  });

  it("strips the callback params from the live location by default", () => {
    window.history.replaceState({}, "", "/authCallback?code=a&state=b");

    cleanCallbackParams();

    expect(window.location.search).toBe("");
    expect(window.location.pathname).toBe("/authCallback");
  });
});

describe("buildMockUser", () => {
  it("defaults to an IDIR profile", () => {
    const user = buildMockUser("idir");

    expect(user.profile).toMatchObject({
      "custom:idp_name": "idir",
      "custom:idp_display_name": "Doe, John",
      "custom:idp_user_id": "jdoe-id",
      "custom:idp_username": "JDOE",
      email: "john.doe@gov.bc.ca",
      given_name: "John",
      family_name: "Doe",
      "cognito:groups": ["CLIENT_EDITOR"],
    });
    expect(user.profile["custom:idp_business_id"]).toBe("");
  });

  it("normalises the provider before picking the profile", () => {
    expect(buildMockUser("IDIR").profile["custom:idp_name"]).toBe("idir");
    expect(
      buildMockUser("BCeIDBusiness").profile["custom:idp_business_id"],
    ).toBe("automationinc");
  });

  it("carries a BCeID Business profile with a business id and empty names", () => {
    const user = buildMockUser("bceidbusiness");

    expect(user.profile).toMatchObject({
      "custom:idp_name": "bceidbusiness",
      "custom:idp_display_name": "Uat Test",
      "custom:idp_business_name": "Automation Inc",
      given_name: "",
      family_name: "",
      "cognito:groups": ["USER"],
    });
    expect(user.profile.birthdate).toBeUndefined();
  });

  it("carries a BCSC profile with birthdate and a JSON-encoded address", () => {
    const user = buildMockUser("bcsc");

    expect(user.profile).toMatchObject({
      "custom:idp_name": "ca.bc.gov.flnr.fam.dev",
      "custom:idp_user_id": "bcsc-test-user",
      birthdate: "1986-11-12",
      "cognito:groups": [],
    });

    const formatted = (user.profile.address as Record<string, unknown>)
      .formatted as string;
    expect(JSON.parse(formatted)).toMatchObject({
      street_address: "4000 SEYMOUR PLACE",
      locality: "VICTORIA",
      region: "BC",
      country: "CA",
    });
  });

  it("derives sub from the provider and the idp user id", () => {
    expect(buildMockUser("idir").profile.sub).toBe("idir\\jdoe-id");
    expect(buildMockUser("bceidbusiness").profile.sub).toBe(
      "bceidbusiness\\uattest",
    );
  });

  it("applies every override and rewrites sub with the new userId", () => {
    const user = buildMockUser("idir", {
      displayName: "Smith, Jane",
      userId: "jsmith",
      businessId: "biz-9",
      email: "jsmith@gov.bc.ca",
      firstName: "Jane",
      lastName: "Smith",
      businessName: "Smith Ltd",
      roles: ["ADMIN", "USER"],
      birthdate: "1990-01-02",
      address: { formatted: "{}" },
    });

    expect(user.profile).toMatchObject({
      "custom:idp_display_name": "Smith, Jane",
      "custom:idp_user_id": "jsmith",
      "custom:idp_username": "jsmith",
      "custom:idp_business_id": "biz-9",
      "custom:idp_business_name": "Smith Ltd",
      email: "jsmith@gov.bc.ca",
      given_name: "Jane",
      family_name: "Smith",
      "cognito:groups": ["ADMIN", "USER"],
      birthdate: "1990-01-02",
      sub: "idir\\jsmith",
    });
    expect(user.profile.address).toEqual({ formatted: "{}" });
  });

  it("ignores empty override objects and unset fields", () => {
    const user = buildMockUser("idir", {
      displayName: undefined,
      userId: "",
      roles: undefined,
    });

    expect(user.profile["custom:idp_username"]).toBe("JDOE");
    expect(user.profile["cognito:groups"]).toEqual(["CLIENT_EDITOR"]);
  });

  it("produces a bearer user that expires in the future with the configured scope", () => {
    const user = buildMockUser("idir");

    expect(user.token_type).toBe("Bearer");
    expect(user.access_token).toBe("mock-access-token");
    expect(user.id_token).toBe("mock-id-token");
    expect(user.scope).toBe(constants.oidcConfig.scope);
    expect(user.expired).toBe(false);
  });
});

describe("seedMockUser / getMockOidcUser / clearMockUser", () => {
  it("round-trips the seeded user through sessionStorage", () => {
    const seeded = seedMockUser("idir", { userId: "persisted" });

    expect(sessionStorage.getItem(MOCK_USER_STORAGE_KEY)).toBe(
      seeded.toStorageString(),
    );

    const read = getMockOidcUser();
    expect(read).toBeInstanceOf(User);
    expect(read?.profile["custom:idp_user_id"]).toBe("persisted");
  });

  it("is a no-op returning the user when there is no window", () => {
    constants.mockAuthEnabled = true;
    vi.stubGlobal("window", undefined);

    const user = seedMockUser("bcsc");

    expect(user.profile["custom:idp_name"]).toBe("ca.bc.gov.flnr.fam.dev");
    expect(getMockOidcUser()).toBeNull();
    clearMockUser();
  });

  it("returns null when nothing is seeded", () => {
    expect(getMockOidcUser()).toBeNull();
  });

  it("returns null instead of throwing on an unreadable payload", () => {
    sessionStorage.setItem(MOCK_USER_STORAGE_KEY, "{not json");

    expect(getMockOidcUser()).toBeNull();
  });

  it("removes only the mock user key", () => {
    sessionStorage.setItem("unrelated", "keep");
    seedMockUser("idir");

    clearMockUser();

    expect(sessionStorage.getItem(MOCK_USER_STORAGE_KEY)).toBeNull();
    expect(sessionStorage.getItem("unrelated")).toBe("keep");
  });
});

describe("signIn", () => {
  it("seeds the mock user from overrides and lands on the callback route", async () => {
    constants.mockAuthEnabled = true;
    sessionStorage.setItem(
      MOCK_USER_OVERRIDES_KEY,
      JSON.stringify({ userId: "override-user", roles: ["USER"] }),
    );
    const assign = mockLocationAssign();
    const manager = injectManager();

    await signIn("idir");

    expect(assign).toHaveBeenCalledWith("/authCallback");
    expect(getMockOidcUser()?.profile["custom:idp_user_id"]).toBe(
      "override-user",
    );
    expect(manager.signinRedirect).not.toHaveBeenCalled();
  });

  it("skips the redirect and sends kc_idp_hint through the OIDC client when mock auth is off", async () => {
    const manager = injectManager();

    await signIn("idir");

    expect(manager.signinRedirect).toHaveBeenCalledWith({
      extraQueryParams: { kc_idp_hint: "azureidir" },
    });
    expect(sessionStorage.getItem(MOCK_USER_STORAGE_KEY)).toBeNull();
  });

  // Mock sign-in reads overrides through `window`, seeds the user behind a
  // guard, then navigates unguarded: without a window the override read falls
  // back to defaults and the redirect raises rather than half-completing.
  it("rejects when there is no window to navigate", async () => {
    constants.mockAuthEnabled = true;
    vi.stubGlobal("window", undefined);

    await expect(signIn("idir")).rejects.toThrow(TypeError);
  });

  it("ignores stored overrides when mock auth is off", async () => {
    sessionStorage.setItem(
      MOCK_USER_OVERRIDES_KEY,
      JSON.stringify({ userId: "should-be-ignored" }),
    );
    const manager = injectManager();

    await signIn("bcsc");

    expect(manager.signinRedirect).toHaveBeenCalledWith({
      extraQueryParams: {
        kc_idp_hint: constants.oidcConfig.client_id,
      },
    });
  });
});

describe("handleSigninCallback", () => {
  it("passes the callback URL to the UserManager and returns the user", async () => {
    const exchanged = buildMockUser("bcsc");
    const manager = injectManager({
      signinRedirectCallback: vi
        .fn()
        .mockResolvedValue(exchanged) as unknown as UserManager["signinRedirectCallback"],
    });

    const user = await handleSigninCallback(
      "https://app/authCallback?code=a&state=b",
    );

    expect(manager.signinRedirectCallback).toHaveBeenCalledWith(
      "https://app/authCallback?code=a&state=b",
    );
    expect(user).toBe(exchanged);
  });

  it("calls back without a url when none is supplied", async () => {
    const manager = injectManager();

    await expect(handleSigninCallback()).resolves.toBeUndefined();
    expect(manager.signinRedirectCallback).toHaveBeenCalledWith(undefined);
  });
});

describe("signOut", () => {
  it("clears the mock user and leaves the OIDC client untouched", async () => {
    constants.mockAuthEnabled = true;
    seedMockUser("idir");
    const manager = injectManager();

    await signOut();

    expect(sessionStorage.getItem(MOCK_USER_STORAGE_KEY)).toBeNull();
    expect(manager.removeUser).not.toHaveBeenCalled();
  });

  it("removes the local OIDC user when mock auth is off", async () => {
    const manager = injectManager();

    await signOut();

    expect(manager.removeUser).toHaveBeenCalledTimes(1);
  });

  // Documents the open review finding: this module never contacts the IdP's
  // end_session_endpoint, so the BC Gov SSO session outlives app logout. The
  // fix belongs with LogoutPage and must be covered together with it.
  it("does not navigate to an IdP end-session endpoint", async () => {
    const assign = mockLocationAssign();
    const manager = injectManager({
      signoutRedirect: vi.fn().mockResolvedValue(undefined),
      createSignoutRequest: vi.fn(),
    } as unknown as Partial<UserManager>);

    await signOut();

    // Regression guard for the open review finding: signOut() only removes the
    // local user, so the BC Gov SSO session survives app logout. When the fix
    // lands (end_session_endpoint + id_token_hint), rewrite this test to assert
    // the new behaviour rather than deleting it.
    expect(manager.signoutRedirect).not.toHaveBeenCalled();
    expect(manager.createSignoutRequest).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(manager.removeUser).toHaveBeenCalledTimes(1);
  });
});

describe("readMockOverrides via signIn", () => {
  it.each([
    ["absent", null],
    ["blank", ""],
    ["invalid JSON", "{oops"],
    ["a JSON null", "null"],
    ["a JSON string", '"text"'],
  ])("falls back to defaults when the override payload is %s", async (_label, raw) => {
    constants.mockAuthEnabled = true;
    if (raw !== null) sessionStorage.setItem(MOCK_USER_OVERRIDES_KEY, raw);
    const assign = mockLocationAssign();

    await signIn("idir");

    expect(assign).toHaveBeenCalledWith("/authCallback");
    expect(getMockOidcUser()?.profile["custom:idp_user_id"]).toBe("jdoe-id");
  });

});

describe("token helpers", () => {
  const user = buildMockUser("idir");

  it("reads the bearer token", () => {
    expect(getAccessToken(user)).toBe("mock-access-token");
  });

  it("reads the id token", () => {
    expect(getIdToken(user)).toBe("mock-id-token");
  });

  it("returns undefined for a missing user", () => {
    expect(getAccessToken(undefined)).toBeUndefined();
    expect(getAccessToken(null)).toBeUndefined();
    expect(getIdToken(null)).toBeUndefined();
  });

  it("returns the profile, or an empty object when absent", () => {
    expect(getUserProfile(user)["custom:idp_name"]).toBe("idir");
    expect(getUserProfile(null)).toEqual({});
    expect(getUserProfile(undefined)).toEqual({});
  });
});
