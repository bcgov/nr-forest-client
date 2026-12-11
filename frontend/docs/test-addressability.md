# Stable test addressability

How `e2e/` should locate a form field or a wizard section. The keys are produced by
[`src/helpers/testKeys.ts`](../src/helpers/testKeys.ts) — read that file for the
contract, this one for the mapping.

## Why the old anchors were replaced

| Anchor | Problem |
| --- | --- |
| `cds-*[aria-label="<label>"]` | Label text is not unique ("Location name" in two components, "Street address or PO box" in three). The date parts do not expose their visible label at all. |
| rendered shadow `<label>` text | Depends on UI copy; fails for any host whose `aria-label` is deliberately composite. |
| `div.frame-01` | A **styling** class, emitted by ~15 components, and it **nests** — an "Additional locations" container holds one `div.frame-01` per address block. Candidate count and document order shift as conditional blocks appear, so `.first()` is not a section. |
| `[data-text="<section>"]` | On the staff wizard this is user-entered text (`address.locationName \|\| 'Additional location'`, `contactName(contact)`). The node renames itself while a test types into it and the anchor disappears. |

## The two keys

```
[data-test="field-<id>"]              on a form control's host element
[data-test="section-<name>"]          on the element that owns a group of fields
```

Both are emitted by the components themselves, so a key cannot drift from the markup.

`<id>` is the component's existing `id` prop — the same value its `data-focus`,
`data-scroll` and (for text-like inputs) `data-id` are already built from. Nothing
new had to be threaded through props.

## Scoping a field inside a section

A section key and the keys of the fields inside it derive from **one number**: the
group component's `id` prop. So a repeated section needs no `.first()` and no label
text:

```css
[data-test="section-location-0"]  [data-test="field-name_0"]        /* Location name */
[data-test="section-location-0"]  [data-test="field-addr_0"]        /* Street address or PO box */
[data-test="section-contact-0"]   [data-test="field-emailAddress_0"] /* Email address */
```

Because `field-name_0` only exists inside a location block, the duplicate
"Location name" label stops mattering — you address it through its section.

## Which element carries which section key

| Section | `data-test` | Emitted by |
| --- | --- | --- |
| Primary / additional location (staff) | `section-location-<id>` | root of `StaffLocationGroupComponent` |
| Primary / additional contact (staff) | `section-contact-<id>` | root of `StaffContactGroupComponent` |
| Additional-locations container | `section-additional-locations` | `LocationsWizardStep.vue` |
| Additional-contacts container | `section-additional-contacts` | `ContactsWizardStep.vue` |
| Location block (BCeID) | `section-location-<id>` | root of `AddressGroupComponent` |
| Contact block (BCeID / BCSC) | `section-contact-<id>` | root of `ContactGroupComponent` |
| Location edit form (client details) | `section-location-<id>` | root of `StaffDetailsLocationGroupComponent` |
| Client information — individual | `section-client-information-individual` | root of `IndividualClientInformationWizardStep.vue` |
| Client information — BC registered | `section-client-information-bc-registered` | root of `BcRegisteredClientInformationWizardStep.vue` |
| Client information — First Nation | `section-client-information-first-nation` | root of `FirstNationClientInformationWizardStep.vue` |
| Client information — combined | `section-client-information-combined` | root of `CombinedClientInformationWizardStep.vue` |

Each key matches exactly one element. The `section-location-<id>` /
`section-contact-<id>` keys sit on the element that *owns* its fields, so scoping to a
section and then querying a key inside it needs no `.first()`. The
`section-additional-locations` / `section-additional-contacts` keys name the *container*
of the accordion list; they exist to replace the old `div.frame-01` + `.first()` anchor,
and they are behind `v-if="otherAddresses.length > 0"`, so they are absent until an
additional record exists.

### Why the group root and not the `cds-accordion-item`

An accordion item is not a safe section anchor: its `data-text` is the editable
location/contact name (self-renaming), and `data-focus` is the app's own
focus/scroll contract — `useFocus` queries `[data-focus="..."]` and `e2e/` already
relies on the current values, so neither was re-pointed.

The group component's root *is* inside the accordion item: Carbon's
`accordion-item` renders its body as a light-DOM `<slot>`, so the key is present in
the document whether the item is expanded or collapsed.

## Date parts

`DateInputComponent` composes its own `id` per part (`parentId + "Year" | "Month" |
"Day"`), so the parts are directly addressable without going through label text:

```css
[data-test="field-birthdate"]          /* the whole composite control */
[data-test="field-birthdateYear"]      /* the Year cds-text-input host */
[data-test="field-birthdateMonth"]
[data-test="field-birthdateDay"]
```

`aria-label` on those hosts stays the composite `"Date of birth year"` — that is an
accessibility improvement, not a defect. Do not align it with the visible `"Year"`
label to make an aria-based selector work.

## Notes for whoever wires `e2e/`

- **A record id is not necessarily an on-screen position.** Records added through
  "Add another location/contact" get sequential ids, so id and position agree.
  `FormStaffPage.moveToNextStep` re-normalises ids to array positions whenever a step
  is left, which is what guarantees the location-ids and contact-ids on the Locations
  and Contacts steps are `0..n-1` and therefore unique — a BC Registries payload can
  arrive with duplicate `index` values. If you ever see two elements with the same
  section key, that is a data bug in the flow, not in the key scheme.
- To target "the last added section", count the sections rather than computing an id.
- `form-steps-*`, `frame-01`, `grouping-*` remain styling classes. Don't reintroduce
  them as locators.
- Wizard controls keep their pre-existing `data-test="wizard-*-button"` keys; the
  `field-` / `section-` prefixes do not collide with them.
- `data-id` was deliberately **not** reused for section identity: on
  `cds-combo-box-item` / `cds-dropdown-item` / `cds-multi-select-item` it carries an
  option code (`option.code`), and on text hosts it carries `input-<id>`.
