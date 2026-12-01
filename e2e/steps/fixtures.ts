import { test as base, createBdd } from "playwright-bdd";

/**
 * Per-scenario context shared by step definitions.
 * `idir` mirrors the module-level flag of the Cypress cucumber steps
 * (true unless the scenario is tagged @loginAsBCeID / @loginAsBCSC).
 */
export interface ScenarioContext {
  idir: boolean;
}

export const test = base.extend<{ ctx: ScenarioContext }>({
  ctx: async ({ $tags }, use) => {
    const external = $tags.some((tag) => tag === "@loginAsBCeID" || tag === "@loginAsBCSC");
    await use({ idir: !external });
  },
});

export const { Given, When, Then, Before, After } = createBdd(test);
