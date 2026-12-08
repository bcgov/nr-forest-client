import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { mount } from "@vue/test-utils";
import BcRegisteredClientInformationWizardStep from "@/pages/staffform/BcRegisteredClientInformationWizardStep.vue";
import { newFormDataDto } from "@/dto/ApplyClientNumberDto";
import { useFetchTo } from "@/composables/useFetch";

vi.mock("@/composables/useFetch", () => ({
  useFetchTo: vi.fn(),
}));

const fetchError = ref<{ response?: { status: number } }>({});

const fetchReturn = () => ({
  loading: ref(false),
  error: fetchError,
  response: ref({}),
  fetch: vi.fn(() => ({
    asyncResponse: Promise.resolve({}),
    controller: new AbortController(),
  })),
  handleErrorDefault: vi.fn(),
});

const mountComponent = () =>
  mount(BcRegisteredClientInformationWizardStep, {
    props: { data: newFormDataDto(), active: true },
  });

describe("BcRegisteredClientInformationWizardStep.vue BC Registries states", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchError.value = {};
    (useFetchTo as unknown as ReturnType<typeof vi.fn>).mockImplementation(fetchReturn);
  });

  it("does not show the down notice for a 409 from the autocomplete fetch", async () => {
    const wrapper = mountComponent();

    fetchError.value = { response: { status: 409 } };
    await nextTick();

    expect(wrapper.find("#bcRegistryDownNotification").exists()).toBe(false);
  });

  it("does not show the down notice when the autocomplete fetch succeeds", async () => {
    const wrapper = mountComponent();

    await nextTick();

    expect(wrapper.find("#bcRegistryDownNotification").exists()).toBe(false);
  });
});
