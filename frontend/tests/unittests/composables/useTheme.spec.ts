import { describe, it, expect, beforeEach } from "vitest";
import { nextTick } from "vue";
import { useTheme } from "@/composables/useTheme";

describe("useTheme", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-carbon-theme");
  });

  it("defaults to light mode (g10)", () => {
    const { mode, isDark } = useTheme();
    expect(mode.value).toBe("light");
    expect(isDark.value).toBe(false);
    expect(document.documentElement.getAttribute("data-carbon-theme")).toBe("g10");
  });

  it("toggles between light (g10) and dark (g100) and persists in localStorage", async () => {
    const { mode, isDark, toggleTheme } = useTheme();

    toggleTheme();
    await nextTick();
    expect(mode.value).toBe("dark");
    expect(isDark.value).toBe(true);
    expect(document.documentElement.getAttribute("data-carbon-theme")).toBe("g100");
    expect(localStorage.getItem("forest-client-theme")).toBe("dark");

    toggleTheme();
    await nextTick();
    expect(mode.value).toBe("light");
    expect(isDark.value).toBe(false);
    expect(document.documentElement.getAttribute("data-carbon-theme")).toBe("g10");
    expect(localStorage.getItem("forest-client-theme")).toBe("light");
  });
});
