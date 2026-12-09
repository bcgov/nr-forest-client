import { describe, it, expect } from "vitest";
import { DOMWrapper, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { useEventBus } from "@vueuse/core";
import TextInputComponent from "@/components/forms/TextInputComponent.vue";
import { isMinSize } from "@/helpers/validators/GlobalValidators";

describe("Text Input Component", () => {
  const id = "my-input";
  const validations = [(value: any) => (value ? "" : "Field is required")];
  let objectError: any;
  const advancedValidations = (errorData: any) => [
    (value: any) => {
      objectError = value
        ? ""
        : {
            errorMsg: "Required message",
            ...errorData,
          };
      return objectError;
    },
  ];

  const setInputValue = async (
    inputWrapper: DOMWrapper<HTMLInputElement>,
    value: string
  ) => {
    inputWrapper.element.value = value;
    await inputWrapper.trigger("input");
  };

  it("renders the input field with the provided id", () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations: [],
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
    });

    expect(wrapper.find(`#${id}`).exists()).toBe(true);
  });

  it('emits the "update" event with the updated value', async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations: [],
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
    });

    const inputWrapper = wrapper.find<HTMLInputElement>(`#${id}`);
    await setInputValue(inputWrapper, "John Doe");
    await inputWrapper.trigger("blur");

    expect(wrapper.emitted("update:model-value")).toBeTruthy();
    expect(wrapper.emitted("update:model-value")![0][0]).toEqual("John Doe");
  });

  it('emits the "error" event when there is a validation error', async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations,
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
    });

    await wrapper.find(`#${id}`).trigger("input");
    await wrapper.find(`#${id}`).trigger("blur");

    expect(wrapper.emitted("error")).toBeTruthy();
    expect(wrapper.emitted("error")![0][0]).toBe("Field is required");
  });

  it("revalidates when changed from outside (i.e. not directly by the user)", async () => {
    const errorMessage = "sample error message";
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations: [isMinSize(errorMessage)(5)],
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
    });

    /*
    Note: we are not triggerring "input" nor "blur".
    Just like on a programmatic change, which was not performed by a user.
    */
    await wrapper.setProps({ modelValue: "1" });

    expect(wrapper.emitted("error")).toBeTruthy();
    expect(wrapper.emitted("error")).toHaveLength(1);
    expect(wrapper.emitted("error")![0][0]).toBe(errorMessage);
  });

  it('emits the "error" event even when the error message is the same as before', async () => {
    const errorMessage = "sample error message";
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations: [isMinSize(errorMessage)(5)],
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
    });

    const inputWrapper = wrapper.find<HTMLInputElement>(`#${id}`);
    await setInputValue(inputWrapper, "1");
    await inputWrapper.trigger("blur");

    expect(wrapper.emitted("error")).toBeTruthy();
    expect(wrapper.emitted("error")).toHaveLength(1);
    expect(wrapper.emitted("error")![0][0]).toBe(errorMessage);

    await setInputValue(inputWrapper, "12"); // adds another character
    await inputWrapper.trigger("blur");

    // Just a sanity check on the updated element value
    expect(inputWrapper.element.value).toEqual("12");

    expect(wrapper.emitted("error")).toHaveLength(2);
    expect(wrapper.emitted("error")![1][0]).toBe(errorMessage);
  });

  it('emits the "empty" event when the input field is empty', async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations: [],
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
    });

    await wrapper.find(`#${id}`).trigger("input");
    await wrapper.find(`#${id}`).trigger("blur");

    expect(wrapper.emitted("empty")).toBeTruthy();
    expect(wrapper.emitted("empty")![0][0]).toBe(true);
  });

  it("renders the error message", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations,
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
    });

    await wrapper.find(`#${id}`).trigger("input");
    await wrapper.find(`#${id}`).trigger("blur");

    expect(wrapper.find("[slot='invalid-text']").text()).toContain("Field is required");
  });

  it("renders the error as supplied in the error slot", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations,
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
      slots: {
        error: "Custom message",
      },
    });

    await wrapper.find(`#${id}`).trigger("input");
    await wrapper.find(`#${id}`).trigger("blur");

    expect(wrapper.find("[slot='invalid-text']").text()).toContain("Custom message");
    expect(wrapper.find("[slot='invalid-text']").text()).not.toContain("Field is required");
  });

  it("renders the error message as a warning", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations: advancedValidations({ warning: true }),
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
    });

    await wrapper.find(`#${id}`).trigger("input");
    await wrapper.find(`#${id}`).trigger("blur");

    expect(wrapper.find("[slot='warn-text']").text()).toContain("Required message");
    expect(wrapper.find("[slot='invalid-text']").exists()).toBe(false);
  });

  it("renders the supplied contents of error slot as a warning", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations: advancedValidations({ warning: true }),
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
      slots: {
        error: "Custom message",
      },
    });

    await wrapper.find(`#${id}`).trigger("input");
    await wrapper.find(`#${id}`).trigger("blur");

    expect(wrapper.find("[slot='warn-text']").text()).toContain("Custom message");
    expect(wrapper.find("[slot='warn-text']").text()).not.toContain("Field is required");
    expect(wrapper.find("[slot='invalid-text']").exists()).toBe(false);
  });

  it("supplies the error data to the error slot", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations: advancedValidations({
          custom: {
            foo: "bar",
          },
        }),
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
      slots: {
        error: `<template #error="{ data }">
        Hello {{ data.custom.foo }}
        </template>
      `,
      },
    });

    await wrapper.find(`#${id}`).trigger("input");
    await wrapper.find(`#${id}`).trigger("blur");

    expect(wrapper.find("[slot='invalid-text']").text()).toContain("Hello bar");
  });

  it("emits the whole error object when the error returned is an object", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations: advancedValidations({ warning: true }),
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
    });

    await wrapper.find(`#${id}`).trigger("input");
    await wrapper.find(`#${id}`).trigger("blur");

    expect(wrapper.emitted("error")).toBeTruthy();
    expect(wrapper.emitted("error")![0][0]).toStrictEqual(objectError);
  });

  it("revalidates local rules when external errorMessage is cleared", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations,
        enabled: true,
        errorMessage: "This value is already in use",
      },
      directives: {
        masked: () => {},
      },
    });

    await wrapper.setProps({ errorMessage: "" });

    expect(wrapper.emitted("error")).toBeTruthy();
    expect(wrapper.emitted("error")!.at(-1)![0]).toBe("Field is required");
    expect(wrapper.find("[slot='invalid-text']").text()).toContain("Field is required");
  });

  it("revalidates local rules when external errorMessage is cleared to undefined", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations,
        enabled: true,
        errorMessage: "This value is already in use",
      },
      directives: {
        masked: () => {},
      },
    });

    await wrapper.setProps({ errorMessage: undefined });

    expect(wrapper.emitted("error")).toBeTruthy();
    expect(wrapper.emitted("error")!.at(-1)![0]).toBe("Field is required");
    expect(wrapper.find("[slot='invalid-text']").text()).toContain("Field is required");
  });

  it("clears the error when external errorMessage is cleared and the value is valid", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "John",
        validations,
        enabled: true,
        errorMessage: "This value is already in use",
      },
      directives: {
        masked: () => {},
      },
    });

    await wrapper.setProps({ errorMessage: "" });

    expect(wrapper.emitted("error")).toBeTruthy();
    expect(wrapper.emitted("error")!.at(-1)![0]).toBe("");
    expect(wrapper.find("[slot='invalid-text']").exists()).toBe(false);
  });

  it("does not revalidate when errorMessage changes between empty and undefined", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations,
        enabled: true,
        errorMessage: "",
      },
      directives: {
        masked: () => {},
      },
    });

    await wrapper.setProps({ errorMessage: undefined });
    await wrapper.setProps({ errorMessage: "" });

    expect(wrapper.emitted("error")).toBeFalsy();
    expect(wrapper.find("[slot='invalid-text']").exists()).toBe(false);
  });

  it("renders read-only text when enabled is false", () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "Read only value",
        validations: [],
        enabled: false,
      },
      directives: {
        masked: () => {},
      },
    });

    expect(wrapper.find(`#${id}`).exists()).toBe(false);
    expect(wrapper.find(`.label-${id}`).text()).toBe("TestField");
    expect(wrapper.find(`.text-${id}`).text()).toBe("Read only value");
  });

  it("revalidates when triggered via revalidate-bus globally or by id", async () => {
    const revalidateBus = useEventBus<string[] | undefined>("revalidate-bus");
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations,
        enabled: true,
      },
      directives: {
        masked: () => {},
      },
    });

    revalidateBus.emit(["other-id"]);
    await nextTick();
    expect(wrapper.emitted("error")).toBeFalsy();

    revalidateBus.emit([id]);
    await nextTick();
    expect(wrapper.emitted("error")).toHaveLength(1);
    expect(wrapper.emitted("error")![0][0]).toBe("Field is required");

    revalidateBus.emit(undefined);
    await nextTick();
    expect(wrapper.emitted("error")).toHaveLength(2);
  });

  it("updates shadow DOM inputMode and alert role on focus, blur, tel type, and numeric prop", async () => {
    const wrapper = mount(TextInputComponent, {
      props: {
        id,
        label: "TestField",
        placeholder: "",
        modelValue: "",
        validations,
        enabled: true,
        type: "tel",
        numeric: true,
      },
      directives: {
        masked: () => {},
      },
    });

    const cdsTextInput = wrapper.find(`#${id}`).element as HTMLElement;
    const shadow = cdsTextInput.shadowRoot ?? cdsTextInput.attachShadow({ mode: "open" });
    shadow.innerHTML = `<div name="invalid-text"></div><input aria-describedby="helper-text" />`;
    const invalidText = shadow.querySelector("[name='invalid-text']") as HTMLElement;
    const innerInput = shadow.querySelector("input") as HTMLInputElement;

    const inputWrapper = wrapper.find(`#${id}`);
    await inputWrapper.trigger("focus");
    await nextTick();
    await nextTick();

    expect(invalidText.id).toBe("invalid-text");
    expect(invalidText.role).toBe("generic");
    expect(innerInput.inputMode).toBe("undefined");
    expect(innerInput.getAttribute("aria-describedby")).toBe("helper-text");

    await inputWrapper.trigger("blur");
    await nextTick();
    await nextTick();

    expect(invalidText.role).toBe("alert");
    expect(innerInput.ariaInvalid).toBe("true");
    expect(innerInput.getAttribute("aria-describedby")).toBe("invalid-text");

    await wrapper.setProps({ type: "text", numeric: true });
    await nextTick();
    await nextTick();
    expect(innerInput.inputMode).toBe("numeric");

    await wrapper.setProps({ numeric: false });
    await nextTick();
    await nextTick();
    expect(innerInput.inputMode).toBe("text");
  });
});
