import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { ref, computed } from "vue";
import { resetSharedAuthDependencyMocks, sharedRouterPushMock } from "@shell/auth/_test-utils/shared-dependency-mocks";
import { authBaseStubs } from "@shell/auth/_test-utils/shared-stubs";
import { createMockUserManagement, createMockExternalProvider } from "@shell/auth/_test-utils/shared-mock-factories";
import Login from "./Login.vue";

// ── Mocks ───────────────────────────────────────────────────────────────────

const mockLoading = ref(false);
const mockUser = ref<{ passwordExpired: boolean } | undefined>({ passwordExpired: false });

const mockUserMgmt = createMockUserManagement({
  loading: computed(() => mockLoading.value),
  user: computed(() => mockUser.value),
});

vi.mock("@core/composables/useUserManagement", () => ({
  useUserManagement: () => mockUserMgmt,
}));

const mockExternalProvider = createMockExternalProvider();

vi.mock("@shell/auth/sign-in/useExternalProvider", () => ({
  useExternalProvider: () => mockExternalProvider,
}));

const twoFactor = vi.hoisted(() => ({
  state: {} as Record<string, { value: unknown }>,
  begin: vi.fn(),
  verify: vi.fn(),
  resend: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock("./_internal/useTwoFactorStep", async () => {
  const { ref, computed } = await import("vue");
  twoFactor.state = {
    active: ref(false),
    destination: ref("j•••h@acme.com"),
    error: ref(undefined),
    codeResent: ref(false),
    sending: ref(false),
    verifying: ref(false),
    resendSecondsLeft: ref(0),
  };
  return {
    useTwoFactorStep: () => ({
      ...twoFactor.state,
      isFinal: computed(() => false),
      begin: twoFactor.begin,
      verify: twoFactor.verify,
      resend: twoFactor.resend,
      cancel: twoFactor.cancel,
    }),
  };
});

const passkey = vi.hoisted(() => ({
  state: {} as Record<string, { value: unknown }>,
  load: vi.fn(),
  signIn: vi.fn(),
}));

vi.mock("./_internal/usePasskeySignIn", async () => {
  const { ref } = await import("vue");
  passkey.state = { available: ref(false), busy: ref(false) };
  return {
    usePasskeySignIn: () => ({ ...passkey.state, load: passkey.load, signIn: passkey.signIn }),
  };
});

vi.mock("@core/plugins/extension-points", () => ({
  ExtensionPoint: { name: "ExtensionPoint", template: "<div />" },
}));

const globalStubs = {
  ...authBaseStubs,
  ExternalProviders: { template: "<div />" },
  ExtensionPoint: { template: "<div />" },
  TwoFactorStep: {
    name: "TwoFactorStep",
    props: [
      "destination",
      "error",
      "isFinal",
      "codeResent",
      "rememberMeIgnored",
      "resendSecondsLeft",
      "sending",
      "verifying",
    ],
    emits: ["verify", "resend", "back"],
    template: "<div class='two-factor-step-stub' />",
  },
};

function mountLogin(props = {}) {
  return mount(Login, {
    props,
    global: {
      stubs: globalStubs,
      mocks: { $t: (k: string) => k },
    },
  });
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Login.vue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSharedAuthDependencyMocks();
    mockLoading.value = false;
    mockUser.value = { passwordExpired: false };
    sessionStorage.removeItem("redirectAfterLogin");
    (mockUserMgmt.signIn as ReturnType<typeof vi.fn>).mockResolvedValue({ succeeded: true });
    // the factory runs once Login.vue imports the composable
    if (twoFactor.state.active) twoFactor.state.active.value = false;
    twoFactor.begin.mockImplementation(async () => {
      twoFactor.state.active.value = true;
      return undefined;
    });
    twoFactor.verify.mockResolvedValue(true);
    if (passkey.state.available) passkey.state.available.value = false;
    passkey.signIn.mockResolvedValue(true);
    twoFactor.cancel.mockImplementation(() => {
      if (twoFactor.state.active) twoFactor.state.active.value = false;
    });
  });

  it("renders the component", () => {
    const wrapper = mountLogin();
    expect(wrapper.exists()).toBe(true);
  });

  it("renders login form fields", () => {
    const wrapper = mountLogin();
    expect(wrapper.findAll("input").length).toBeGreaterThanOrEqual(2);
  });

  it("renders login and forgot-password buttons", () => {
    const wrapper = mountLogin();
    const text = wrapper.text();
    expect(text).toContain("LOGIN.BUTTON");
    expect(text).toContain("LOGIN.FORGOT_PASSWORD_BUTTON");
  });

  it("does not show error hint when signInResult.succeeded is true", () => {
    const wrapper = mountLogin();
    // The VcHint for errors has v-if="!signInResult.succeeded"
    // Since default is succeeded=true, no error hint should render
    const hints = wrapper.findAll("span");
    const errorHints = hints.filter((h) => h.text().includes("Authentication error"));
    expect(errorHints.length).toBe(0);
  });

  it("hides form when ssoOnly prop is true", () => {
    const wrapper = mountLogin({ ssoOnly: true });
    expect(wrapper.text()).not.toContain("LOGIN.BUTTON");
  });

  it("passes logo and background props", () => {
    const wrapper = mountLogin({
      logo: "/custom-logo.png",
      background: "/custom-bg.jpg",
    });
    expect(wrapper.exists()).toBe(true);
  });

  it("passes custom title and subtitle", () => {
    const wrapper = mountLogin({
      title: "Custom Title",
      subtitle: "Custom Subtitle",
    });
    expect(wrapper.exists()).toBe(true);
  });

  it("redirects to safe internal path after successful login", async () => {
    sessionStorage.setItem("redirectAfterLogin", "/orders/123");
    const wrapper = mountLogin();

    await wrapper.findAll("button")[0].trigger("click");
    await flushPromises();

    expect(sharedRouterPushMock).toHaveBeenCalledWith("/orders/123");
    expect(sessionStorage.getItem("redirectAfterLogin")).toBeNull();
  });

  it("falls back to root path for unsafe redirect after successful login", async () => {
    sessionStorage.setItem("redirectAfterLogin", "https://evil.example/phishing");
    const wrapper = mountLogin();

    await wrapper.findAll("button")[0].trigger("click");
    await flushPromises();

    expect(sharedRouterPushMock).toHaveBeenCalledWith("/");
    expect(sessionStorage.getItem("redirectAfterLogin")).toBeNull();
  });
  // ── Remember me ──────────────────────────────────────────────────────────
  // The flag is the platform cookie login's rememberMe: a persistent session cookie when set, a
  // browser-session cookie otherwise — off by default, as in the platform admin UI.

  it("renders an unchecked Remember me checkbox", () => {
    const wrapper = mountLogin();
    const checkbox = wrapper.find('[data-test-id="login-remember-me"] input[type="checkbox"]');

    expect(checkbox.exists()).toBe(true);
    expect((checkbox.element as HTMLInputElement).checked).toBe(false);
  });

  it("signs in with rememberMe false when the box is left unchecked", async () => {
    const wrapper = mountLogin();

    await wrapper.findAll("button")[0].trigger("click");
    await flushPromises();

    expect(mockUserMgmt.signIn).toHaveBeenCalledWith(expect.any(String), expect.any(String), false);
  });

  it("signs in with rememberMe true when the box is checked", async () => {
    const wrapper = mountLogin();

    await wrapper.find('[data-test-id="login-remember-me"] input[type="checkbox"]').setValue(true);
    await wrapper.findAll("button")[0].trigger("click");
    await flushPromises();

    expect(mockUserMgmt.signIn).toHaveBeenCalledWith(expect.any(String), expect.any(String), true);
  });
  // ── Sign-in code (multi-factor authentication) ──────────────────────────────

  async function signInRequiringCode(wrapper: ReturnType<typeof mountLogin>) {
    // not Once: the shared VcButton stub fires its click twice (emit + native listener)
    (mockUserMgmt.signIn as ReturnType<typeof vi.fn>).mockResolvedValue({
      succeeded: false,
      requiresTwoFactor: true,
    });
    await wrapper.findAll("button")[0].trigger("click");
    await flushPromises();
  }

  it("opens the code step when the platform asks for a second factor", async () => {
    const wrapper = mountLogin();
    await wrapper.find('[data-test-id="login-remember-me"] input[type="checkbox"]').exists();

    await signInRequiringCode(wrapper);

    expect(twoFactor.begin).toHaveBeenCalledWith(expect.any(String), expect.any(String));
    expect(wrapper.findComponent({ name: "TwoFactorStep" }).exists()).toBe(true);
    expect(wrapper.text()).not.toContain("LOGIN.FORGOT_PASSWORD_BUTTON");
    expect(sharedRouterPushMock).not.toHaveBeenCalled();
  });

  it("shows the send error on the password form", async () => {
    twoFactor.begin.mockResolvedValue({ code: "mfa_provider_not_available", status: 400 });
    const wrapper = mountLogin();

    await signInRequiringCode(wrapper);

    expect(wrapper.findComponent({ name: "TwoFactorStep" }).exists()).toBe(false);
    expect(wrapper.text()).toContain("LOGIN.MFA.ERRORS.PROVIDER_NOT_AVAILABLE");
  });

  it("finishes the sign-in after a verified code", async () => {
    sessionStorage.setItem("redirectAfterLogin", "/orders/123");
    const wrapper = mountLogin();
    await signInRequiringCode(wrapper);

    wrapper.findComponent({ name: "TwoFactorStep" }).vm.$emit("verify", "123456");
    await flushPromises();

    expect(twoFactor.verify).toHaveBeenCalledWith("123456");
    expect(mockUserMgmt.loadUser).toHaveBeenCalled();
    expect(sharedRouterPushMock).toHaveBeenCalledWith("/orders/123");
  });

  it("returns to the password form with an error when the user can't be loaded after the code", async () => {
    const wrapper = mountLogin();
    await signInRequiringCode(wrapper);
    mockUser.value = undefined;

    wrapper.findComponent({ name: "TwoFactorStep" }).vm.$emit("verify", "123456");
    await flushPromises();

    expect(mockUserMgmt.loadUser).toHaveBeenCalled();
    expect(twoFactor.cancel).toHaveBeenCalled();
    expect(sharedRouterPushMock).not.toHaveBeenCalled();
    expect(wrapper.findComponent({ name: "TwoFactorStep" }).exists()).toBe(false);
    expect(wrapper.text()).toContain("LOGIN.MFA.ERRORS.REQUEST_FAILED");
  });

  it("stays on the step when the code is rejected", async () => {
    twoFactor.verify.mockResolvedValueOnce(false);
    const wrapper = mountLogin();
    await signInRequiringCode(wrapper);

    wrapper.findComponent({ name: "TwoFactorStep" }).vm.$emit("verify", "000000");
    await flushPromises();

    expect(mockUserMgmt.loadUser).not.toHaveBeenCalled();
    expect(sharedRouterPushMock).not.toHaveBeenCalled();
  });

  it("goes to ChangePassword after the code when the password expired", async () => {
    mockUser.value = { passwordExpired: true };
    const wrapper = mountLogin();
    await signInRequiringCode(wrapper);

    wrapper.findComponent({ name: "TwoFactorStep" }).vm.$emit("verify", "123456");
    await flushPromises();

    expect(sharedRouterPushMock).toHaveBeenCalledWith({ name: "ChangePassword" });
  });

  it("back returns to the password form", async () => {
    const wrapper = mountLogin();
    await signInRequiringCode(wrapper);

    wrapper.findComponent({ name: "TwoFactorStep" }).vm.$emit("back");
    await flushPromises();

    expect(twoFactor.cancel).toHaveBeenCalled();
    expect(wrapper.findComponent({ name: "TwoFactorStep" }).exists()).toBe(false);
    expect(wrapper.text()).toContain("LOGIN.BUTTON");
  });

  it("passes rememberMeIgnored when Remember me was checked", async () => {
    const wrapper = mountLogin();
    await wrapper.find('[data-test-id="login-remember-me"] input[type="checkbox"]').setValue(true);

    await signInRequiringCode(wrapper);

    expect(wrapper.findComponent({ name: "TwoFactorStep" }).props("rememberMeIgnored")).toBe(true);
  });

  it("ignores another sign-in while the code is being requested", async () => {
    twoFactor.state.sending.value = true;
    const wrapper = mountLogin();

    await wrapper.findAll("button")[0].trigger("click");
    await flushPromises();

    expect(mockUserMgmt.signIn).not.toHaveBeenCalled();
    twoFactor.state.sending.value = false;
  });

  it("a sign-in without a second factor never touches the code step", async () => {
    const wrapper = mountLogin();

    await wrapper.findAll("button")[0].trigger("click");
    await flushPromises();

    expect(twoFactor.begin).not.toHaveBeenCalled();
  });

  describe("passkey", () => {
    const passkeyButton = (wrapper: ReturnType<typeof mountLogin>) =>
      wrapper.findAll("button").find((b) => b.text() === "LOGIN.PASSKEY.SIGN_IN");

    it("loads whether the platform offers passkeys", () => {
      mountLogin();
      expect(passkey.load).toHaveBeenCalled();
    });

    it("has no button when passkeys aren't available", () => {
      const wrapper = mountLogin();
      expect(passkeyButton(wrapper)).toBeUndefined();
    });

    it("shows the button when passkeys are available", async () => {
      passkey.state.available.value = true;
      const wrapper = mountLogin();
      await flushPromises();
      expect(passkeyButton(wrapper)).toBeDefined();
    });

    it("keeps an SSO-only page to its providers", async () => {
      passkey.state.available.value = true;
      const wrapper = mountLogin({ ssoOnly: true });
      await flushPromises();
      expect(passkeyButton(wrapper)).toBeUndefined();
    });

    it("loads the user and leaves the page after a passkey sign-in", async () => {
      passkey.state.available.value = true;
      const wrapper = mountLogin();
      await flushPromises();
      await passkeyButton(wrapper)!.trigger("click");
      await flushPromises();
      expect(mockUserMgmt.loadUser).toHaveBeenCalled();
      expect(sharedRouterPushMock).toHaveBeenCalledWith("/");
    });

    it("says nothing when the user closes the browser's prompt", async () => {
      passkey.state.available.value = true;
      passkey.signIn.mockResolvedValue(undefined);
      const wrapper = mountLogin();
      await flushPromises();
      await passkeyButton(wrapper)!.trigger("click");
      await flushPromises();
      expect(mockUserMgmt.loadUser).not.toHaveBeenCalled();
      expect(sharedRouterPushMock).not.toHaveBeenCalled();
      expect(wrapper.text()).not.toContain("LOGIN.PASSKEY.ERRORS");
    });

    it("says when the platform doesn't know the passkey", async () => {
      passkey.state.available.value = true;
      passkey.signIn.mockResolvedValue({ code: "login_failed", status: 400 });
      const wrapper = mountLogin();
      await flushPromises();
      await passkeyButton(wrapper)!.trigger("click");
      await flushPromises();
      expect(wrapper.text()).toContain("LOGIN.PASSKEY.ERRORS.NOT_RECOGNIZED");
      expect(sharedRouterPushMock).not.toHaveBeenCalled();
    });

    it("stays on the page when the user can't be loaded after the passkey", async () => {
      passkey.state.available.value = true;
      mockUser.value = undefined;
      const wrapper = mountLogin();
      await flushPromises();
      await passkeyButton(wrapper)!.trigger("click");
      await flushPromises();
      expect(sharedRouterPushMock).not.toHaveBeenCalled();
      expect(wrapper.text()).toContain("LOGIN.MFA.ERRORS.REQUEST_FAILED");
    });
  });
});
