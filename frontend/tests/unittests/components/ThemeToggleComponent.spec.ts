import { describe, it, expect, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import ThemeToggleComponent from "@/components/ThemeToggleComponent.vue";

describe("ThemeToggleComponent.vue", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-carbon-theme");
  });

  it("renders a switch with stable accessible name 'Dark mode'", () => {
    const wrapper = mount(ThemeToggleComponent, {
      props: {
        buttonId: "theme-toggle-btn",
      },
    });

    const button = wrapper.find("button[role='switch']");
    expect(button.exists()).toBe(true);
    expect(button.attributes("id")).toBe("theme-toggle-btn");
    expect(button.attributes("data-id")).toBe("theme-toggle-btn");
    expect(button.attributes("aria-label")).toBe("Dark mode");
    expect(button.attributes("aria-checked")).toBe("false");
    expect(wrapper.find("cds-tooltip-content").text()).toBe("Switch to dark mode");
  });

  it("flips aria-checked and tooltip text on click while keeping aria-label constant", async () => {
    const wrapper = mount(ThemeToggleComponent, {
      props: {
        buttonId: "theme-toggle-btn",
      },
    });

    const button = wrapper.find("button[role='switch']");

    await button.trigger("click");
    expect(button.attributes("aria-checked")).toBe("true");
    expect(button.attributes("aria-label")).toBe("Dark mode");
    expect(wrapper.find("cds-tooltip-content").text()).toBe("Switch to light mode");
    expect(document.documentElement.getAttribute("data-carbon-theme")).toBe("g100");

    await button.trigger("click");
    expect(button.attributes("aria-checked")).toBe("false");
    expect(button.attributes("aria-label")).toBe("Dark mode");
    expect(wrapper.find("cds-tooltip-content").text()).toBe("Switch to dark mode");
    expect(document.documentElement.getAttribute("data-carbon-theme")).toBe("g10");
  });
});
