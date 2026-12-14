import { describe, it, expect } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";

import LocationsWizardStep from "@/pages/staffform/LocationsWizardStep.vue";
import ContactsWizardStep from "@/pages/staffform/ContactsWizardStep.vue";
import IndividualClientInformationWizardStep from "@/pages/staffform/IndividualClientInformationWizardStep.vue";
import BcRegisteredClientInformationWizardStep from "@/pages/staffform/BcRegisteredClientInformationWizardStep.vue";
import FirstNationClientInformationWizardStep from "@/pages/staffform/FirstNationClientInformationWizardStep.vue";
import CombinedClientInformationWizardStep from "@/pages/staffform/CombinedClientInformationWizardStep.vue";

import { formDataDto, type FormDataDto } from "@/dto/ApplyClientNumberDto";

/*
End-to-end proof, in real page context, that the keys documented in
docs/test-addressability.md reach the DOM. The component-level specs cover the
components in isolation; these cover the wizard steps that compose them, which is
what `e2e/` actually drives.
*/

/*
These specs mount whole wizard steps, so Carbon web components inside them register
ResizeObserver callbacks. jsdom does not implement it (vitest.setup.ts only stubs
IntersectionObserver), which surfaces as an unhandled error after the test finishes.
A no-op stub keeps the run clean without changing what is asserted.
*/
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
}

const cloneFormData = (): FormDataDto => JSON.parse(JSON.stringify(formDataDto));

const mountLocations = (mutate?: (data: FormDataDto) => void): VueWrapper => {
  const data = cloneFormData();
  mutate?.(data);
  return mount(LocationsWizardStep, {
    props: { data, active: true, maxLocations: 25 },
  });
};

const mountContacts = (mutate?: (data: FormDataDto) => void): VueWrapper => {
  const data = cloneFormData();
  mutate?.(data);
  return mount(ContactsWizardStep, {
    props: { data, active: true, maxContacts: 25 },
  });
};

describe("LocationsWizardStep", () => {
  it("keys the primary location and every field inside it", () => {
    const wrapper = mountLocations();
    const section = wrapper.find('[data-test="section-location-0"]');
    expect(section.exists()).toBe(true);

    // The duplicate label ("Location name") is now reachable by a unique pair.
    const name = section.find('[data-test="field-name_0"]');
    expect(name.exists()).toBe(true);
    expect(name.attributes("aria-label")).toBe("Location name");
    expect(section.find('[data-test="field-addr_0"]').exists()).toBe(true);
  });

  it("renders no additional-location container while only the primary exists", () => {
    const wrapper = mountLocations();
    // The container is behind v-if="otherAddresses.length > 0"; with one address it
    // must be absent, which is exactly why `div.frame-01` + .first() was fragile.
    expect(wrapper.find('[data-test="section-additional-locations"]').exists()).toBe(
      false,
    );
  });

  it("gives each additional location its own key while data-text renames itself", async () => {
    const wrapper = mountLocations((data) => {
      data.location.addresses = [
        { ...data.location.addresses[0] },
        { ...data.location.addresses[0], locationName: "", index: 1 },
      ];
    });

    expect(wrapper.find('[data-test="section-additional-locations"]').exists()).toBe(
      true,
    );
    const additional = wrapper.find('[data-test="section-location-1"]');
    expect(additional.exists()).toBe(true);
    expect(additional.find('[data-test="field-name_1"]').exists()).toBe(true);

    /*
    The accordion's `data-text` is the location name, so typing into the field
    renames that anchor (the measured e2e defect). The primary section keeps its
    key regardless, and the two sections stay distinguishable.
    */
    const nameField = additional.find<HTMLInputElement>('[data-test="field-name_1"]');
    nameField.element.value = "Home";
    await nameField.trigger("input");
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-test="section-location-1"]').exists()).toBe(true);
    expect(wrapper.find('[data-test="section-location-0"]').exists()).toBe(true);
    expect(
      wrapper.findAll('[data-test^="section-location-"]').map((w) => w.attributes("data-test")),
    ).toEqual(["section-location-0", "section-location-1"]);
  });
});

describe("ContactsWizardStep", () => {
  it("keys the primary contact and its fields", () => {
    const wrapper = mountContacts((data) => {
      data.location.contacts = [
        {
          contactType: { value: "BL", text: "Billing" },
          firstName: "",
          lastName: "",
          phoneNumber: "",
          email: "",
          index: 0,
          locationNames: [],
        },
      ];
    });

    const section = wrapper.find('[data-test="section-contact-0"]');
    expect(section.exists()).toBe(true);
    expect(section.find('[data-test="field-emailAddress_0"]').exists()).toBe(true);
    expect(section.find('[data-test="field-businessPhoneNumber_0"]').exists()).toBe(
      true,
    );
  });

  it("keeps two contacts separately addressable while typing names", async () => {
    const wrapper = mountContacts((data) => {
      const base = {
        contactType: { value: "BL", text: "Billing" },
        phoneNumber: "",
        email: "",
        locationNames: [],
      };
      data.location.contacts = [
        { ...base, firstName: "", lastName: "", index: 0 },
        { ...base, firstName: "", lastName: "", index: 1 },
      ];
    });

    expect(wrapper.find('[data-test="section-additional-contacts"]').exists()).toBe(
      true,
    );
    const additional = wrapper.find('[data-test="section-contact-1"]');
    expect(additional.exists()).toBe(true);

    const first = additional.find<HTMLInputElement>('[data-test="field-firstName_1"]');
    expect(first.exists()).toBe(true);
    first.element.value = "Jane";
    await first.trigger("input");
    await wrapper.vm.$nextTick();

    // Section identity survives the name change that renames the accordion's data-text.
    expect(wrapper.find('[data-test="section-contact-1"]').exists()).toBe(true);
    expect(
      wrapper.findAll('[data-test^="section-contact-"]').map((w) => w.attributes("data-test")),
    ).toEqual(["section-contact-0", "section-contact-1"]);
  });
});

describe("IndividualClientInformationWizardStep", () => {  const mountIndividual = (): VueWrapper =>
    mount(IndividualClientInformationWizardStep, {
      props: { data: cloneFormData(), active: true, userRoles: [] },
    });

  it("keys its own section and its plain fields", () => {
    const wrapper = mountIndividual();
    const section = wrapper.find('[data-test="section-client-information-individual"]');
    expect(section.exists()).toBe(true);
    expect(section.find('[data-test="field-firstName"]').exists()).toBe(true);
    expect(section.find('[data-test="field-lastName"]').exists()).toBe(true);
    // clientType is rendered by FormStaffPage, not this step: assert it is NOT
    // claimed here, so a section-scoped lookup cannot silently cross sections.
    expect(section.find('[data-test="field-clientType"]').exists()).toBe(false);
  });

  it("reaches the Year/Month/Day parts the aria-label contract cannot", () => {
    const wrapper = mountIndividual();

    /*
    In the live app each part's aria-label is the composite "Date of birth year" and
    its visible shadow label is "Year", so an exact-aria-label lookup for "Year"
    matches nothing. The per-part field key resolves them in DOM order without any
    label coupling.
    */
    const parts = wrapper.findAll(
      '[data-test="field-birthdateYear"], [data-test="field-birthdateMonth"], [data-test="field-birthdateDay"]',
    );
    expect(parts.map((p) => p.attributes("data-test"))).toEqual([
      "field-birthdateYear",
      "field-birthdateMonth",
      "field-birthdateDay",
    ]);
    // Composite control keyed too, so a test can scope the whole date if it wants.
    expect(wrapper.find('[data-test="field-birthdate"]').exists()).toBe(true);
  });

  it("keeps every date part's accessible name intact", () => {
    const wrapper = mountIndividual();
    const expected: Record<string, string> = {
      "field-birthdateYear": "Date of birth year",
      "field-birthdateMonth": "Date of birth month",
      "field-birthdateDay": "Date of birth day",
    };
    for (const [key, label] of Object.entries(expected)) {
      const part = wrapper.find(`[data-test="${key}"]`);
      expect(part.attributes("aria-label")).toBe(label);
    }
  });
});

/*
FormStaffPage renders exactly one of these four steps, selected by the client type.
Each still gets its own key so a test never has to ask "which client-information
frame-01 is this" -- it asks for the one it expects.
*/
describe.each([
  ["BC registered", BcRegisteredClientInformationWizardStep, "section-client-information-bc-registered"],
  ["First Nation", FirstNationClientInformationWizardStep, "section-client-information-first-nation"],
  ["Combined", CombinedClientInformationWizardStep, "section-client-information-combined"],
] as const)("%s client information step", (_name, component, key) => {
  it("keys its section root", () => {
    const wrapper = mount(component, {
      props: { data: cloneFormData(), active: true },
    });
    expect(wrapper.findAll(`[data-test="${key}"]`)).toHaveLength(1);
    expect(wrapper.element.getAttribute("data-test")).toBe(key);
  });
});
