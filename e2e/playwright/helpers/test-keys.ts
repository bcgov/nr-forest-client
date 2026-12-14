/**
 * The `data-test` key scheme the frontend emits, mirrored on the e2e side.
 *
 * Mirrors `fieldKey`/`sectionKey` in `frontend/src/helpers/testKeys.ts`. The two
 * must agree byte-for-byte: a key that drifts from the frontend's never throws,
 * it just matches nothing, so the fast arm in `fieldHost`/`resolveSectionScope` is
 * silently dead and every test keeps passing on the label-based fallback. That
 * failure mode is invisible to the live suite, so `test-keys.test.cjs` pins each
 * key in this file to the attribute pair actually present in `frontend/src`
 * (with file:line) instead of trusting it.
 *
 * ## Why the test that verifies this is `.cjs`
 *
 * `e2e/package.json` is `"type": "commonjs"`. Under `node
 * --experimental-strip-types`, a `.ts` file is resolved by that field, so an
 * ESM-syntax `.ts` (this file) throws `Unexpected token 'export'` when loaded
 * from a CJS test. Verified: a `.test.ts` importing a `.ts` sibling fails under
 * the exact `test:reporters` glob, and a `.test.cjs` that requires one fails the
 * same way. The test therefore loads this file the way Playwright's own
 * transpiler does - `ts.transpileModule` + `new Function` - and a `.cjs`
 * extension is the only way to get that code to run as ESM-free CommonJS. That
 * is also why `tsconfig.json` excludes it: under `"module": "Node16"` +
 * `"type": "commonjs"`, `tsc` rejects a static import of an ESM `.ts` from a CJS
 * file (TS1479), and the alternative - a fully untyped `require` - would need a
 * suppression, which the e2e rules forbid.
 */

/**
 * The kind of repeated group block a section names. Mirrors the two indexed
 * prefixes the frontend emits: `section-location-<id>`
 * (`StaffLocationGroupComponent.vue:40`, `AddressGroupComponent.vue:37`,
 * `StaffDetailsLocationGroupComponent.vue:39`) and `section-contact-<id>`
 * (`StaffContactGroupComponent.vue:43`, `ContactGroupComponent.vue:42`).
 */
export type GroupKind = "location" | "contact";

/**
 * The record a section root points at, when it is one group block. Lets a field
 * inside it be addressed by key (`field-addr_1`) instead of by label text, which
 * is what makes the duplicate "Location name" / "Email address" labels stop
 * mattering (`frontend/docs/test-addressability.md:29-42`).
 */
export type FieldScope = { kind: GroupKind; index: number };

/** Prefix of every `data-test` value emitted on a form-control host. */
const FIELD_PREFIX = "field-";

/** Prefix of every `data-test` value emitted on a section owner. */
const SECTION_PREFIX = "section-";

/**
 * The `data-test` value of the form-control host whose `id` prop is `id`.
 * Mirrors `fieldKey` (`frontend/src/helpers/testKeys.ts:72`).
 */
export const fieldKey = (id: string): string => `${FIELD_PREFIX}${id}`;

/**
 * The `data-test` value of the element that owns one section of the form.
 * Mirrors `sectionKey` (`frontend/src/helpers/testKeys.ts:82`).
 */
export const sectionKey = (name: string): string => `${SECTION_PREFIX}${name}`;

/** `section-location-` / `section-contact-` - the indexed section-key prefixes. */
export const groupKeyPrefix = (kind: GroupKind): string => `${sectionKey(kind)}-`;

/**
 * The `<record index>` a group section key encodes: `section-location-3` -> 3.
 *
 * The frontend derives the section key and the field ids from the *same* number
 * (`StaffLocationGroupComponent.vue:40` for the key, `:251` for `name_<id>`), so a
 * test that reads a section key off a live element can recover the index exactly —
 * unlike inferring it from the accordion's on-screen position, which
 * `frontend/src/helpers/testKeys.ts:47-51` documents as wrong after a deletion.
 * `undefined` for a non-indexed key such as `section-additional-locations`.
 */
export const groupIndexFromKey = (key: string, kind: GroupKind): number | undefined => {
  const prefix = groupKeyPrefix(kind);
  if (!key.startsWith(prefix)) return undefined;
  const rest = key.slice(prefix.length);
  return /^\d+$/.test(rest) ? Number(rest) : undefined;
};

/** Every repeated group block kind the frontend keys. */
export const GROUP_KINDS: readonly GroupKind[] = ["location", "contact"];

/**
 * Parse an indexed group section key into its kind **and** record index.
 *
 * The key names the kind itself (`section-location-<id>` vs `section-contact-<id>`),
 * so a test that has the key never has to infer it from wording. That matters for a
 * section renamed to a user-entered value - "Home", "MARCEL ST. AMANT",
 * `"PARMJIT BHAYANA"` (staffCreate.feature:49/:60, bceid.feature:25) - where the title
 * says nothing about which kind of block it is and only the rendered key does.
 * `undefined` for a non-indexed key such as `section-additional-locations`, and for any
 * `field-*` value.
 */
export const parseGroupSectionKey = (key: string): FieldScope | undefined => {
  for (const kind of GROUP_KINDS) {
    const index = groupIndexFromKey(key, kind);
    if (index !== undefined) return { kind, index };
  }
  return undefined;
};

/** Attribute selector for one field key. */
export const fieldSelector = (id: string): string => `[data-test="${fieldKey(id)}"]`;

/** Attribute selector for one section key. */
export const sectionSelector = (name: string): string => `[data-test="${sectionKey(name)}"]`;

/** Any element the frontend keys as a location block owner (`section-location-<id>`). */
export const LOCATION_SECTION_PREFIX_SELECTOR = `[data-test^="${SECTION_PREFIX}location-"]`;

/** Any element the frontend keys as a contact block owner (`section-contact-<id>`). */
export const CONTACT_SECTION_PREFIX_SELECTOR = `[data-test^="${SECTION_PREFIX}contact-"]`;

/**
 * A descendant selector for either indexed group block.
 *
 * Deliberately a plain descendant match rather than `:scope > …`. The claim the
 * caller needs is "this section owns exactly one group block", and that is enforced
 * by the count check in `form.ts`, not by the combinator; requiring a direct child
 * would make the arm depend on how many wrapper elements Vue or Carbon leave between
 * the accordion item and the block's root, which is not something to assert without
 * measuring it in a browser. The count check already rejects the case a `:scope >`
 * would be guarding against: if a section ever did nest another, the query would
 * return two nodes and the caller falls back to today's anchor.
 *
 * A descendant match is also what the frontend's own notes describe: "The group
 * component's root *is* inside the accordion item: Carbon's `accordion-item` renders its
 * body as a light-DOM `<slot>`, so the key is present in the document whether the item is
 * expanded or collapsed" (`frontend/docs/test-addressability.md:75-77`). It names no
 * element count between the two, which is exactly the claim a `:scope >` would add and
 * that this file declines to make without measuring it in a browser.
 *
 * No group block nests inside another today - verified: none of the five group
 * components renders a location/contact group component, and each is instantiated only
 * from page or wizard-step files (AddressWizardStep, ContactWizardStep,
 * LocationsWizardStep, ContactsWizardStep, ContactView, LocationView, FormBCSCPage).
 *
 * The two arms are disjoint by construction: one element's attribute value cannot
 * start with both `section-location-` and `section-contact-`, so the union has no
 * ordering ambiguity even though Playwright resolves a selector list in document
 * order (verified against 1.65).
 */
export const GROUP_SECTION_SELECTOR = `${LOCATION_SECTION_PREFIX_SELECTOR}, ${CONTACT_SECTION_PREFIX_SELECTOR}`;

/**
 * The `title` the feature files use for the composite date control.
 *
 * `title` is the only text a date part exposes that identifies its parent:
 * `IndividualClientInformationWizardStep.vue:351-352` and
 * `bceidform/BusinessInformationWizardStep.vue:576-577` both declare
 * `id="birthdate"` / `title="Date of birth"`, and the staff and BCeID forms never
 * render together, so the wording maps to exactly one live control.
 */
export const DATE_OF_BIRTH_TITLE = "Date of birth";

/**
 * The `id` prop `DateInputComponent` gives one of its parts.
 *
 * Mirrors `frontend/src/components/forms/DateInputComponent/DateInputPart.vue:32`
 * (`const id = props.parentId + capitalizedDatePart`), where `capitalizedDatePart`
 * upper-cases exactly the first letter (`:30`). So the Year part of a date control
 * whose `id` is `birthdate` is `field-birthdateYear` - and the part host is the
 * `cds-text-input` at `DateInputPart.vue:100`, i.e. a real field host, not a
 * wrapper: `index.vue:525` also emits `fieldKey(id)` on its own `<div>`, which is
 * why a date field yields two keyed nodes and must be addressed by the part key.
 */
export const datePartFieldId = (parentId: string, part: "Year" | "Month" | "Day"): string =>
  `${parentId}${part}`;

/**
 * Feature-file label -> the `id` prop of the field host the frontend keys as
 * `field-<id>`, for fields that exist **once per page**.
 *
 * Only page-level fields belong here. A field inside a repeated group block
 * ("First name" in a contact, "Street address or PO box" in an address) has an id
 * that depends on the record index, which a feature file never states, so it is
 * not resolvable from the label alone; those stay on the label arms and rely on
 * section scoping, exactly as before.
 *
 * Each entry is pinned by `test-keys.test.cjs` to the attribute pair in the
 * source, with the file:line recorded next to it.
 */
export const PAGE_FIELD_ID_BY_LABEL: Readonly<Record<string, string>> = {
  // FormStaffPage.vue:552 `id="clientType"`, :553 `label="Client type"`.
  "Client type": "clientType",
  // IndividualClientInformationWizardStep.vue:369 `id="identificationType"`, :371 `label="ID type"`.
  "ID type": "identificationType",
  // IndividualClientInformationWizardStep.vue:407/:445 (`clientIdentification` /
  // `clientIdNumber`) both carry `label="ID number"` (:409/:447) and swap by
  // `v-if="!isOtherIdentificationType"` / `v-if="isOtherIdentificationType"`, so no
  // single id follows from the label. Deliberately absent -> stays on the label arms.
  // BcRegisteredClientInformationWizardStep.vue:399 `id="businessName"`, :400 `label="Client name"`.
  "Client name": "businessName",
  // bceidform/BusinessInformationWizardStep.vue:389 `id="district"`, :390 `label="District"`.
  District: "district",
  // bceidform/BusinessInformationWizardStep.vue:421 `id="business"`, :422 `label="BC registered business name"`.
  "BC registered business name": "business",
};

/**
 * Where a page-level label must NOT be resolved by key, with the reason.
 *
 * These labels do have keyed hosts, but the key is ambiguous page-wide, so
 * resolving them by key would be a correctness regression against the label +
 * section-scoping path that works today. Recorded rather than silently omitted
 * so a future reader does not "fix" the gap.
 *
 * - "First name" / "Last name": `IndividualClientInformationWizardStep.vue:289/:321`
 *   (`id="firstName"`/`"lastName"`) and `StaffContactGroupComponent.vue:190/:208`
 *   (`:id="'firstName_' + id"`) both exist; a staff scenario types "First name"
 *   into the client-information step *and* into a contact block, so a bare
 *   `field-firstName` cannot tell them apart without a section - and the feature
 *   files use the unscoped "fill the form as follows" for the former
 *   (staffCreate.feature:12).
 * - "Email address": `StaffContactGroupComponent.vue:263` keys it
 *   `emailAddress_<id>`, `ContactGroupComponent.vue:211` keys it `email_<id>`; the
 *   two differ per page, so the id cannot be derived from the label alone.
 * - "Phone number": `ContactGroupComponent.vue:229` (`phoneNumber_<id>`) vs
 *   `FormBCSCPage.vue:605`; group-indexed.
 * - "Notes": `StaffLocationGroupComponent.vue:441` /
 *   `StaffDetailsLocationGroupComponent.vue:530`; group-indexed.
 */
export const AMBIGUOUS_PAGE_LABELS: Readonly<Record<string, string>> = {
  "First name": "page-level id firstName/lastName and group ids firstName_<id>/lastName_<id> coexist",
  "Last name": "page-level id lastName and group ids lastName_<id> coexist",
  "Email address": "emailAddress_<id> on staff, email_<id> on bceid",
  "Phone number": "phoneNumber_<id> is group-indexed",
  Notes: "notes_<id> is group-indexed",
  "ID number": "clientIdentification / clientIdNumber both carry this label",
};

/**
 * Feature wording -> the `id` prop of the composite date control, keyed by that
 * component's `title`.
 *
 * The date parts expose no `label` attribute; `DateInputComponent/index.vue:528`
 * passes `title` down as `parent-title` and `DateInputPart.vue:32` builds the part
 * `id` from it, so `title` is the only text that identifies the composite control.
 * `IndividualClientInformationWizardStep.vue:351-352` and
 * `bceidform/BusinessInformationWizardStep.vue:576-577` both declare
 * `id="birthdate"` / `title="Date of birth"`, and the staff and BCeID forms never
 * render together, so one title maps to exactly one live composite control.
 */
export const DATE_PARENT_ID_BY_TITLE: Readonly<Record<string, string>> = {
  "Date of birth": "birthdate",
};

/** A date part as a feature file names it. */
export const DATE_PART_LABELS: readonly string[] = ["year", "month", "day"];

/**
 * The `field-<id>` keys for one date part of the composite control named
 * `parentTitle`, or `[]` when the wording names no known date control.
 *
 * Returns an array (not a string) because a part label such as "Year" is only
 * resolvable together with its parent title; an empty result means "fall back".
 */
export const datePartFieldIdsForLabel = (partLabel: string, parentTitle: string): string[] => {
  const parentId = DATE_PARENT_ID_BY_TITLE[parentTitle];
  if (!parentId) return [];
  const wanted = partLabel.trim().toLowerCase();
  if (!DATE_PART_LABELS.includes(wanted)) return [];
  const capitalized = `${wanted.charAt(0).toUpperCase()}${wanted.slice(1)}` as "Year" | "Month" | "Day";
  return [fieldSelector(datePartFieldId(parentId, capitalized))];
};

/**
 * A repeated group block's field `id`.
 *
 * The group components prefix their own `id` prop onto each field
 * (`:id="'name_' + id"` at `StaffLocationGroupComponent.vue:251`), so a caller
 * that knows the record index can address the field without label text.
 */
export const groupFieldId = (prefix: string, index: number): string => `${prefix}_${index}`;

/**
 * Feature-file label -> the `<prefix>` a group component prepends to its `id` prop,
 * for labels that live **inside** a repeated location/contact block.
 *
 * Verified label-by-label against the sources:
 * - location: `name_` Location name (StaffLocationGroupComponent.vue:251-252) /
 *   Location or address name (AddressGroupComponent.vue:259-260);
 *   `addr_` Street address or PO box (StaffLocationGroupComponent.vue:336-337,
 *   AddressGroupComponent.vue:286-287);
 *   `city_` City (:360-361, :309-310); `country_` Country (:405-406, :353-354);
 *   `notes_` Notes (:441-442).
 * - contact: `firstName_` / `lastName_` (StaffContactGroupComponent.vue:190,208;
 *   ContactGroupComponent.vue:175,193); `emailAddress_` Email address staff
 *   (StaffContactGroupComponent.vue:263) vs `email_` on BCeID
 *   (ContactGroupComponent.vue:211); `businessPhoneNumber_` Primary phone number
 *   (:279); `secondaryPhoneNumber_` Secondary phone number (:296);
 *   `faxNumber_` Fax (:313); `role_` Contact type staff (:228) / Primary role
 *   BCeID (ContactGroupComponent.vue:248).
 *
 * Several prefixes per label are allowed and intended: `fieldHost` emits one arm
 * per candidate, so "Email address" resolves on staff (`emailAddress_<i>`) *and* on
 * BCeID (`email_<i>`) without the caller knowing which page it is on. Two labels are
 * deliberately missing because their visible text is a computed binding, not a
 * literal: `province_` renders `provinceNaming` (three possible strings,
 * StaffLocationGroupComponent.vue:185-194) and `postalCode_` renders
 * `postalCodeNaming` (:196-198). Those stay on the label arms.
 */
export const GROUP_FIELD_PREFIX_BY_LABEL: Readonly<Record<string, readonly string[]>> = {
  "Location name": ["name"],
  "Location or address name": ["name", "addressname"],
  "Street address or PO box": ["addr"],
  City: ["city"],
  Country: ["country"],
  Notes: ["notes"],
  "Full name": ["fullName"],
  "First name": ["firstName"],
  "Last name": ["lastName"],
  "Email address": ["emailAddress", "email"],
  "Primary phone number": ["businessPhoneNumber"],
  "Secondary phone number": ["secondaryPhoneNumber"],
  Fax: ["faxNumber"],
  "Phone number": ["phoneNumber"],
  "Contact type": ["role"],
  "Primary role": ["role"],
  "Associated locations": ["addressname"],
};

/**
 * Whether a group `kind` actually emits `<prefix>_<id>` for any of `prefixes`.
 *
 * Guards the candidate list: "Contact type" is staff-only
 * (`StaffContactGroupComponent.vue:228`) and "Primary role" BCeID-only
 * (`ContactGroupComponent.vue:248`), so asking for a contact-role key on a
 * location section (or vice versa) would produce a selector that cannot match.
 * Emitting an impossible arm is harmless but misleading; filtering keeps the
 * generated selector honest, and the pair sets below are the union of the two
 * components per kind, verified from the same table.
 */
/**
 * The `<prefix>` each kind's components really compose, read off all five group
 * components rather than assumed: `test-keys.test.cjs` re-derives these sets from the
 * `:id="'<prefix>_' + id"` occurrences in `frontend/src/components/grouping/` and
 * fails if an entry below is not emitted by a file of that kind.
 *
 * The location set includes `emailAddress`/`businessPhoneNumber`/
 * `secondaryPhoneNumber`/`faxNumber` because `StaffDetailsLocationGroupComponent.vue`
 * is a *location* block (:39 `sectionKey(`location-${props.id}`)`) that renders those
 * fields (:444, :460, :477, :512). `tertiaryPhoneNumber` (:495) is deliberately
 * absent: no feature-file label names it, so an arm for it could never be asked for.
 */
const LOCATION_PREFIXES: readonly string[] = [
  "name",
  "complementaryAddressOne",
  "complementaryAddressTwo",
  "addr",
  "city",
  "province",
  "country",
  "postalCode",
  "notes",
  "emailAddress",
  "businessPhoneNumber",
  "secondaryPhoneNumber",
  "faxNumber",
];

/** The contact set: `StaffContactGroupComponent.vue` + `ContactGroupComponent.vue`. */
const CONTACT_PREFIXES: readonly string[] = [
  "fullName",
  "firstName",
  "lastName",
  "role",
  "addressname",
  "emailAddress",
  "email",
  "phoneNumber",
  "businessPhoneNumber",
  "secondaryPhoneNumber",
  "faxNumber",
];

export const kindPrefixesFor = (kind: GroupKind): readonly string[] =>
  kind === "location" ? LOCATION_PREFIXES : CONTACT_PREFIXES;

export const groupKindEmitsPrefix = (kind: GroupKind, prefix: string): boolean =>
  kindPrefixesFor(kind).includes(prefix);

/**
 * The field selectors inside group record `index`, for a feature-file label.
 * Empty when the label is not a group field or the kind cannot host it.
 */
export const groupFieldSelectorsFor = (
  label: string,
  kind: GroupKind,
  index: number,
): string[] =>
  (GROUP_FIELD_PREFIX_BY_LABEL[label] ?? [])
    .filter((prefix) => groupKindEmitsPrefix(kind, prefix))
    .map((prefix) => fieldSelector(groupFieldId(prefix, index)));

/**
 * Section titles that resolve to a section key without touching the DOM.
 *
 * "Primary location" / "Primary contact" are not keys of their own: the frontend keys
 * the block that owns the primary record by its group `id`, which the wizard hardcodes
 * to 0 — `LocationsWizardStep.vue:285` and `ContactsWizardStep.vue:247` (`:id="0"`),
 * with the BCeID counterparts at `AddressWizardStep.vue:154` and
 * `ContactWizardStep.vue:162`. The staff and BCeID forms never render together, so
 * either way `section-location-0` / `section-contact-0` names exactly one element.
 *
 * `form.ts` proves it matches one node before using it, and that node is the one today's
 * anchor already resolves to, by template order: `LocationsWizardStep.vue` renders the
 * primary group at :284 *before* the additional-records container at :306, and the group
 * component's own root is `<div class="frame-01" :data-test="sectionTestKey">`
 * (`StaffLocationGroupComponent.vue:249`; contacts identical at :246/:267 and
 * `StaffContactGroupComponent.vue:153`). No other `frame-01` precedes it, since
 * `FormStaffPage.vue` emits none, so `div.frame-01.first()` is exactly that element. For
 * BCeID, `data-text="Primary contact"` (from `ContactGroupComponent.vue:126`, id 0) and
 * the key sit on the same div (`:134`). The arm therefore selects the identical node, not
 * a different node with a better name - which is what makes it safe to prefer.
 *
 * The remaining section titles a feature file passes ("Home", "MARCEL ST. AMANT",
 * "PARMJIT BHAYANA", `"${firstName} "`, "Additional location", "Additional contact")
 * are deliberately NOT listed: each names a record whose index is not in the title, so
 * `form.ts` reads the key back off the rendered block instead. That keeps the record
 * identity exact — the accordion-level container keys (`CONTAINER_SECTION_TITLE_KEYS`)
 * would scope a field across *every* additional record, which is not what a single
 * title means.
 */
export const STATIC_SECTION_NAME_BY_TITLE: Readonly<Record<string, string>> = {
  "Primary location": "location-0",
  "Primary contact": "contact-0",
};

/**
 * The accordion-level container keys the frontend emits, for a caller that wants the
 * whole additional-records list (e.g. counting records).
 *
 * Recorded, and unused by the section resolvers on purpose: `LocationsWizardStep.vue:307`
 * and `ContactsWizardStep.vue:268` name the *container* of every additional accordion,
 * while a title such as "Additional location" denotes one accordion. Substituting one for
 * the other would let a field lookup cross records; `form.ts` therefore reads the single
 * block's own key off the DOM. Both containers sit behind
 * `v-if="otherAddresses.length > 0"` (`:308`) / `v-if="otherContacts.length > 0"` (`:269`).
 */
export const CONTAINER_SECTION_TITLE_KEYS: Readonly<Record<"location" | "contact", string>> = {
  location: sectionKey("additional-locations"),
  contact: sectionKey("additional-contacts"),
};

/** {@link STATIC_SECTION_NAME_BY_TITLE} as a selector, or `undefined`. */
export const staticSectionSelectorForTitle = (title: string): string | undefined => {
  const name = STATIC_SECTION_NAME_BY_TITLE[title];
  return name === undefined ? undefined : sectionSelector(name);
};

/**
 * Which keyed arm to trust, given how many nodes each arm matched in candidate
 * order: the index of the first arm matching exactly one node, or -1.
 *
 * The whole priority contract of `fieldHost`/`areaHost` in one pure function, so
 * `test-keys.test.cjs` can pin it without a browser. -1 means "fall back to the
 * label arms", which is what guarantees today's behaviour is never lost: a key that
 * drifts from the frontend's, matches two records, or has not rendered yet cannot
 * break a test - it only leaves the arm unused.
 *
 * A count of 2 is skipped rather than taken first: Playwright's `.first()` on an
 * ambiguous selector silently picks by document order, and for `field-birthdate`
 * that would be the wrapper `div` at `DateInputComponent/index.vue:525` instead of
 * the `cds-text-input` host. Refusing the arm is always safe; guessing is not.
 */
export const pickKeyedArmIndex = (counts: readonly number[]): number =>
  counts.findIndex((count) => count === 1);
