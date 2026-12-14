import { expect, type Locator, type Page } from "@playwright/test";

import {
  DATE_OF_BIRTH_TITLE,
  PAGE_FIELD_ID_BY_LABEL,
  datePartFieldIdsForLabel,
  fieldSelector,
  groupFieldSelectorsFor,
  GROUP_SECTION_SELECTOR,
  parseGroupSectionKey,
  pickKeyedArmIndex,
  staticSectionSelectorForTitle,
  type FieldScope,
} from "./test-keys.ts";

/**
 * Locator helpers shared by the BDD step definitions. Ports of the Cypress
 * cucumber step logic: Carbon web components keep their <label>/<input> inside
 * open shadow roots, which Playwright CSS/text locators pierce by default.
 *
 * ## Fallback-first, always
 *
 * Every resolver below tries the stable `data-test` keys mirrored in
 * `helpers/test-keys.ts` and, when that yields no single unambiguous element, falls
 * through to the label / `data-text` / `data-focus` anchors that work against the deployed
 * build. The hooks arrive with `adc9fc51d`, which is not yet on `main`, so the target this
 * suite points at still serves a bundle predating them - an inference from branch state,
 * not a fresh probe of the deployed page - and the label arms therefore stay load-bearing.
 * Whatever is actually deployed, this file must
 * stay a strict superset of the previous behaviour, never a replacement: a key arm that
 * cannot resolve must leave the old path reachable, not fail the step.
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

const FIELD_HOSTS =
  "cds-text-input, cds-textarea, cds-combo-box, cds-dropdown, cds-multi-select";

/** The host tag `TextareaInputComponent` keys - see {@link areaHost}. */
const TEXTAREA_HOST = "cds-textarea";

export const cssAttrValue = (value: string): string => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/* -------------------------------------------------------------------------- */
/* stable `data-test` arms: key first, today's anchors as the fallback         */
/* -------------------------------------------------------------------------- */

/**
 * The `[data-test]` value of a rendered element, or undefined when it has none.
 * `getAttribute` on a resolved locator is a plain DOM read; a host without the
 * attribute yields null rather than throwing, so callers treat null as "no key".
 */
const dataTestAttr = async (locator: Locator): Promise<string | undefined> =>
  (await locator.getAttribute("data-test").catch(() => null)) ?? undefined;

/**
 * The group section key for a section anchor, read off the DOM.
 *
 * An accordion's own `data-text` is user-entered
 * (`address.locationName || 'Additional location'`, LocationsWizardStep.vue:319;
 * `contactName(contact) || ''`, ContactsWizardStep.vue:280), so a scenario that names
 * a section by its typed value ("Home", "MARCEL ST. AMANT", the self-renaming
 * `"<firstName> "`, "PARMJIT BHAYANA") can anchor on the accordion but learns nothing
 * about the record from the title. The group component renders it though, and that
 * element carries the key: `sectionTestKey` on its root div
 * (StaffLocationGroupComponent.vue:249, StaffContactGroupComponent.vue:153). Because
 * the key encodes both kind and index, the caller never has to infer either from
 * wording.
 *
 * Checked in two shapes, because the same title lands on two different elements:
 * - a BCeID / BCSC block keys the very element that carries `data-text`
 *   (ContactGroupComponent.vue:135 has both), so the anchor's own key answers;
 * - a staff accordion carries no key at all, deliberately: `cds-accordion-item` is
 *   left unkeyed because its `data-text` renames itself as the user types and its
 *   `data-focus` is the app's own focus/scroll contract
 *   (`frontend/docs/test-addressability.md:68-73`), so the key comes from the single
 *   group block it renders.
 *
 * A descendant match, not `:scope > …`: what the caller needs is "this section owns
 * exactly one group block", and the count check below asserts that directly, so the
 * arm does not also have to assume how many wrapper elements Vue or Carbon leave
 * between the accordion item and the block's root. If a section ever did nest
 * another, the query returns two nodes and the caller falls back to today's anchor —
 * the same outcome `:scope >` was meant to protect, minus an unverifiable DOM claim.
 *
 * That count check is also what rejects a title covering several accordions: with two
 * still-unnamed rows `[data-text="Additional location"]` matches both, so the count is
 * 2 and the caller keeps the `data-focus`-anchored root that already scopes correctly.
 * The index is never taken from on-screen position either:
 * `frontend/src/helpers/testKeys.ts:47-51` documents that a record id and its position
 * diverge after a deletion.
 */
const groupSectionKeyFor = async (anchor: Locator): Promise<string | undefined> => {
  const own = await dataTestAttr(anchor);
  if (own && parseGroupSectionKey(own)) return own;
  const blocks = anchor.locator(GROUP_SECTION_SELECTOR);
  if ((await blocks.count().catch(() => 0)) !== 1) return undefined;
  const key = await dataTestAttr(blocks.first());
  return key && parseGroupSectionKey(key) ? key : undefined;
};

/** A section's keyed root, plus the group record it names when it is one block. */
type SectionResolution = { anchor: Locator; scope?: FieldScope };

/**
 * The section a feature-file title names, resolved to its `data-test` key.
 *
 * Two ways a key exists:
 * 1. `staticSectionSelectorForTitle` — "Primary location" / "Primary contact". The
 *    wizard passes `:id="0"` to exactly one group component (LocationsWizardStep.vue:285,
 *    ContactsWizardStep.vue:247) and the staff and BCeID forms never render together, so
 *    `section-location-0` names one element.
 * 2. A renamed staff accordion — the key is read back off the group block it renders, via
 *    `groupSectionKeyFor`.
 *
 * Both are gated on an explicit `count() === 1`, never `.first()` and never `> 0`. The
 * scheme's own promise is that "Each key matches exactly one element"
 * (`frontend/docs/test-addressability.md:60`), and a duplicate is called out as "a data
 * bug in the flow, not in the key scheme" (`:103`) - i.e. never expected from a test's
 * point of view. So a count of 2 means this arm cannot be trusted for this call and
 * today's label-based anchor is the safer answer. `count()` resolves immediately instead
 * of waiting, so a section that has not rendered yet adds no latency and still fails
 * later inside the field helper, whose message names the field - the contract the
 * frame-01 path already had.
 *
 * Kind and index come from the key itself (`parseGroupSectionKey`), never from the title's
 * wording: `I fill the "Home" address with...` (staffCreate.feature:49) and
 * `I fill the "MARCEL ST. AMANT" information with...` (`:60`) name records whose titles
 * carry no kind noun at all, so wording-based inference would silently skip exactly the
 * scenarios this change is meant to accelerate.
 */
const resolveSectionScope = async (
  page: Page,
  section: string,
): Promise<SectionResolution | undefined> => {
  const staticSelector = staticSectionSelectorForTitle(section);
  if (staticSelector) {
    const keyed = page.locator(staticSelector);
    if ((await keyed.count().catch(() => 0)) !== 1) return undefined;
    const key = await dataTestAttr(keyed);
    if (!key) return undefined;
    // "section-location-0" parses; the two `additional-*` container keys do not, and they
    // name a list rather than one record (see CONTAINER_SECTION_TITLE_KEYS in test-keys.ts), so
    // they are not used as a field scope.
    const scope = parseGroupSectionKey(key);
    return scope ? { anchor: keyed, scope } : undefined;
  }

  /*
   * The accordion path. `data-text` on a staff accordion IS the typed value
   * (LocationsWizardStep.vue:319, ContactsWizardStep.vue:280), so this branch handles a
   * title like "Home" or "MARCEL ST. AMANT".
   *
   * Requires the title to match exactly ONE node, not `.first()`, and not `> 0`. A
   * feature file can give the same string to a location and a contact (a location named
   * "Home" and a contact named "Home" both render `data-text="Home"`), and today's
   * `.first()` silently takes whichever comes earlier in document order. Picking the
   * first of several and then *committing* to its record key would make that mistake
   * concrete, so an ambiguous title resolves to no key at all and the caller keeps
   * today's anchor - identical behaviour, no new way to select the wrong record.
   */
  const items = page.locator(`[data-text="${cssAttrValue(section)}"]`);
  if ((await items.count().catch(() => 0)) !== 1) return undefined;
  const key = await groupSectionKeyFor(items.first());
  if (!key) return undefined;
  const scope = parseGroupSectionKey(key);
  return scope ? { anchor: page.locator(`[data-test="${cssAttrValue(key)}"]`), scope } : undefined;
};

/** The locator for a named section using only the anchors the deployed build has. */
const legacySectionAnchor = (page: Page, section: string): Locator => {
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

/**
 * A `Root` narrowed to one group record, so its fields can be keyed by index.
 * `scope` is optional so an unscoped section (or a bare page) is a valid value.
 */
export type ScopedRoot = { root: Root; scope?: FieldScope };

/**
 * What a field helper may be handed: a bare `Page`/`Locator`, or a section narrowed
 * to one group record. Accepting both means every existing call site
 * (`typeInto(page, …)`) keeps compiling unchanged while `fillRow` can thread a
 * section's record index through, instead of adding a positional argument to the
 * eight field helpers.
 *
 * Neither `Page` nor `Locator` declares a `root` member (checked against
 * `playwright-core/types/types.d.ts`), so the `in` test discriminates the union
 * without a cast, a branded field, or `any`.
 */
export type FieldTarget = Root | ScopedRoot;

const unwrapTarget = (target: FieldTarget): ScopedRoot =>
  "root" in target ? target : { root: target, scope: undefined };

/**
 * Field selectors that address `label` by key with no section context: the
 * page-level fields that exist once per page, plus the composite date parts.
 *
 * Deliberately empty for a label inside a repeated block — its id carries a record
 * index only the section knows. Ambiguous labels
 * (`AMBIGUOUS_PAGE_LABELS` in test-keys.ts) are absent from that table for the same
 * reason: `field-firstName` would match the applicant's First name *and* a
 * contact's, so it is not a safe unscoped arm.
 */
const unscopedKeyedSelectors = (label: string): string[] => {
  const byLabel = PAGE_FIELD_ID_BY_LABEL[label];
  if (byLabel !== undefined) return [fieldSelector(byLabel)];
  return datePartFieldIdsForLabel(label, DATE_OF_BIRTH_TITLE);
};

/**
 * The `data-test` selectors to try for `label`, most specific first: a scoped group
 * field's keys when the section names a record, else the page-level keys.
 */
const keyedSelectorsFor = (label: string, scope?: FieldScope): string[] => {
  if (scope) {
    const scoped = groupFieldSelectorsFor(label, scope.kind, scope.index);
    if (scoped.length > 0) return scoped;
  }
  return unscopedKeyedSelectors(label);
};

/**
 * Restrict a key selector to form-control host tags.
 *
 * Needed because `DateInputComponent/index.vue:525` emits `fieldKey(id)` on a
 * wrapper `<div>` (only `DateInputPart.vue:100` puts it on a `cds-text-input`), so a
 * bare `[data-test="field-birthdate"]` would resolve to a non-host - measured on the same
 * fixture, where the bare selector matched the wrapper `<div>`, the tag-restricted form
 * matched nothing (so the count check skipped it), and the part key matched the host.
 * Constraining to the tag set makes the arm return either a real host or nothing. The
 * resulting comma-separated list is order-independent by construction: one element has one
 * tag name, so at most one member can match any given node.
 */
const hostKeyedSelector = (keySelector: string, tags: string = FIELD_HOSTS): string =>
  tags
    .split(",")
    .map((tag) => `${tag.trim()}${keySelector}`)
    .join(", ");

/**
 * The single keyed locator for `label`, or undefined.
 *
 * Arms are kept as SEPARATE chained locators resolved with an explicit count check, never
 * merged into one comma-separated selector alongside the label arms, because Playwright
 * resolves a selector list in DOCUMENT order, not arm order. Measured with this repo's own
 * 1.65.1 against a local static fixture (no live env, no rate limit): with a
 * `cds-text-input[aria-label="Location name"]` placed before the keyed node, `.first()` on
 * the union returned the label node under BOTH arm orderings - so a merged list cannot
 * express "key wins", and the priority this change exists to establish would silently
 * invert. It is also why the pre-existing `fieldHost` needs its `:not()` guard between the
 * two label arms rather than relying on their order.
 */
const keyedFieldHost = async (
  root: Root,
  label: string,
  scope?: FieldScope,
  tags: string = FIELD_HOSTS,
): Promise<Locator | undefined> => {
  const selectors = keyedSelectorsFor(label, scope);
  if (selectors.length === 0) return undefined;
  const sets: Locator[] = selectors.map((selector) => root.locator(hostKeyedSelector(selector, tags)));
  const counts = await Promise.all(sets.map(async (set) => set.count().catch(() => 0)));
  const chosen = pickKeyedArmIndex(counts);
  return chosen < 0 ? undefined : sets[chosen];
};

/**
 * The section root for a build without the `data-test` hooks, and why one is needed.
 *
 * `legacySectionAnchor` matches `[data-text="<section>"]` exactly, but the staff wizard
 * derives that attribute from the record being edited:
 * `:data-text="address.locationName || 'Additional location'"`
 * (LocationsWizardStep.vue:319) and `:data-text="contactName(contact) || ''"` where
 * `contactName = `${firstName} ${lastName}`` (ContactsWizardStep.vue:280 with :210-214).
 * So the anchor renames itself WHILE the step types into the field it scopes. A live
 * probe of env 2641 measured the consequence: before typing,
 * `[data-text="Additional location"]` matched 1 node; after typing "Home" it matched 0
 * and the same node reported `data-text="Home"`. Because every field helper rebuilds its
 * chain lazily (`<section>.locator(<host>).locator("input, textarea")`), the post-type
 * value assertion re-resolves against the now-vanished anchor and times out even though
 * the field was filled correctly - a scoping/timing defect, not a missing field (the
 * probe also confirmed the input was attached, visible and typed).
 *
 * That is the defect the section key removes outright - `section-location-<id>` comes
 * from the record's `id` prop, never from model content, so it cannot rename itself
 * mid-type - which is why `resolveSectionScope` is consulted first by
 * `fieldTargetForSection`. This function is the measured workaround for when no key
 * exists: read the anchor's `data-focus` once and continue from that instead. The app
 * derives it from the v-for index (`address-<n>-heading`, LocationsWizardStep.vue:322;
 * `contact-<n>-heading`, ContactsWizardStep.vue:283) rather than from user input, and the
 * same probe measured it stable and unique across the rename. Sections anchored on
 * `div.frame-01` or on a BCeID block carry no `data-focus`, so those return the plain
 * anchor and behave exactly as before.
 */
const stableLegacyRoot = async (page: Page, section: string): Promise<Root> => {
  const anchor = legacySectionAnchor(page, section);
  // getAttribute yields null for a rendered host without the attribute, i.e. for
  // the frame-01 / BCeID sections.
  const focus =
    (await anchor.count().catch(() => 0)) > 0 ? await anchor.getAttribute("data-focus") : null;
  return focus ? page.locator(`[data-focus="${cssAttrValue(focus)}"]`).first() : anchor;
};

/**
 * The section's `data-test` root plus its group record, or undefined when the title
 * maps to no key (a build without the hooks, or a section the frontend does not key).
 *
 * For callers that already own a bespoke fallback - the ui-ux font step anchors on
 * `div.frame-01[data-text=...]` and then on the accordion header button, both measured
 * to work. Using this keeps that fallback byte-for-byte reachable: the key arm is
 * prepended, never substituted.
 */
export const sectionKeyTarget = async (page: Page, section: string): Promise<FieldTarget | undefined> => {
  const resolved = await resolveSectionScope(page, section);
  return resolved ? { root: resolved.anchor, scope: resolved.scope } : undefined;
};

/**
 * A section resolved once, ready to hand to the field helpers. Unlike
 * `fieldTargetForSection` also carries the group record index, so a field inside a
 * repeated location/contact block is addressed by its stable key. When no key exists
 * it reproduces `stableLegacyRoot`'s `data-focus` workaround with no scope - today's
 * behaviour — reusing the resolution already done rather than repeating it.
 *
 * Resolve it BEFORE typing a row: the fallback anchor is built from `data-text`, and
 * typing a location/contact name rewrites that attribute (see {@link
 * stableLegacyRoot}), so a scope read afterwards could describe a different record.
 */
export const fieldTargetForSection = async (page: Page, section?: string): Promise<FieldTarget> => {
  if (!section) return { root: page };
  return (await sectionKeyTarget(page, section)) ?? { root: await stableLegacyRoot(page, section) };
};

/**
 * The section a feature file names, as a field target.
 *
 * Returns a `FieldTarget` rather than a bare `Root` so the group record index resolved
 * from the section key survives: a caller that then asks for "Street address or PO box"
 * gets `field-addr_1` instead of a label three components emit
 * (`frontend/docs/test-addressability.md:11`).
 *
 * Without a key it is a superset of what the previous synchronous version returned, not a
 * change of target. It resolves `legacySectionAnchor` exactly as before and then applies
 * the `data-focus` re-anchor, which HEAD only did from `stableSectionRoot`. That is the
 * same node, not a different one: `data-text` and `data-focus` are attributes of the one
 * `cds-accordion-item` (LocationsWizardStep.vue:316-322, ContactsWizardStep.vue:277-283),
 * and no group component carries `data-focus` at all (verified across all five), so the
 * `div.frame-01` and BCeID sections keep the plain anchor. The re-anchor costs nothing and
 * removes a latent hazard: `fillRow` resolves once per row, and a row that types a
 * contact's surname rewrites that accordion's `data-text` (`contactName` = "<first> <last>",
 * ContactsWizardStep.vue:280) while the section title still names the old value, so a
 * re-resolution after such a row would find no anchor. No feature file orders its rows that
 * way today, so this is robustness rather than a reproduced failure - and it is why
 * `stableLegacyRoot` stayed separate from `resolveSectionScope` instead of being dropped.
 */
export const scopeRoot = (page: Page, section?: string): Promise<FieldTarget> =>
  fieldTargetForSection(page, section);

/**
 * Field host resolution: stable key arm first, then the two label arms.
 *
 * Arm 0 — `data-test="field-<id>"`, emitted by every form component from its own
 * `id` prop (TextInputComponent.vue:243, ComboBoxInputComponent.vue:268,
 * DropdownInputComponent.vue:267, MultiselectInputComponent.vue:258,
 * TextareaInputComponent.vue:176, AutoCompleteInputComponent.vue:357,
 * DateInputPart.vue:100). Tried first and used only when it resolves to exactly one
 * host. When it does not — a build without the hooks, an ambiguous label, a
 * not-yet-rendered field — arms 1 and 2 below behave exactly as before. It cannot be
 * folded into the same comma-separated selector as arms 1-2; see {@link
 * keyedFieldHost} for the document-order reason. The arms are also provably
 * disjoint: arm 0 requires a `data-test^="field-"` attribute that neither label arm
 * inspects, and both label arms still carry their original `:not([aria-label=…])`
 * guard, so no node arm 1 or 2 can match is changed by arm 0's presence.
 *
 * Arm 1 - the app's dominant label contract: TextInputComponent,
 * ComboBoxInputComponent, DropdownInputComponent, MultiselectInputComponent and
 * TextareaInputComponent all bind `:aria-label="label"` on the cds-* host
 * (TextInputComponent.vue:218, ComboBoxInputComponent.vue:243,
 * DropdownInputComponent.vue:243, MultiselectInputComponent.vue:237,
 * TextareaInputComponent.vue:153). Exact attribute matching is fast and
 * unambiguous, so it is the primary label arm. Arm 2 is `:not([aria-label="<label>"])`
 * guarded, which makes the two label arms disjoint: any host that satisfies arm 1 is
 * excluded from arm 2, so arm 2 can only ever ADD hosts that do not follow the
 * contract. (Guarding, not list order, is what protects arm 1 - Playwright
 * resolves a selector list in document order, verified against 1.65.)
 *
 * Arm 2 - required exception, DateInputComponent. DateInputPart.vue composes
 * `cds-text-input` directly (bypassing TextInputComponent) and sets
 * `:aria-label="\`${parentTitle} ${datePartName}\`"`, i.e. "Date of birth year",
 * while the *rendered* shadow `<label>` is `:label="capitalizedDatePart"` ->
 * "Year" (DateInputPart.vue:88-89). So "Year"/"Month"/"Day" exist only as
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
export const fieldHost = async (target: FieldTarget, label: string): Promise<Locator> => {
  const { root, scope } = unwrapTarget(target);
  const keyed = await keyedFieldHost(root, label, scope);
  if (keyed) return keyed;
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

/**
 * Textarea host: key arm first, then the same aria-label contract as before.
 *
 * V-07: the previous `div.cds-text-input-label span` filter matched only
 * hand-slotted pages; TextareaInputComponent binds `:aria-label` on the host
 * (:154) and `:data-test="fieldKey(id)"` on that same element (:176), so both arms
 * address one node. The key arm matters for a scoped "Notes" row: the field is
 * `notes_<id>` (StaffLocationGroupComponent.vue:441-442), so `aria-label="Notes"`
 * matches every record's textarea and `.first()` silently takes whichever is earliest
 * in document order, while `field-notes_1` names the record.
 */
export const areaHost = async (target: FieldTarget, label: string): Promise<Locator> => {
  const { root, scope } = unwrapTarget(target);
  const keyed = await keyedFieldHost(root, label, scope, TEXTAREA_HOST);
  if (keyed) return keyed;
  return root.locator(`cds-textarea[aria-label="${cssAttrValue(label)}"]`).first();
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

export const typeInto = async (target: FieldTarget, label: string, text: string): Promise<void> => {
  const input = (await fieldHost(target, label)).locator("input, textarea").first();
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

export const clearInput = async (target: FieldTarget, label: string): Promise<void> => {
  await (await fieldHost(target, label)).locator("input, textarea").first().clear();
};

export const replaceInput = async (target: FieldTarget, label: string, text: string): Promise<void> => {
  const input = (await fieldHost(target, label)).locator("input, textarea").first();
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

/** The host tag `TextareaInputComponent` keys — see {@link areaHost}. */
export const typeIntoArea = async (target: FieldTarget, label: string, text: string): Promise<void> => {
  const input = (await areaHost(target, label)).locator("textarea").first();
  await input.scrollIntoViewIfNeeded();
  await input.pressSequentially(text, { timeout: 30_000 });
};

export const clearArea = async (target: FieldTarget, label: string): Promise<void> => {
  await (await areaHost(target, label)).locator("textarea").first().clear();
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

export const selectFromInput = async (target: FieldTarget, label: string, value: string): Promise<void> => {
  const host = await fieldHost(target, label);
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
  target: FieldTarget,
  label: string,
  value: string,
): Promise<void> => {
  const host = await fieldHost(target, label);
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
  target: FieldTarget,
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

  const host = await fieldHost(target, label);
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
  target: FieldTarget,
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

  const host = await fieldHost(target, label);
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
  // itself derived from the value being typed (see stableLegacyRoot). The target
  // also carries the group record index when the section is one block, so the
  // field helpers can prefer `data-test="field-<prefix>_<index>"`.
  const target = await fieldTargetForSection(page, section);
  switch (kind) {
    case "text":
      return typeInto(target, field, value);
    case "textreplace":
      return replaceInput(target, field, value);
    case "select":
      return selectFromInput(target, field, value);
    case "autocomplete":
      return autocompleteSelect(page, target, field, value, value);
    case "multiselect":
      return selectFromMultiselect(scopeMultiselect ? target : page, field, value);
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
