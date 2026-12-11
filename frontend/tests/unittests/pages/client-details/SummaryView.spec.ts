import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { mount } from "@vue/test-utils";
import SummaryView from "@/pages/client-details/SummaryView.vue";
import { useFetchTo } from "@/composables/useFetch";
import type { ClientDetails } from "@/dto/CommonTypesDto";

vi.mock("@/composables/useFetch", () => ({
  useFetchTo: vi.fn(),
  useJsonPatch: vi.fn(),
}));

const fetchError = ref<{ response?: { status: number }; code?: string }>({});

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

const getData = (): ClientDetails =>
  ({
    client: {
      registryCompanyTypeCode: "BRT",
      corpRegnNmbr: "88888888",
      clientNumber: "4444",
      clientName: "Scott",
      birthdate: "1962-08-17T00:00",
      clientAcronym: "DMPC",
      clientTypeCode: "C",
      clientTypeDesc: "Company",
      goodStandingInd: "Y",
      clientStatusCode: "ACT",
      clientStatusDesc: "Active",
      clientComment: "",
      wcbFirmNumber: "123456",
      clientIdTypeCode: "BCDL",
      clientIdTypeDesc: "British Columbia Drivers Licence",
      clientIdentification: "64242646",
    },
    doingBusinessAs: "Dunder Mifflin Paper Company",
  }) as ClientDetails;

const mountComponent = () =>
  mount(SummaryView, {
    props: { data: getData(), userRoles: ["CLIENT_VIEWER"] },
  });

describe("SummaryView.vue BC Registries states", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchError.value = {};
    (useFetchTo as unknown as ReturnType<typeof vi.fn>).mockImplementation(fetchReturn);
  });

  it("shows the down notice and hides the standing row on a 502", async () => {
    const wrapper = mountComponent();

    fetchError.value = { response: { status: 502 }, code: "ERR_BAD_RESPONSE" };
    await nextTick();

    expect(wrapper.find("#bcRegistryDownNotification").exists()).toBe(true);
    expect(wrapper.find("#goodStanding").exists()).toBe(false);
  });

  it("shows the standing row and no down notice when the fetch succeeds", async () => {
    const wrapper = mountComponent();

    await nextTick();

    expect(wrapper.find("#bcRegistryDownNotification").exists()).toBe(false);
    const standingRow = wrapper.find("#goodStanding");
    expect(standingRow.exists()).toBe(true);
    expect(standingRow.text()).toContain("Good standing");
  });

  it("does not show the down notice for an unrelated 409 error", async () => {
    const wrapper = mountComponent();

    fetchError.value = { response: { status: 409 }, code: "ERR_BAD_REQUEST" };
    await nextTick();

    expect(wrapper.find("#bcRegistryDownNotification").exists()).toBe(false);
    expect(wrapper.find("#goodStanding").exists()).toBe(true);
  });
});
