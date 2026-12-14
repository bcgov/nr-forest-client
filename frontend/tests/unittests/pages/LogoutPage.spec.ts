import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";

const coreConstantsMock = vi.hoisted(() => ({
  checkEnv: vi.fn(),
  frontendUrl: "http://localhost:3000",
}));

vi.mock("@/CoreConstants", () => coreConstantsMock);

import LogoutPage from "@/pages/LogoutPage.vue";

describe("LogoutPage.vue", () => {
  const originalLocation = window.location;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    coreConstantsMock.checkEnv.mockReturnValue("");
    coreConstantsMock.frontendUrl = "http://localhost:3000";
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, href: "http://localhost/current" },
    });
  });

  afterEach(() => {
    localStorage.clear();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  const mountPage = () =>
    mount(LogoutPage, {
      global: {
        stubs: {
          // Avoid asset/template noise; component behavior is redirect-focused.
        },
      },
    });

  it("redirects to provider-specific logout URL and clears userProviderInfo", () => {
    localStorage.setItem("userProviderInfo", "idir");
    coreConstantsMock.checkEnv.mockImplementation((key: string) => {
      if (key === "VITE_LOGOUT_IDIR_URL") return "https://idp.example/logout";
      return "";
    });

    mountPage();

    expect(coreConstantsMock.checkEnv).toHaveBeenCalledWith("VITE_LOGOUT_IDIR_URL");
    expect(localStorage.getItem("userProviderInfo")).toBe("");
    expect(window.location.href).toBe("https://idp.example/logout");
  });

  it("redirects BCSC users to configured BCSC logout URL", () => {
    localStorage.setItem("userProviderInfo", "bcsc");
    coreConstantsMock.checkEnv.mockImplementation((key: string) => {
      if (key === "VITE_LOGOUT_BCSC_URL") return "https://bcsc.example/logout";
      return "";
    });

    mountPage();

    expect(coreConstantsMock.checkEnv).toHaveBeenCalledWith("VITE_LOGOUT_BCSC_URL");
    expect(window.location.href).toBe("https://bcsc.example/logout");
  });

  it("redirects BCeID Business users to configured BCEIDBUSINESS logout URL", () => {
    localStorage.setItem("userProviderInfo", "bceidbusiness");
    coreConstantsMock.checkEnv.mockImplementation((key: string) => {
      if (key === "VITE_LOGOUT_BCEIDBUSINESS_URL") {
        return "https://bceid.example/logout";
      }
      return "";
    });

    mountPage();

    expect(coreConstantsMock.checkEnv).toHaveBeenCalledWith(
      "VITE_LOGOUT_BCEIDBUSINESS_URL",
    );
    expect(window.location.href).toBe("https://bceid.example/logout");
  });

  it("falls back to frontendUrl when provider logout URL is not configured", () => {
    localStorage.setItem("userProviderInfo", "idir");
    coreConstantsMock.checkEnv.mockReturnValue("");

    mountPage();

    expect(localStorage.getItem("userProviderInfo")).toBe("");
    expect(window.location.href).toBe("http://localhost:3000");
  });

  it("falls back to frontendUrl when userProviderInfo is missing", () => {
    coreConstantsMock.checkEnv.mockReturnValue("");

    mountPage();

    expect(coreConstantsMock.checkEnv).toHaveBeenCalledWith("VITE_LOGOUT__URL");
    expect(localStorage.getItem("userProviderInfo")).toBe("");
    expect(window.location.href).toBe("http://localhost:3000");
  });
});
