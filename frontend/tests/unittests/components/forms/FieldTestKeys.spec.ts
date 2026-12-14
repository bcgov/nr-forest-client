import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";

import TextInputComponent from "@/components/forms/TextInputComponent.vue";
import TextareaInputComponent from "@/components/forms/TextareaInputComponent.vue";
import ComboBoxInputComponent from "@/components/forms/ComboBoxInputComponent.vue";
import DropdownInputComponent from "@/components/forms/DropdownInputComponent.vue";
import MultiselectInputComponent from "@/components/forms/MultiselectInputComponent.vue";
import RadioInputComponent from "@/components/forms/RadioInputComponent.vue";
import AutoCompleteInputComponent from "@/components/forms/AutoCompleteInputComponent.vue";
import DateInputComponent from "@/components/forms/DateInputComponent/index.vue";
import { fieldKey } from "@/helpers/testKeys";

/*
These tests assert that the `data-test` field key reaches the real DOM host element,
not just the Vue vnode: every assertion queries the rendered markup for the attribute
on the `cds-*` host (or, for a radio group, on its group host). That is the property
`e2e/` depends on -- see docs/test-addressability.md.
*/

const id = "clientType";
const options = [
  { code: "A", name: "Value A" },
  { code: "B", name: "Value B" },
];
const radioOptions = [
  { value: "A", text: "First" },
  { value: "B", text: "Second" },
];

/** Asserts the host element of `tag` carries data-test=fieldKey(id). */
const expectHostKey = (
  wrapper: ReturnType<typeof mount>,
  tag: string,
  expectedId = id,
): void => {
  const host = wrapper.find(`${tag}[data-test="${fieldKey(expectedId)}"]`);
  expect(host.exists()).toBe(true);
  expect(host.attributes("data-test")).toBe(`field-${expectedId}`);
};

describe("form components emit a stable field key on their host", () => {
  it("TextInputComponent puts it on the cds-text-input host", () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "Client type",
        placeholder: "",
        modelValue: "",
        validations: [],
        enabled: true,
      },
    });
    expectHostKey(wrapper, "cds-text-input");
  });

  it("TextareaInputComponent puts it on the cds-textarea host", () => {
    const wrapper = mount(TextareaInputComponent, {
      props: {
        id,
        label: "Notes",
        placeholder: "",
        modelValue: "",
        validations: [],
        enabled: true,
      },
    });
    expectHostKey(wrapper, "cds-textarea");
  });

  it("ComboBoxInputComponent puts it on the cds-combo-box host", () => {
    const wrapper = mount(ComboBoxInputComponent, {
      props: {
        id,
        label: "Client type",
        tip: "",
        modelValue: options,
        initialValue: "",
        validations: [],
      },
    });
    expectHostKey(wrapper, "cds-combo-box");
  });

  it("DropdownInputComponent puts it on the cds-dropdown host", () => {
    const wrapper = mount(DropdownInputComponent, {
      props: {
        id,
        label: "Client type",
        tip: "",
        modelValue: options,
        initialValue: "",
        validations: [],
      },
    });
    expectHostKey(wrapper, "cds-dropdown");
  });

  it("MultiselectInputComponent puts it on the cds-multi-select host", () => {
    const wrapper = mount(MultiselectInputComponent, {
      props: {
        id,
        label: "Associated locations",
        tip: "",
        modelValue: options,
        initialValue: "",
        validations: [],
      },
    });
    expectHostKey(wrapper, "cds-multi-select");
  });

  it("RadioInputComponent puts it on the cds-radio-button-group host", () => {
    const wrapper = mount(RadioInputComponent, {
      props: {
        id,
        label: "Options",
        modelValue: radioOptions,
        initialValue: "",
        validations: [],
      },
    });
    /*
    The radio group's own element id is `${id}rb` (each option adds another suffix),
    so the field key is what makes it addressable by the plain `id` a caller knows.
    */
    expectHostKey(wrapper, "cds-radio-button-group");
  });

  it("AutoCompleteInputComponent puts it on the cds-combo-box host", () => {
    const wrapper = mount(AutoCompleteInputComponent, {
      props: {
        id,
        label: "Client name",
        tip: "",
        modelValue: "",
        contents: options,
        validations: [],
      },
    });
    expectHostKey(wrapper, "cds-combo-box");
  });

  it("the field key does not collide with the option-code data-id", () => {
    const wrapper = mount(ComboBoxInputComponent, {
      props: {
        id,
        label: "Client type",
        tip: "",
        modelValue: options,
        initialValue: "",
        validations: [],
      },
    });
    expectHostKey(wrapper, "cds-combo-box");
    /*
    Option items legitimately use data-id for their code; the host must not have
    acquired one of those values, and the key must not have overwritten data-id.
    */
    const host = wrapper.find("cds-combo-box");
    expect(host.attributes("data-id")).toBeUndefined();
    const item = wrapper.find("cds-combo-box-item");
    expect(item.attributes("data-test")).toBeUndefined();
    expect(item.attributes("data-id")).toBe("A");
  });

  it("the field key is independent of the label text", () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "A completely different label",
        placeholder: "",
        modelValue: "",
        validations: [],
        enabled: true,
      },
    });
    // Same id, different label -> same key. This is the point of the attribute.
    expectHostKey(wrapper, "cds-text-input");
  });
});

describe("DateInputComponent emits per-part field keys", () => {
  const dateId = "birthdate";

  it("each part host carries field-<parentId><PartName>", () => {
    const wrapper = mount(DateInputComponent, {
      props: {
        id: dateId,
        title: "Date of birth",
        modelValue: "",
        validations: [],
        enabled: true,
      },
      directives: { masked: () => {} },
    });

    /*
    The composite aria-label ("Date of birth year") differs from the visible shadow
    label ("Year"), so aria-label cannot reach these parts. The field key can, and it
    is derived from the same `id` the caller passes to DateInputComponent.
    */
    for (const part of ["Year", "Month", "Day"] as const) {
      const host = wrapper.find(`cds-text-input[data-test="field-${dateId}${part}"]`);
      expect(host.exists()).toBe(true);
      expect(host.attributes("data-test")).toBe(fieldKey(`${dateId}${part}`));
    }
  });

  it("leaves the composite accessible name untouched", () => {
    const wrapper = mount(DateInputComponent, {
      props: {
        id: dateId,
        title: "Date of birth",
        modelValue: "",
        validations: [],
        enabled: true,
      },
      directives: { masked: () => {} },
    });

    const year = wrapper.find(`cds-text-input[data-test="field-${dateId}Year"]`);
    /*
    aria-label is reflected to the attribute; the visible Carbon `label` is a
    non-reflected property in jsdom, so it is read off the element. Together they
    prove the deliberate mismatch (composite accessible name vs. visible "Year")
    that the field key exists to work around -- the key was added, aria was not.
    */
    expect(year.attributes("aria-label")).toBe("Date of birth year");
    expect((year.element as unknown as { label: string }).label).toBe("Year");
  });

  it("also keys the composite control itself", () => {
    const wrapper = mount(DateInputComponent, {
      props: {
        id: dateId,
        title: "Date of birth",
        modelValue: "",
        validations: [],
        enabled: true,
      },
      directives: { masked: () => {} },
    });
    expect(wrapper.find(`[data-test="field-${dateId}"]`).exists()).toBe(true);
  });
});
