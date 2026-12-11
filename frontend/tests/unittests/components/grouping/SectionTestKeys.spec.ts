import { describe, it, expect } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";

import StaffLocationGroupComponent from "@/components/grouping/StaffLocationGroupComponent.vue";
import StaffContactGroupComponent from "@/components/grouping/StaffContactGroupComponent.vue";
import StaffDetailsLocationGroupComponent from "@/components/grouping/StaffDetailsLocationGroupComponent.vue";
import AddressGroupComponent from "@/components/grouping/AddressGroupComponent.vue";
import ContactGroupComponent from "@/components/grouping/ContactGroupComponent.vue";
import { sectionKey } from "@/helpers/testKeys";

import type { Address, Contact } from "@/dto/ApplyClientNumberDto";
import type { CodeNameType } from "@/dto/CommonTypesDto";

/*
Asserts that a section key reaches a real DOM element that scopes the group's fields,
and that it is unaffected by that section's content. This is the regression guard: the
anchors `e2e/` used before were either non-unique (`div.frame-01`, which these same
elements still carry) or renamed themselves as soon as the form was filled
(`data-text`, derived from the entered location/contact name).
See docs/test-addressability.md.
*/

const address = (index: number, locationName = ""): Address => ({
  locationName,
  complementaryAddressOne: "",
  complementaryAddressTwo: undefined,
  streetAddress: "",
  country: { value: "CA", text: "Canada" },
  province: { value: "BC", text: "British Columbia" },
  city: "",
  postalCode: "",
  businessPhoneNumber: "",
  secondaryPhoneNumber: "",
  faxNumber: "",
  emailAddress: "",
  notes: "",
  index,
});

const contact = (index: number, firstName = "", lastName = ""): Contact => ({
  locationNames: [],
  contactType: { value: "BL", text: "Billing" },
  firstName,
  lastName,
  phoneNumber: "",
  secondaryPhoneNumber: "",
  faxNumber: "",
  email: "",
  index,
});

const countryList: CodeNameType[] = [{ code: "CA", name: "Canada" }];
const roleList: CodeNameType[] = [{ code: "BL", name: "Billing" }];
const addressList: CodeNameType[] = [{ code: "0", name: "Mailing address" }];

/*
ContactGroupComponent renders a second root node (`cds-modal`, v-if="id === 0"), so
for a fragment component `wrapper.element` is the mount container rather than the
address block. Resolving the host through findAll works for both shapes and, at the
same time, proves the "exactly one element per section key" guarantee.
*/
const sectionHost = (wrapper: VueWrapper, key: string): Element | undefined => {
  const matches = wrapper.findAll(`[data-test="${key}"]`);
  expect(matches, `expected exactly one [data-test="${key}"]`).toHaveLength(1);
  return matches[0]?.element;
};

type Mounter = (id: number, text?: string) => VueWrapper;

const locationMounters: Array<[string, Mounter]> = [
  [
    "StaffLocationGroupComponent",
    (id, text = "") =>
      mount(StaffLocationGroupComponent, {
        props: { id, modelValue: address(id, text), countryList, validations: [] },
      }),
  ],
  [
    "StaffDetailsLocationGroupComponent",
    (id, text = "") =>
      mount(StaffDetailsLocationGroupComponent, {
        props: { id, modelValue: address(id, text), countryList, validations: [] },
      }),
  ],
  [
    "AddressGroupComponent",
    (id, text = "") =>
      mount(AddressGroupComponent, {
        props: { id, modelValue: address(id, text), countryList, validations: [] },
      }),
  ],
];

const contactMounters: Array<[string, Mounter]> = [
  [
    "StaffContactGroupComponent",
    (id, text) =>
      mount(StaffContactGroupComponent, {
        props: {
          id,
          modelValue: contact(id, text ?? "", "Doe"),
          roleList,
          addressList,
          validations: [],
        },
      }),
  ],
  [
    "ContactGroupComponent",
    (id, text) =>
      mount(ContactGroupComponent, {
        props: {
          id,
          modelValue: contact(id, text ?? "", "Doe"),
          roleList,
          addressList,
          validations: [],
        },
        // ContactGroupComponent reads the $features global (it gates the "Location
        // or address name" multiselect), so it cannot mount without it. `mocks`
        // shadows it per-instance; globalProperties would require declaring all of
        // ComponentCustomProperties ($session/$backend) to satisfy vue-tsc.
        global: { mocks: { $features: { BCEID_MULTI_ADDRESS: true } } },
      }),
  ],
];

describe.each(locationMounters)("%s keys its section root", (_name, mountGroup) => {
  it.each([0, 3])("carries section-location-%i on the address block", (id) => {
    const wrapper = mountGroup(id);
    const key = sectionKey(`location-${id}`);
    const host = sectionHost(wrapper, key);
    expect(host?.getAttribute("data-test")).toBe(key);
    // The key sits on the block itself, which is what a test scopes fields from.
    expect(host?.classList.contains("frame-01")).toBe(true);
  });

  it("keeps the styling class untouched", () => {
    const wrapper = mountGroup(0);
    const host = sectionHost(wrapper, sectionKey("location-0"));
    // Zero visual change: frame-01 is still emitted, it just is no longer the only
    // way to name the section.
    expect(host?.classList.contains("frame-01")).toBe(true);
    expect(host?.getAttribute("data-test")).toBe(sectionKey("location-0"));
  });

  it("does not depend on the entered location name", () => {
    const empty = mountGroup(2);
    const named = mountGroup(2, "Home");
    const key = sectionKey("location-2");
    expect(sectionHost(named, key)?.getAttribute("data-test")).toBe(
      sectionHost(empty, key)?.getAttribute("data-test"),
    );
  });
});

describe.each(contactMounters)("%s keys its section root", (_name, mountGroup) => {
  it.each([0, 2])("carries section-contact-%i on the contact block", (id) => {
    const wrapper = mountGroup(id);
    const key = sectionKey(`contact-${id}`);
    expect(sectionHost(wrapper, key)?.getAttribute("data-test")).toBe(key);
  });

  it("stays fixed while data-text follows the contact's name", () => {
    const empty = mountGroup(1, "");
    const named = mountGroup(1, "Jane");
    const key = sectionKey("contact-1");
    const emptyHost = sectionHost(empty, key);
    const namedHost = sectionHost(named, key);
    expect(emptyHost?.getAttribute("data-test")).toBe(key);
    expect(namedHost?.getAttribute("data-test")).toBe(key);

    /*
    ContactGroupComponent renders a name-derived `data-text` on that same element. If
    it changes while data-test does not, that divergence is exactly why `data-text` is
    not a safe section anchor.
    */
    const emptyText = emptyHost?.getAttribute("data-text");
    const namedText = namedHost?.getAttribute("data-text");
    if (emptyText !== null && namedText !== null) {
      expect(namedText).toBe("Jane Doe");
      expect(emptyText).not.toBe(namedText);
    }
  });
});

describe("typing into a location does not move its key", () => {
  it("keeps section-location-0 while the name field is filled", async () => {
    const wrapper = mount(StaffLocationGroupComponent, {
      props: { id: 0, modelValue: address(0), countryList, validations: [] },
    });
    const nameField = wrapper.find<HTMLInputElement>('[data-test="field-name_0"]');
    expect(nameField.exists()).toBe(true);

    // Exactly what the E2E "I add a new location called Home" step does.
    nameField.element.value = "Home";
    await nameField.trigger("input");
    await wrapper.vm.$nextTick();

    expect(sectionHost(wrapper, "section-location-0")?.getAttribute("data-test")).toBe(
      "section-location-0",
    );
    expect(wrapper.emitted("update:model-value")).toBeTruthy();
  });
});

describe("a section key pairs with the field keys inside it", () => {
  it("reaches the duplicate-labelled field through its section", () => {
    const wrapper = mount(StaffLocationGroupComponent, {
      props: { id: 0, modelValue: address(0), countryList, validations: [] },
    });
    // "Location name" is not unique app-wide; the section + field pair is.
    const section = wrapper.find('[data-test="section-location-0"]');
    const nameField = section.find('[data-test="field-name_0"]');
    expect(nameField.exists()).toBe(true);
    expect(nameField.attributes("aria-label")).toBe("Location name");
    expect(section.find('[data-test="field-addr_0"]').exists()).toBe(true);
  });

  it("two sections of the same kind hold distinct keys and distinct fields", () => {
    const first = mount(StaffLocationGroupComponent, {
      props: { id: 0, modelValue: address(0), countryList, validations: [] },
    });
    const second = mount(StaffLocationGroupComponent, {
      props: { id: 1, modelValue: address(1), countryList, validations: [] },
    });
    expect(sectionHost(first, "section-location-0")?.getAttribute("data-test")).toBe(
      "section-location-0",
    );
    expect(sectionHost(second, "section-location-1")?.getAttribute("data-test")).toBe(
      "section-location-1",
    );
    expect(first.find('[data-test="field-name_1"]').exists()).toBe(false);
    expect(second.find('[data-test="field-name_0"]').exists()).toBe(false);
  });
});
