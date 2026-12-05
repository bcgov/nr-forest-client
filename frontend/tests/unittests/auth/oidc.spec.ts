import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/CoreConstants", () => ({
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

describe("resolveIdpHint", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("maps IDIR to the CSS azureidir broker alias", async () => {
    const { resolveIdpHint } = await import("@/auth/oidc");
    expect(resolveIdpHint("idir")).toBe("azureidir");
  });

  it("keeps bceidbusiness", async () => {
    const { resolveIdpHint } = await import("@/auth/oidc");
    expect(resolveIdpHint("bceidbusiness")).toBe("bceidbusiness");
  });

  it("maps BC Services Card to the CSS integration client id", async () => {
    const { resolveIdpHint } = await import("@/auth/oidc");
    expect(resolveIdpHint("bcsc")).toBe("client-forest-client-management-6732");
  });

  it("passes unknown providers through lower-cased", async () => {
    const { resolveIdpHint } = await import("@/auth/oidc");
    expect(resolveIdpHint("Other")).toBe("other");
  });
});
