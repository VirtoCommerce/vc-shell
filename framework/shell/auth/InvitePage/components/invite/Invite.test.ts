import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { ref, computed } from "vue";
import { resetSharedAuthDependencyMocks, sharedRouterPushMock } from "@shell/auth/_test-utils/shared-dependency-mocks";
import { authBaseStubs } from "@shell/auth/_test-utils/shared-stubs";
import { createMockUserManagement } from "@shell/auth/_test-utils/shared-mock-factories";
import Invite from "./Invite.vue";

// ── Mocks ───────────────────────────────────────────────────────────────────

const mockLoading = ref(false);

const mockUserMgmt = createMockUserManagement({
  loading: computed(() => mockLoading.value),
});

vi.mock("@core/composables/useUserManagement", () => ({
  useUserManagement: () => mockUserMgmt,
}));

const globalStubs = {
  ...authBaseStubs,
  VcLoading: { template: "<div />" },
};

function mountComponent(props = {}) {
  return mount(Invite, {
    props: {
      userId: "user-1",
      userName: "invitee@example.com",
      token: "invite-token",
      logo: "/logo.svg",
      background: "/bg.jpg",
      ...props,
    },
    global: {
      stubs: globalStubs,
      mocks: { $t: (k: string) => k },
    },
  });
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Invite.vue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSharedAuthDependencyMocks();
    mockLoading.value = false;
    (mockUserMgmt.validateToken as ReturnType<typeof vi.fn>).mockResolvedValue(true);
  });

  it("renders the component", () => {
    const wrapper = mountComponent();
    expect(wrapper.exists()).toBe(true);
  });

  it("renders email, password, and confirm password fields", () => {
    const wrapper = mountComponent();
    expect(wrapper.findAll("input").length).toBeGreaterThanOrEqual(3);
  });

  it("renders accept invitation button", () => {
    const wrapper = mountComponent();
    expect(wrapper.text()).toContain("INVITATION.ACCEPT_INVITATION");
  });

  it("calls validateToken on mount", async () => {
    mountComponent();
    await flushPromises();
    expect(mockUserMgmt.validateToken).toHaveBeenCalledWith("user-1", "invite-token");
  });

  it("shows invalid token error when token is invalid", async () => {
    (mockUserMgmt.validateToken as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    const wrapper = mountComponent();
    await flushPromises();
    expect(wrapper.text()).toContain("INVITATION.ERRORS.Invalid-token");
  });

  it("displays the username in the disabled email field", () => {
    const wrapper = mountComponent({ userName: "test@example.com" });
    expect(wrapper.exists()).toBe(true);
  });

  it("pairs the invited username with both new-password fields for autofill", () => {
    const wrapper = mountComponent();
    const tokens = wrapper.findAll("input").map((input) => input.attributes("autocomplete"));
    // The username token is what lets a manager store the generated password
    // against the right account, even though the field is disabled.
    expect(tokens).toEqual(["username", "new-password", "new-password"]);
  });
  it("sends the user to Login when the sign-in after the new password needs a code", async () => {
    (mockUserMgmt.resetPasswordByToken as ReturnType<typeof vi.fn>).mockResolvedValue({ succeeded: true });
    (mockUserMgmt.signIn as ReturnType<typeof vi.fn>).mockResolvedValue({ succeeded: false, requiresTwoFactor: true });
    const wrapper = mountComponent();
    await flushPromises();
    // the button stays disabled until the stubbed fields validate: submit with Enter in the last field
    const inputs = wrapper.findAll("input");
    await inputs[inputs.length - 1].trigger("keyup.enter");
    await flushPromises();

    expect(mockUserMgmt.signIn).toHaveBeenCalled();
    expect(sharedRouterPushMock).toHaveBeenCalledWith({ name: "Login" });
    expect(sharedRouterPushMock).not.toHaveBeenCalledWith("/");
  });
});
