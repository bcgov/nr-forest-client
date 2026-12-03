import ThemeToggleComponent from "@/components/ThemeToggleComponent.vue";

describe("ThemeToggleComponent", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-carbon-theme");
    cy.mount(ThemeToggleComponent, {
      props: {
        buttonId: "theme-toggle-btn",
      },
    });
  });

  it("renders in light mode by default with stable accessible name", () => {
    cy.get("#theme-toggle-btn")
      .should("have.attr", "role", "switch")
      .and("have.attr", "aria-label", "Dark mode")
      .and("have.attr", "aria-checked", "false")
      .and("not.have.class", "is-dark");
    cy.get("cds-tooltip-content").should("contain.text", "Switch to dark mode");
  });

  it("toggles between light and dark mode on click", () => {
    cy.get("#theme-toggle-btn").click();
    cy.get("#theme-toggle-btn")
      .should("have.attr", "aria-checked", "true")
      .and("have.attr", "aria-label", "Dark mode")
      .and("have.class", "is-dark");
    cy.get("cds-tooltip-content").should("contain.text", "Switch to light mode");
    cy.document()
      .its("documentElement")
      .should("have.attr", "data-carbon-theme", "g100");

    cy.get("#theme-toggle-btn").click();
    cy.get("#theme-toggle-btn")
      .should("have.attr", "aria-checked", "false")
      .and("have.attr", "aria-label", "Dark mode")
      .and("not.have.class", "is-dark");
    cy.get("cds-tooltip-content").should("contain.text", "Switch to dark mode");
    cy.document()
      .its("documentElement")
      .should("have.attr", "data-carbon-theme", "g10");
  });
});
