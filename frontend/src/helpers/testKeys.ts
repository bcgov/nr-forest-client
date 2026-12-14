/**
 * Single source of truth for the `data-test` keys this app emits so a test can
 * address a form field or a wizard section without depending on visible text.
 *
 * ## Why these exist
 *
 * `e2e/` resolves a field as `cds-*[aria-label="<label>"]` and a section as
 * `div.frame-01` / `[data-text="<section title>"]`. Each of those anchors is
 * unsound:
 *
 * - Label text is not unique. "Location name" is used by both
 *   `StaffLocationGroupComponent` and `StaffDetailsLocationGroupComponent`;
 *   "Street address or PO box" by three components. Date parts do not expose their
 *   visible label through `aria-label` at all — `DateInputPart.vue` deliberately
 *   names the host "Date of birth year" while the shadow `<label>` says "Year".
 * - `div.frame-01` is a *styling* class emitted by ~15 components and it nests, so
 *   it yields several candidates whose document order shifts as conditional blocks
 *   (fuzzy-match banners, `v-if="otherAddresses.length > 0"`) come and go.
 * - `data-text` on the staff wizard accordions is bound to user-entered text
 *   (`address.locationName || 'Additional location'`, `contactName(contact)`), so
 *   the node renames itself while a test is typing into it and the anchor vanishes.
 *
 * ## The contract
 *
 * Every key is lowercase-hyphenated, matches the pre-existing
 * `data-test="wizard-*"` naming style, and is derived only from inputs the
 * component already receives (`id`, section name). Never from label text, never
 * from model content. A test computes the key from the same values the page uses,
 * so nothing is hardcoded and a key survives renaming a label or editing a record.
 *
 * - {@link fieldKey} -> `data-test="field-<id>"` on a form control's host element,
 *   where `<id>` is the component's existing `id` prop (already unique per field).
 * - {@link sectionKey} -> `data-test="section-<name>"` on the single element that
 *   owns a group of fields.
 *
 * Repeated location/contact sections name themselves `location-<id>` and
 * `contact-<id>` from the group component's existing `id` prop — the same number its
 * fields are built from (`name_<id>`, `addr_<id>`). Section and field therefore
 * derive from one value, so a section never needs `.first()` or label text:
 *
 * ```
 * [data-test="section-location-0"] [data-test="field-addr_0"]
 * ```
 *
 * ## Caveats a test must know
 *
 * `<id>` is the *record* index, not the on-screen position. They agree while records
 * are appended (staff wizard: 0, 1, 2, …) and diverge after a deletion, where a record
 * keeps its original id until `FormStaffPage.moveToNextStep` re-normalises ids to
 * array positions. That is deliberate: it is what makes the key stable while typing.
 * To address "the last added section", count the sections instead of computing an id.
 *
 * These attributes are test hooks only. They carry no semantics, must not be
 * styled, and must not be read by application code. Every addition is attribute
 * only — no node is created, removed or reordered, and no `aria-*` value depends
 * on them.
 */

/** Prefix of every `data-test` value emitted on a form control host. */
const FIELD_PREFIX = "field-";

/** Prefix of every `data-test` value emitted on a section owner. */
const SECTION_PREFIX = "section-";

/**
 * The `data-test` value for the form control host whose `id` prop is `id`.
 *
 * @param id - the component's existing `id` prop: `"firstName"`, `"clientType"`,
 *   or a group-scoped `"name_0"`. Date parts compose their own `id` as
 *   `parentId + "Year"`, so `field-birthdateYear` needs no special case.
 */
export const fieldKey = (id: string): string => `${FIELD_PREFIX}${id}`;

/**
 * The `data-test` value of the element that owns one section of the form.
 *
 * @param name - lowercase-hyphenated section name. For the repeated location and
 *   contact groups this is `location-<id>` / `contact-<id>`, built from the group
 *   component's existing `id` prop; for a one-off step it is a static name such as
 *   `individual-information`.
 */
export const sectionKey = (name: string): string => `${SECTION_PREFIX}${name}`;
