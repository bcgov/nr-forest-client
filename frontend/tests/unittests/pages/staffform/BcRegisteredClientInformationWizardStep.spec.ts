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

  // The autocomplete request has no outage handling of its own, so the
  // notification must read the slot's error status directly.
  it.each([
    ["500", 500],
    ["502", 502],
    ["503", 503],
    ["408 request timeout", 408],
  ])("shows the down notice when the autocomplete fetch fails with %s", async (_label, status) => {
    const wrapper = mountComponent();

    fetchError.value = { response: { status } };
    await nextTick();

    expect(wrapper.find("#bcRegistryDownNotification").exists()).toBe(true);
  });

  it.each([
    ["404 no results", 404],
    ["409 already a client", 409],
    ["400 bad search term", 400],
  ])("does not show the down notice for a %s, which means the service answered", async (_label, status) => {
    const wrapper = mountComponent();

    fetchError.value = { response: { status } };
    await nextTick();

    expect(wrapper.find("#bcRegistryDownNotification").exists()).toBe(false);
  });
});
