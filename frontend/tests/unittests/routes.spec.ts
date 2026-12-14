import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const sessionMock = vi.hoisted(() => ({
  loadUser: vi.fn(),
  loadDetails: vi.fn(),
  loadAuthorities: vi.fn(),
}));

vi.mock("@/helpers/ForestClientUserSession", () => ({
  default: sessionMock,
}));

vi.mock("@/CoreConstants", () => ({
  featureFlags: {},
}));

const stubPage = vi.hoisted(() => () => ({ default: { template: "<div />" } }));

vi.mock("@/pages/SubmissionListPage.vue", stubPage);
vi.mock("@/pages/SubmissionReviewPage.vue", stubPage);
vi.mock("@/pages/FormBCeIDPage.vue", stubPage);
vi.mock("@/pages/FormBCSCPage.vue", stubPage);
vi.mock("@/pages/FormStaffPage.vue", stubPage);
vi.mock("@/pages/FormSubmittedPage.vue", stubPage);
vi.mock("@/pages/FormStaffConfirmationPage.vue", stubPage);
vi.mock("@/pages/UserLoadingPage.vue", stubPage);
vi.mock("@/pages/LandingPage.vue", stubPage);
vi.mock("@/pages/ErrorPage.vue", stubPage);
vi.mock("@/pages/NotFoundPage.vue", stubPage);
vi.mock("@/pages/LogoutPage.vue", stubPage);
vi.mock("@/pages/SearchPage.vue", stubPage);
vi.mock("@/pages/ClientDetailsPage.vue", stubPage);
vi.mock("@/pages/UnauthorizedErrorPage.vue", stubPage);
vi.mock("@/pages/FormStaffProcessingPage.vue", stubPage);

type User = { provider: string };

const loadRoutesModule = async () => {
  vi.resetModules();

  vi.doMock("@/helpers/ForestClientUserSession", () => ({
    default: sessionMock,
  }));
  vi.doMock("@/CoreConstants", () => ({ featureFlags: {} }));

  vi.doMock("@/pages/SubmissionListPage.vue", stubPage);
  vi.doMock("@/pages/SubmissionReviewPage.vue", stubPage);
  vi.doMock("@/pages/FormBCeIDPage.vue", stubPage);
  vi.doMock("@/pages/FormBCSCPage.vue", stubPage);
  vi.doMock("@/pages/FormStaffPage.vue", stubPage);
  vi.doMock("@/pages/FormSubmittedPage.vue", stubPage);
  vi.doMock("@/pages/FormStaffConfirmationPage.vue", stubPage);
  vi.doMock("@/pages/UserLoadingPage.vue", stubPage);
  vi.doMock("@/pages/LandingPage.vue", stubPage);
  vi.doMock("@/pages/ErrorPage.vue", stubPage);
  vi.doMock("@/pages/NotFoundPage.vue", stubPage);
  vi.doMock("@/pages/LogoutPage.vue", stubPage);
  vi.doMock("@/pages/SearchPage.vue", stubPage);
  vi.doMock("@/pages/ClientDetailsPage.vue", stubPage);
  vi.doMock("@/pages/UnauthorizedErrorPage.vue", stubPage);
  vi.doMock("@/pages/FormStaffProcessingPage.vue", stubPage);

  return import("@/routes");
};

const setUser = (user: User | undefined, authorities: string[] = []) => {
  sessionMock.loadUser.mockResolvedValue(undefined);
  sessionMock.loadDetails.mockReturnValue(user);
  sessionMock.loadAuthorities.mockReturnValue(authorities);
};

describe("routes guard characterization (BL-004)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe("unauthenticated access and fd_to", () => {
    it("redirects unauthenticated user from protected route to landing with fd_to query", async () => {
      setUser(undefined);
      const { router } = await loadRoutesModule();

      await router.push("/new-client");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("home");
      expect(router.currentRoute.value.query.fd_to).toBe("/new-client");
    });

    it("stores fd_to query param in localStorage for later redirect", async () => {
      setUser(undefined);
      const { router } = await loadRoutesModule();

      await router.push("/landing?fd_to=/submissions");
      await router.isReady();

      expect(localStorage.getItem("targetPath")).toBe("/submissions");
    });

    it("after login, redirects to stored targetPath and clears it", async () => {
      localStorage.setItem("targetPath", "/submissions/123");
      setUser({ provider: "idir" }, ["CLIENT_VIEWER"]);
      const { router } = await loadRoutesModule();

      await router.push("/submissions");
      await router.isReady();

      expect(router.currentRoute.value.path).toBe("/submissions/123");
      expect(localStorage.getItem("targetPath")).toBe("");
    });
  });

  describe("userProviderInfo behavior", () => {
    it("stores user provider in localStorage when accessing a protected route while authenticated", async () => {
      setUser({ provider: "idir" }, ["CLIENT_VIEWER"]);
      const { router } = await loadRoutesModule();

      await router.push("/search");
      await router.isReady();

      expect(localStorage.getItem("userProviderInfo")).toBe("idir");
    });

    it("stores bcsc provider in localStorage on protected route access", async () => {
      setUser({ provider: "bcsc" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/new-client-bcsc");
      await router.isReady();

      expect(localStorage.getItem("userProviderInfo")).toBe("bcsc");
    });
  });

  describe("visibleTo array provider rules", () => {
    it("allows bceidbusiness user on bceidbusiness-only route", async () => {
      setUser({ provider: "bceidbusiness" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/new-client");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("form");
    });

    it("redirects bcsc user away from bceidbusiness-only route using redirectTo", async () => {
      setUser({ provider: "bcsc" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/new-client");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("bcsc-form");
    });

    it("redirects idir user away from bceidbusiness-only route using redirectTo", async () => {
      setUser({ provider: "idir" }, ["CLIENT_EDITOR"]);
      const { router } = await loadRoutesModule();

      await router.push("/new-client");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("search");
    });

    it("redirects bceidbusiness user from idir-only route to form", async () => {
      setUser({ provider: "bceidbusiness" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/submissions");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("form");
    });

    it("redirects bcsc user from idir-only route through redirectTo chain to bcsc-form", async () => {
      // /submissions redirectTo.bcsc is "form", then /new-client redirectTo.bcsc is "bcsc-form"
      setUser({ provider: "bcsc" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/submissions");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("bcsc-form");
    });
  });

  describe("idirRoles rules", () => {
    it("allows idir user with CLIENT_VIEWER on client-details route", async () => {
      setUser({ provider: "idir" }, ["CLIENT_VIEWER"]);
      const { router } = await loadRoutesModule();

      await router.push("/clients/details/123");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("client-details");
      expect(router.currentRoute.value.meta.showUnauthorized).toBe(false);
    });

    it("allows idir user with CLIENT_EDITOR on staff-form route", async () => {
      setUser({ provider: "idir" }, ["CLIENT_EDITOR"]);
      const { router } = await loadRoutesModule();

      await router.push("/new-client-staff");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("staff-form");
      expect(router.currentRoute.value.meta.showUnauthorized).toBe(false);
    });

    it("marks staff-form as unauthorized view for idir with insufficient client role but still client user", async () => {
      // CLIENT_VIEWER is a client role but staff-form requires EDITOR/SUSPEND/ADMIN
      setUser({ provider: "idir" }, ["CLIENT_VIEWER"]);
      const { router } = await loadRoutesModule();

      await router.push("/new-client-staff");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("staff-form");
      expect(router.currentRoute.value.meta.showUnauthorized).toBe(true);
    });

    it("redirects idir user with no client roles to unauthorized-idir-role for staff route", async () => {
      setUser({ provider: "idir" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/submissions");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("unauthorized-idir-role");
    });

    it("redirects idir user with no client roles from client-details through redirectTo chain to unauthorized-idir-role", async () => {
      // client-details redirectTo.idir is "search", but search requires client roles and has no idir redirectTo,
      // so the guard falls back to unauthorized-idir-role.
      setUser({ provider: "idir" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/clients/details/123");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("unauthorized-idir-role");
    });

    it("allows any idir user on unauthorized-idir-role route (idirRoles: true)", async () => {
      setUser({ provider: "idir" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/unauthorized");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("unauthorized-idir-role");
    });
  });

  describe("redirect to landing / unauthorized / submission-list/search behavior", () => {
    it("redirects logged-in idir user from landing to search", async () => {
      setUser({ provider: "idir" }, ["CLIENT_VIEWER"]);
      const { router } = await loadRoutesModule();

      await router.push("/landing");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("search");
    });

    it("redirects logged-in bceidbusiness user from landing to form", async () => {
      setUser({ provider: "bceidbusiness" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/landing");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("form");
    });

    it("redirects logged-in bcsc user from landing to bcsc-form", async () => {
      setUser({ provider: "bcsc" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/landing");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("bcsc-form");
    });

    it("redirects idir user without client role from submissions to unauthorized-idir-role (not submission list)", async () => {
      setUser({ provider: "idir" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/submissions");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("unauthorized-idir-role");
    });

    it("allows idir user with CLIENT_VIEWER on submissions list", async () => {
      setUser({ provider: "idir" }, ["CLIENT_VIEWER"]);
      const { router } = await loadRoutesModule();

      await router.push("/submissions");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("submissions-list");
    });

    it("redirects non-idir user from unauthorized route to form per redirectTo", async () => {
      setUser({ provider: "bceidbusiness" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/unauthorized");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("form");
    });
  });

  describe("OIDC callback/loading route behavior", () => {
    it("redirects logged-in idir user from dashboard loading route to search", async () => {
      setUser({ provider: "idir" }, ["CLIENT_VIEWER"]);
      const { router } = await loadRoutesModule();

      await router.push("/dashboard");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("search");
    });

    it("redirects logged-in bceidbusiness user from /callback alias to form", async () => {
      setUser({ provider: "bceidbusiness" }, []);
      const { router } = await loadRoutesModule();

      await router.push("/callback");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("form");
    });

    it("allows unauthenticated access to dashboard callback route (loading UX)", async () => {
      setUser(undefined);
      const { router } = await loadRoutesModule();

      await router.push("/dashboard?code=abc&state=xyz");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("loading");
      expect(sessionMock.loadUser).toHaveBeenCalled();
    });
  });

  describe("public/logout route behavior", () => {
    it("allows unauthenticated access to logout route", async () => {
      setUser(undefined);
      const { router } = await loadRoutesModule();

      await router.push("/logout");
      await router.isReady();

      expect(router.currentRoute.value.name).toBe("logout");
    });
  });
});
