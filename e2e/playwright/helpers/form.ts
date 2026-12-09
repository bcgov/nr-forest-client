import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Locator helpers shared by the BDD step definitions. Ports of the Cypress
 * cucumber step logic: Carbon web components keep their <label>/<input> inside
 * open shadow roots, which Playwright CSS/text locators pierce by default.
 */
export type Root = Page | Locator;

export const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const textMatcher = (value: string): RegExp => new RegExp(escapeRegExp(value));

/**
 * Exact label match with tolerance for surrounding whitespace and optional
 * required/parenthetical markers. Anchored to avoid substring over-matches
 * such as "Phone number" matching "Secondary phone number".
 */
export const labelMatcher = (value: string): RegExp =>
  new RegExp(`^\\s*${escapeRegExp(value)}(?:\\s*\\*|\\s*\\([^)]*\\))*\\s*$`);

/** Sections that Cypress resolved with `div.frame-01:first`. */
const FIRST_FRAME_SECTIONS = ["Primary location", "Primary contact"];

/** The locator for a named section, or undefined when no section is given. */
const sectionAnchor = (page: Page, section?: string): Locator | undefined => {
  if (!section) return undefined;
  if (section === "Primary contact") {
    // BCeID renders data-text="Primary contact"; staff uses first frame-01.
    return page
      .locator('[data-text="Primary contact"]')
      .or(page.locator("div.frame-01").first())
      .first();
  }
  if (FIRST_FRAME_SECTIONS.includes(section)) return page.locator("div.frame-01").first();
  return page.locator(`[data-text="${cssAttrValue(section)}"]`).first();
};

export const scopeRoot = (page: Page, section?: string): Root =>
  sectionAnchor(page, section) ?? page;

const FIELD_HOSTS =
  "cds-text-input, cds-textarea, cds-combo-box, cds-dropdown, cds-multi-select";

export const cssAttrValue = (value: string): string => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/**
 * Section root that survives a section whose `data-text` IS user-entered text.
 *
 * `scopeRoot` matches `[data-text="<section>"]` exactly, but the staff wizard
 * derives that attribute from the record being edited:
 * `:data-text="address.locationName || 'Additional location'"`
 * (LocationsWizardStep.vue:306) and `:data-text="contactName(contact) || ''"`
 * where `contactName = \`${firstName} ${lastName}\``
 * (ContactsWizardStep.vue:268 with :210). So the anchor renames itself WHILE the
 * step types into the field it scopes. A live probe of env 2641 measured the
 * consequence: before typing, `[data-text="Additional location"]` matched 1 node;
 * after typing "Home" it matched 0 and the same node reported
 * `data-text="Home"`. Because every field helper rebuilds its chain lazily
 * (`<section>.locator(<host>).locator("input, textarea")`), the post-type value
 * assertion re-resolves against the now-vanished anchor and times out even
 * though the field was filled correctly - a scoping/timing defect, not a missing
 * field (the probe also confirmed the input was attached, visible and typed).
 *
 * Fix: read the anchor's `data-focus` once and continue from that instead. The
 * app derives it from the v-for index (`address-<n>-heading`,
 * LocationsWizardStep.vue:309; `contact-<n>-heading`,
 * ContactsWizardStep.vue:271) rather than from user input, and the probe
 * measured it stable and unique across the rename. Sections anchored on
 * `div.frame-01` or on a BCeID block carry no `data-focus`, so those fall back
 * to the plain `scopeRoot` anchor and behave exactly as before.
 */
export const stableSectionRoot = async (page: Page, section?: string): Promise<Root> => {
  const anchor = sectionAnchor(page, section);
  if (!anchor) return page;
  // count() resolves immediately instead of waiting, so a section that has not
  // rendered yet adds no latency here and still fails later inside the field
  // helper (whose message names the field). getAttribute yields null for a
  // rendered host without the attribute, i.e. for the frame-01 / BCeID sections.
  const focus = (await anchor.count().catch(() => 0)) > 0 ? await anchor.getAttribute("data-focus") : null;
  return focus ? page.locator(`[data-focus="${cssAttrValue(focus)}"]`).first() : anchor;
};

/**
 * Field host resolution, attribute arm first, rendered-label arm as fallback.
 *
 * Arm 1 - the app's dominant label contract: TextInputComponent,
 * ComboBoxInputComponent, DropdownInputComponent, MultiselectInputComponent and
 * TextareaInputComponent all bind `:aria-label="label"` on the cds-* host
 * (TextInputComponent.vue:218, ComboBoxInputComponent.vue:243,
 * DropdownInputComponent.vue:243, MultiselectInputComponent.vue:237,
 * TextareaInputComponent.vue:153). Exact attribute matching is fast and
 * unambiguous, so it is the primary arm. Arm 2 is `:not([aria-label="<label>"])`
 * guarded, which makes the two arms disjoint: any host that satisfies arm 1 is
 * excluded from arm 2, so arm 2 can only ever ADD hosts that do not follow the
 * contract. (Guarding, not list order, is what protects arm 1 - Playwright
 * resolves a selector list in document order, verified against 1.65.)
 *
 * Arm 2 - required exception, DateInputComponent. DateInputPart.vue composes
 * `cds-text-input` directly (bypassing TextInputComponent) and sets
 * `:aria-label="\`${parentTitle} ${datePartName}\`"`, i.e. "Date of birth year",
 * while the *rendered* shadow `<label>` is `:label="capitalizedDatePart"` ->
 * "Year" (DateInputPart.vue:47,74-75). So "Year"/"Month"/"Day" exist only as
 * shadow-label text and are unreachable by arm 1; the Cypress original matched
 * them with `cy.contains('label', input)` and the port dropped that. Matching
 * goes through the host's shadow `<label>` with Playwright's shadow-piercing
 * text pseudo-class, anchored by `labelMatcher` so "Year" cannot match a longer
 * label such as "Fiscal year" ("Phone number" vs "Secondary phone number" is
 * the same hazard). The EGM B3 note that the shadow-<label> arm was "unable to
 * match multi-select because title-text is not a <label>" was wrong: Carbon
 * renders multi-select/dropdown title-text inside a real <label>
 * (multi-select.js:257, dropdown.js:480), so arm 2 does reach those hosts -
 * which is why the `:not()` guard matters. Section scoping (scopeRoot) still
 * disambiguates genuinely repeated labels.
 */
export const fieldHost = (root: Root, label: string): Locator => {
  const attr = cssAttrValue(label);
  const byAttribute = FIELD_HOSTS.split(",")
    .map((tag) => `${tag.trim()}[aria-label="${attr}"]`)
    .join(", ");
  const byRenderedLabel = FIELD_HOSTS.split(",")
    .map(
      (tag) =>
        `${tag.trim()}:not([aria-label="${attr}"]):has(label:text-matches("${cssAttrValue(labelMatcher(label).source)}"))`,
    )
    .join(", ");
  return root.locator(`${byAttribute}, ${byRenderedLabel}`).first();
};

const alphanumeric = (value: string): string => value.replace(/[^a-z0-9]/gi, "").toLowerCase();

const expectInputValue = async (input: Locator, expected: string): Promise<void> => {
  const masked = await input.evaluate((el) => {
    const field = el as HTMLInputElement;
    return Boolean(field.getAttribute("v-mask") || field.getAttribute("mask"));
  });
  if (masked) {
    // Compare the FULL alphanumeric content, not just digits: masks can include
    // letter tokens (identification numbers), and digit-only comparison passed
    // even when every character was wrong (EGM V-11).
    await expect.poll(async () => alphanumeric(await input.inputValue()), {
      message: `masked input did not settle to "${expected}"`,
    }).toBe(alphanumeric(expected));
  } else {
    await expect(input).toHaveValue(expected);
  }
};

export const typeInto = async (root: Root, label: string, text: string): Promise<void> => {
  const input = fieldHost(root, label).locator("input, textarea").first();
  await input.scrollIntoViewIfNeeded();
  // User-faithful focus: normal click first; locator.focus() only as a retry
  // (it sets focus without bypassing hit-target checks - never force).
  try {
    await input.click({ timeout: 15_000 });
  } catch {
    await input.focus();
  }
  try {
    await input.pressSequentially(text, { timeout: 30_000 });
  } catch {
    // Slow Carbon re-renders can abort per-key typing. Clear first, then retype
    // as keyboard input - retrying onto a partially-typed value would append
    // (EGM V-12).
    await input.focus();
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    await input.page().keyboard.press(`${modifier}+A`);
    await input.page().keyboard.press("Backspace");
    await input.pressSequentially(text, { timeout: 30_000 });
  }
  await expectInputValue(input, text);
};

export const clearInput = async (root: Root, label: string): Promise<void> => {
  await fieldHost(root, label).locator("input, textarea").first().clear();
};

export const replaceInput = async (root: Root, label: string, text: string): Promise<void> => {
  const input = fieldHost(root, label).locator("input, textarea").first();
  await input.scrollIntoViewIfNeeded();
  // User-faithful focus + clear: normal click (focus() retry, never force),
  // then select-all + Backspace exactly like a keyboard user would.
  try {
    await input.click({ timeout: 15_000 });
  } catch {
    await input.focus();
  }
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await input.page().keyboard.press(`${modifier}+A`);
  await input.page().keyboard.press("Backspace");
  try {
    await input.pressSequentially(text, { timeout: 30_000 });
  } catch {
    await input.focus();
    await input.page().keyboard.press(`${modifier}+A`);
    await input.page().keyboard.press("Backspace");
    await input.pressSequentially(text, { timeout: 30_000 });
  }
  await expectInputValue(input, text);
};

/** Textarea host by the same aria-label contract (V-07: the previous
 *  `div.cds-text-input-label span` filter matched only hand-slotted pages;
 *  TextareaInputComponent binds :aria-label on the host, line 153). */
export const areaHost = (root: Root, label: string): Locator =>
  root.locator(`cds-textarea[aria-label="${cssAttrValue(label)}"]`).first();

export const typeIntoArea = async (root: Root, label: string, text: string): Promise<void> => {
  const input = areaHost(root, label).locator("textarea").first();
  await input.scrollIntoViewIfNeeded();
  await input.pressSequentially(text, { timeout: 30_000 });
};

export const clearArea = async (root: Root, label: string): Promise<void> => {
  await areaHost(root, label).locator("textarea").first().clear();
};

const comboItemSelector = (value: string): string => {
  const v = cssAttrValue(value);
  return `cds-combo-box-item[data-value="${v}"], cds-combo-box-item[data-value^="${v}"]`;
};

const isComboOpen = async (host: Locator): Promise<boolean> => {
  if ((await host.locator('[aria-expanded="true"]').count()) > 0) return true;
  if ((await host.getAttribute("open")) !== null) return true;
  return (await host.locator("[role='option']").filter({ visible: true }).count()) > 0;
};

const waitOptionalApi = async (page: Page, api?: RegExp): Promise<void> => {
  if (!api) return;
  await page
    .waitForResponse((r) => r.request().method() === "GET" && api.test(r.url()), { timeout: 3_000 })
    .catch(() => undefined);
};

const ensureComboOpen = async (
  page: Page,
  host: Locator,
  opener: Locator,
  api?: RegExp,
  force = false,
): Promise<void> => {
  if (!force && (await isComboOpen(host))) return;
  const maybeResponse = waitOptionalApi(page, api);
  await opener.click();
  await maybeResponse;
  const opened = await expect
    .poll(async () => isComboOpen(host), { timeout: 5_000 })
    .toBe(true)
    .then(() => true)
    .catch(() => false);
  if (opened) return;
  // The first click can land mid-re-render, or toggle a momentarily-open menu
  // closed (observed on deployed opendata latency). Re-click and allow a longer
  // settle before failing.
  await opener.click();
  await expect.poll(async () => isComboOpen(host), { timeout: 10_000 }).toBe(true);
};

const visibleComboItem = (host: Locator, value: string): Locator =>
  host.locator(comboItemSelector(value)).filter({ visible: true }).first();

const clickVisibleComboItem = async (
  page: Page,
  host: Locator,
  opener: Locator,
  value: string,
  api?: RegExp,
): Promise<void> => {
  const attemptClick = async (onClicked?: () => void): Promise<void> => {
    const item = visibleComboItem(host, value);
    // Fast-fail on upstream outage instead of burning the full wait, and keep
    // the wait itself inside the scenario budget (EGM F-09/V-16; a 60 s wait
    // inside a 30 s test timeout only "works" thanks to CI retries).
    // The vendor outage has two renderings: the global actionable notification
    // (ErrorNotificationGroupingComponent "Something went wrong") and the
    // step-local inline notification "BC Registries is down"
    // (BcRegisteredClientInformationWizardStep.vue#bcRegistryDownNotification).
    // Matching only the former reports "neither a suggestion nor an error
    // notification" while the app is displaying the latter.
    const actionableNotice = host
      .page()
      .locator("cds-actionable-notification")
      .filter({ hasText: /something went wrong|network|error/i })
      .first();
    const registryDownNotice = host.page().locator("cds-inline-notification#bcRegistryDownNotification");
    const notice = actionableNotice.or(registryDownNotice).first();
    const outcome = await Promise.race([
      item.waitFor({ state: "visible", timeout: 20_000 }).then(() => "item" as const).catch(() => "none" as const),
      notice.waitFor({ state: "visible", timeout: 20_000 }).then(() => "notice" as const).catch(() => "none" as const),
    ]);
    if (outcome !== "item") {
      const noticeText = (await notice.innerText().catch(() => "")).replace(/\s+/g, " ");
      throw new Error(
        `Autocomplete suggestion "${value}" never appeared` +
          (outcome === "notice"
            ? `; app reported: ${noticeText.slice(0, 220)}`
            : "; neither a suggestion nor an error notification within 20 s"),
      );
    }
    const secondResponse = api
      ? page.waitForResponse((r) => r.request().method() === "GET" && api.test(r.url()), { timeout: 60_000 })
      : undefined;
    try {
      await item.click();
      onClicked?.();
    } catch (clickError) {
      void Promise.resolve(secondResponse).catch(() => undefined);
      throw clickError;
    }
    if (secondResponse) {
      // Browser may serve cached code responses without a network request; accept UI state.
      await Promise.race([
        secondResponse.catch(() => undefined),
        expect.poll(async () => !(await isComboOpen(host)), { timeout: 15_000 }).toBe(true).catch(() => undefined),
      ]);
    }
  };

  let clicked = false;
  try {
    await attemptClick(() => {
      clicked = true;
    });
  } catch (error) {
    if (clicked) throw error;
    // Retry once only for click/actionability failures: re-open, re-wait, click again.
    await ensureComboOpen(page, host, opener, api, true);
    await attemptClick();
  }
};

export const selectFromInput = async (root: Root, label: string, value: string): Promise<void> => {
  const host = fieldHost(root, label);
  const trigger = host.locator("[part='trigger-button']").first();
  // selectFromInput is used by BDD steps with a Page root; scope the page lookup from the host.
  const page = host.page();
  await ensureComboOpen(page, host, trigger);
  await clickVisibleComboItem(page, host, trigger, value);
};

const isMultiselectOpen = async (host: Locator): Promise<boolean> => {
  if ((await host.getAttribute("open")) !== null) return true;
  if ((await host.locator('[aria-expanded="true"]').count()) > 0) return true;
  return (await host.locator("cds-multi-select-item").filter({ visible: true }).count()) > 0;
};

const multiselectTrigger = (host: Locator): Locator =>
  host.locator("[part='trigger-button'], button[aria-haspopup='listbox'], [role='button']").first();

const ensureMultiselectOpen = async (host: Locator): Promise<void> => {
  if (await isMultiselectOpen(host)) return;
  await multiselectTrigger(host).click();
  await expect.poll(async () => isMultiselectOpen(host), { timeout: 5_000 }).toBe(true);
};

const visibleMultiselectItem = (host: Locator, value: string): Locator => {
  const v = cssAttrValue(value);
  return host
    .locator(`cds-multi-select-item[data-value="${v}"], cds-multi-select-item[value="${v}"]`)
    .filter({ visible: true })
    .first();
};

const isMultiselectItemSelected = async (item: Locator): Promise<boolean> =>
  item.evaluate((el) => {
    const node = el as HTMLElement & { selected?: boolean };
    return Boolean(node.selected) || node.getAttribute("aria-selected") === "true";
  });

export const selectFromMultiselect = async (
  root: Root,
  label: string,
  value: string,
): Promise<void> => {
  const host = fieldHost(root, label);
  await host.scrollIntoViewIfNeeded();

  for (let attempt = 0; attempt < 3; attempt++) {
    await ensureMultiselectOpen(host);
    const item = visibleMultiselectItem(host, value);
    await item.waitFor({ state: "visible", timeout: 30_000 });
    await item.scrollIntoViewIfNeeded();

    if (await isMultiselectItemSelected(item)) return;

    await item.click();

    const selected = await expect
      .poll(async () => isMultiselectItemSelected(visibleMultiselectItem(host, value)), { timeout: 5_000 })
      .toBe(true)
      .then(() => true)
      .catch(() => false);
    if (selected) {
      // Carbon multiselect may close after a pick; leave state stable for the next pick.
      if (await isMultiselectOpen(host)) {
        await multiselectTrigger(host).click().catch(() => undefined);
        await expect.poll(async () => isMultiselectOpen(host), { timeout: 3_000 }).toBe(false).catch(() => undefined);
      }
      return;
    }

    // Menu/item can re-render or close; retry from a known open state.
    if (!(await isMultiselectOpen(host))) continue;
  }

  throw new Error(`Could not select multiselect option "${value}" for "${label}".`);
};

const AUTOCOMPLETE_API: Record<string, RegExp> = {
  "Client name": /\/api\/(clients|opendata)\//,
  "BC registered business name": /\/api\/(clients|opendata)\//,
  "Street address or PO box": /\/api\/address/,
};

export const autocompleteSelect = async (
  page: Page,
  root: Root,
  label: string,
  search: string,
  value: string,
): Promise<void> => {
  const api = AUTOCOMPLETE_API[label];
  const waitApi = () =>
    api
      ? page.waitForResponse(
          (r) => r.request().method() === "GET" && api.test(r.url()),
          { timeout: 60_000 },
        )
      : Promise.resolve(undefined);

  const host = fieldHost(root, label);
  const input = host.locator("input").first();
  const firstResponse = waitApi();
  await input.pressSequentially(search, { delay: 30 });
  // Cached responses may not produce a network request; UI state (open/items) is the fallback.
  await Promise.resolve(firstResponse).catch(() => undefined);

  await ensureComboOpen(page, host, input, api);
  await clickVisibleComboItem(page, host, input, value, api);
};

/**
 * Keyboard-only autocomplete selection for future BDD coverage. Focuses the input,
 * types the search term, waits for the API response, moves with ArrowDown until
 * the target option is highlighted, then confirms with Enter.
 */
export const autocompleteSelectByKeyboard = async (
  page: Page,
  root: Root,
  label: string,
  search: string,
  value: string,
): Promise<void> => {
  const api = AUTOCOMPLETE_API[label];
  const waitApi = () =>
    api
      ? page.waitForResponse(
          (r) => r.request().method() === "GET" && api.test(r.url()),
          { timeout: 60_000 },
        )
      : Promise.resolve(undefined);

  const host = fieldHost(root, label);
  const input = host.locator("input").first();
  await input.focus();
  const firstResponse = waitApi();
  await input.pressSequentially(search, { delay: 30 });
  await Promise.resolve(firstResponse).catch(() => undefined);

  await ensureComboOpen(page, host, input, api);
  await visibleComboItem(host, value).waitFor({ state: "visible", timeout: 60_000 });

  const isHighlighted = async (): Promise<boolean> => {
    const activeId = await input.getAttribute("aria-activedescendant");
    if (activeId) {
      const escapedId = activeId.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      const activeValue = await host.locator(`[id="${escapedId}"]`).first().getAttribute("data-value");
      if (activeValue === value || activeValue?.startsWith(value)) return true;
    }
    const highlighted = host
      .locator(
        [
          `cds-combo-box-item[data-value="${cssAttrValue(value)}"][highlighted]`,
          `cds-combo-box-item[data-value^="${cssAttrValue(value)}"][highlighted]`,
          `cds-combo-box-item[data-value="${cssAttrValue(value)}"][active]`,
          `cds-combo-box-item[data-value^="${cssAttrValue(value)}"][active]`,
        ].join(", "),
      )
      .first();
    return (await highlighted.count()) > 0;
  };

  if (await isHighlighted()) {
    await input.press("Enter");
    return;
  }

  for (let attempt = 0; attempt < 20; attempt++) {
    await input.press("ArrowDown");
    const highlighted = await expect
      .poll(isHighlighted, { timeout: 1_000 })
      .toBe(true)
      .then(() => true)
      .catch(() => false);
    if (highlighted) {
      await input.press("Enter");
      return;
    }
  }

  throw new Error(
    `Could not highlight autocomplete option "${value}" for "${label}" using keyboard selection.`,
  );
};

const BUTTON_KINDS = ["input", "button", "cds-button", "cds-modal-footer-button", "cds-side-nav-link"];

/** Visible button-like elements whose data-text/text/value contains `name`. */
const buttonCandidates = (root: Root, name: string): Locator => {
  const visible = BUTTON_KINDS.map((kind) => `${kind}:visible`).join(", ");
  const byAttr = BUTTON_KINDS.flatMap((kind) => [
    `${kind}:visible[data-text*="${cssAttrValue(name)}"]`,
    `${kind}:visible[value*="${cssAttrValue(name)}"]`,
  ]).join(", ");
  return root.locator(visible).filter({ hasText: textMatcher(name) }).or(root.locator(byAttr));
};

export const clickButton = async (page: Page, name: string): Promise<void> => {
  // If an open modal holds a matching button, target it to avoid covered background elements.
  const modal = page.locator("cds-modal[open]").first();
  const inModal = (await modal.count()) > 0 && (await buttonCandidates(modal, name).count()) > 0;
  const target = buttonCandidates(inModal ? modal : page, name).first();
  await expect(target).toBeVisible();
  // cds-button can be below viewport; actionability alone may not scroll in time.
  // Re-resolve per click by keeping locators lazy and scrolling before each click.
  await target.scrollIntoViewIfNeeded();
  // Shadow-DOM trap: for cds-button / cds-modal-footer-button the HOST never reports
  // "disabled"; the real <button> lives in the shadow root. Wait for it to be enabled
  // (as a user waits for the button to light up) so the click is not swallowed.
  const inner = target.locator("button");
  if ((await inner.count()) > 0) {
    await expect(inner.first()).toBeEnabled({ timeout: 30_000 });
  }
  await target.click();
};

/**
 * Notification host for a location/kind pair. One locator for both audiences:
 * assertions read host textContent, which pierces open shadow roots, so the
 * old `div span.body-compact-01` tail and the idir fork were Cypress residue
 * (EGM F-13/V-09).
 */
export const notificationLocator = (page: Page, location: string, kind: string): Locator => {
  if (location.toLowerCase().includes("top")) {
    return page.locator(
      `cds-actionable-notification[id="fuzzy-match-notification-global"][kind="${cssAttrValue(kind)}"]`,
    );
  }
  return page.locator(
    `cds-inline-notification[data-text="${cssAttrValue(location)}"][kind="${cssAttrValue(kind)}"]`,
  );
};

export type FieldKind = "text" | "textreplace" | "select" | "autocomplete" | "multiselect" | string;

/** Fills one row of a "Field name | Value | Type" table within an optional section. */
export const fillRow = async (
  page: Page,
  [rawField, value, kind]: string[],
  section?: string,
  /** The Cypress "address" table did not scope multiselect rows to the section. */
  scopeMultiselect = true,
): Promise<void> => {
  const field = rawField.trim();
  // Resolved once per row, BEFORE the row can mutate a `data-text` anchor that is
  // itself derived from the value being typed (see stableSectionRoot).
  const root = await stableSectionRoot(page, section);
  switch (kind) {
    case "text":
      return typeInto(root, field, value);
    case "textreplace":
      return replaceInput(root, field, value);
    case "select":
      return selectFromInput(root, field, value);
    case "autocomplete":
      return autocompleteSelect(page, root, field, value, value);
    case "multiselect":
      return selectFromMultiselect(scopeMultiselect ? root : page, field, value);
    default:
      // Unhandled kinds (e.g. "textbox") were ignored by the Cypress step as well.
      return undefined;
  }
};

const FONT_PROPS = new Set(["font-family", "font-weight", "font-size"]);

export const expectComputedStyle = async (
  element: Locator,
  property: string,
  expected: string,
): Promise<void> => {
  if (!FONT_PROPS.has(property)) throw new Error(`Unsupported CSS property ${property}`);
  const actual = await element.evaluate(
    (el, prop) => getComputedStyle(el).getPropertyValue(prop),
    property,
  );
  expect(actual.trim().toLowerCase()).toMatch(new RegExp(`^${escapeRegExp(expected.toLowerCase())}`));
};

export const SCOPE_SELECTORS: Record<string, string> = {
  form: 'div[role="main"]',
  top: 'div[role="header"]',
  bottom: 'div[role="footer"]',
};

/* Id-based helpers: Cypress `#id` selectors used by the form specs. */

/** Port of cy.fillFormEntry / cy.get(id).shadow().find(input). */
export const fillById = async (page: Page, selector: string, value: string): Promise<void> => {
  const host = page.locator(selector).first();
  await expect(host).toBeVisible();
  const input = host.locator("input, textarea").first();
  await input.fill(value);
  await input.blur();
};

/** Opens, clicks the item by data-value, closes like a user (EGM A2/F-03: no
 *  more writing `el.open=false`, which skipped the component's close logic). */
export const selectOptionById = async (page: Page, selector: string, value: string): Promise<void> => {
  const host = page.locator(selector).first();
  await expect(host).toBeVisible();
  const isMulti = await host.evaluate((el) => el.tagName.toLowerCase() === "cds-multi-select");
  const listboxOpen = async (): Promise<boolean> =>
    isMulti ? isMultiselectOpen(host) : isComboOpen(host);

  const closeMenu = async (): Promise<void> => {
    // Toggle via the trigger - NOT Escape: traced live, Escape bubbles up and
    // closes the whole advanced-search panel (Carbon overlays are Esc-dismissable),
    // hiding every field for the remaining steps.
    if (!(await listboxOpen())) return;
    await host.locator("[part='trigger-button']").first().click({ timeout: 10_000 });
    await expect.poll(listboxOpen, { timeout: 5_000 }).toBe(false);
  };

  for (let attempt = 0; attempt < 3; attempt++) {
    if (!(await listboxOpen())) {
      await host.locator("[part='trigger-button']").first().click();
      await expect.poll(listboxOpen, { timeout: 5_000 }).toBe(true);
    }
    const item = host.locator(`[data-value="${cssAttrValue(value)}"]`).first();
    try {
      await item.waitFor({ state: "attached", timeout: 5_000 });
      if (isMulti) {
        const selected = await item.evaluate((el) => Boolean((el as unknown as { selected?: boolean }).selected));
        if (!selected) await item.click({ timeout: 5_000 });
        await closeMenu();
      } else {
        await item.click({ timeout: 5_000 });
      }
      return;
    } catch (error) {
      if (attempt === 2) throw error;
      // The menu/item can detach during Carbon re-renders; close and retry.
      await closeMenu().catch(() => undefined);
    }
  }
};

/** Port of cy.selectAutocompleteEntry: types the search, then clicks the item by data-id. */
export const autocompleteById = async (
  page: Page,
  selector: string,
  search: string,
  dataId: string,
): Promise<void> => {
  const host = page.locator(selector).first();
  await expect(host).toBeVisible();
  await host.locator("input").first().pressSequentially(search, { delay: 10 });
  // Backslashes/quotes in ids (e.g. IDIR\\JRYAN or legal names with ") must be escaped inside a CSS string.
  await host.locator(`cds-combo-box-item[data-id="${cssAttrValue(dataId)}"]`).first().click();
};
