import { describe, it, expect, vi, beforeEach } from "vitest";
import { defineComponent, h, ref } from "vue";
import { mount } from "@vue/test-utils";
import { expectNoVueWarnings } from "@framework/test-helpers";

// --- Stable mock function references ---
// These live at module scope so the SecurityClient mock factory can close over them.
// Each test configures getCurrentUser behavior via mockImplementationOnce / mockResolvedValueOnce.
const mockGetCurrentUser = vi.fn();
const mockLogin = vi.fn();
const mockPerformanceMark = vi.fn();

import { createMockExternalProvider } from "@framework/test-mock-factories";

const mockExternalProvider = createMockExternalProvider({ storage: ref({}) });
vi.mock("@core/composables/useExternalProvider", () => ({
  useExternalProvider: () => mockExternalProvider,
}));

// These are invoked with `new`, so the implementations must be plain functions:
// vitest 4 construct-calls the implementation directly, and an arrow function is
// not constructible ("... is not a constructor"). A normal function that returns
// an object yields that object from `new`.
vi.mock("@core/api/platform", () => ({
  SecurityClient: vi.fn(function () {
    return {
      getCurrentUser: mockGetCurrentUser,
      login: mockLogin,
      logout: vi.fn(),
      validatePasswordResetToken: vi.fn(),
      validatePassword: vi.fn(),
      resetPasswordByToken: vi.fn(),
      requestPasswordReset: vi.fn(),
      changeCurrentUserPassword: vi.fn(),
      getLoginTypes: vi.fn(),
    };
  }),
  LoginRequest: vi.fn(function (args: unknown) {
    return args;
  }),
  ExternalSignInClient: vi.fn(function () {
    return { getExternalLoginProviders: vi.fn() };
  }),
}));

// Import after mocks are registered
import { _createInternalUserLogic, isAuthenticationFailure, useUser } from "./index";

// Use a single store reference accessible across tests for localStorage mock
let localStorageStore: Record<string, string> = {};

beforeEach(() => {
  // Reset only the mock functions' call history and implementation queues.
  // Do NOT call vi.restoreAllMocks() — it also restores vi.mock()-created mocks
  // (including SecurityClient), breaking them for subsequent tests.
  mockGetCurrentUser.mockReset();
  mockLogin.mockReset();
  mockPerformanceMark.mockReset();

  // Fresh localStorage per test
  localStorageStore = {};
  vi.spyOn(Storage.prototype, "getItem").mockImplementation((key) => localStorageStore[key] ?? null);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation((key, value) => {
    localStorageStore[key] = value;
  });
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation((key) => {
    delete localStorageStore[key];
  });

  // Stub performance.mark globally (jsdom exposes performance.mark natively,
  // but we want to spy on it to verify it's called with the right marks)
  vi.stubGlobal("performance", { mark: mockPerformanceMark });
});

// NOTE: No afterEach with vi.restoreAllMocks() — this would restore SecurityClient
// mock and break subsequent tests. Each beforeEach resets what it needs.

describe("loadUser() - parallelization", () => {
  it("Test 1: getCurrentUser() starts immediately when loadUser() is called", async () => {
    let getCurrentUserStarted = false;
    let resolveCurrentUser!: (value: any) => void;

    mockGetCurrentUser.mockImplementationOnce(
      () =>
        new Promise<any>((resolve) => {
          getCurrentUserStarted = true;
          resolveCurrentUser = resolve;
        }),
    );

    const logic = _createInternalUserLogic();
    const loadUserPromise = logic.loadUser();

    // After one microtask, getCurrentUser should already have been called
    await Promise.resolve();
    expect(getCurrentUserStarted).toBe(true);
    expect(mockGetCurrentUser).toHaveBeenCalledTimes(1);

    // Resolve to let loadUser complete
    resolveCurrentUser({ userName: "concurrent@vc.com", isAdministrator: false });
    await loadUserPromise;
  });

  it("Test 2: loadUser() returns the UserDetail from getCurrentUser()", async () => {
    const expectedUser = { userName: "admin@vc.com", isAdministrator: true };
    mockGetCurrentUser.mockResolvedValueOnce(expectedUser);

    const logic = _createInternalUserLogic();
    const result = await logic.loadUser();

    expect(result.userName).toBe("admin@vc.com");
    expect(result.isAdministrator).toBe(true);
  });

  it("Test 3: loadUser() sets user.value to the getCurrentUser() result", async () => {
    const expectedUser = { userName: "user@vc.com", isAdministrator: false };
    mockGetCurrentUser.mockResolvedValueOnce(expectedUser);

    const logic = _createInternalUserLogic();
    await logic.loadUser();

    // loadUser sets user.value to the getCurrentUser() result; logic.user exposes it as a computed
    expect(logic.user.value?.userName).toBe("user@vc.com");
    expect(logic.user.value?.isAdministrator).toBe(false);
  });

  it("Test 4: loadUser() catches errors from getCurrentUser() and does not throw", async () => {
    mockGetCurrentUser.mockRejectedValueOnce(apiError(401));

    const logic = _createInternalUserLogic();

    // Should not throw — error is caught internally and logged
    await expect(logic.loadUser()).resolves.not.toThrow();
  });

  it("Test 5: loadUser() resets loading to false in finally block — even after error", async () => {
    mockGetCurrentUser.mockRejectedValueOnce(apiError(401));

    const logic = _createInternalUserLogic();
    await logic.loadUser();

    expect(logic.loading.value).toBe(false);
  });

  it("emits vc:auth-start and vc:auth-done performance marks in correct order", async () => {
    const expectedUser = { userName: "perf@vc.com", isAdministrator: false };
    mockGetCurrentUser.mockResolvedValueOnce(expectedUser);

    const logic = _createInternalUserLogic();
    await logic.loadUser();

    expect(mockPerformanceMark).toHaveBeenCalledWith("vc:auth-start");
    expect(mockPerformanceMark).toHaveBeenCalledWith("vc:auth-done");

    // auth-start must come before auth-done
    const calls = mockPerformanceMark.mock.calls.map((c: string[]) => c[0]);
    const startIdx = calls.indexOf("vc:auth-start");
    const doneIdx = calls.indexOf("vc:auth-done");
    expect(startIdx).toBeGreaterThanOrEqual(0);
    expect(doneIdx).toBeGreaterThanOrEqual(0);
    expect(startIdx).toBeLessThan(doneIdx);
  });
});

/** An error shaped like the API client's `ApiException`: the status is what `loadUser` reads. */
function apiError(status: number): Error & { status: number } {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

// ── authState (VM-1829) ──────────────────────────────────────────────────────
// The router guard sends only an `anonymous` session to Login. These pin that a failed load which
// says nothing about the session (a 5xx, a dropped connection) never becomes `anonymous`.

describe("authState", () => {
  it("is unknown before the platform has answered", () => {
    const logic = _createInternalUserLogic();
    expect(logic.authState.value).toBe("unknown");
  });

  it("is authenticated once currentuser returns a user", async () => {
    mockGetCurrentUser.mockResolvedValueOnce({ userName: "seller@vc.com", isAdministrator: false });

    const logic = _createInternalUserLogic();
    await logic.loadUser();

    expect(logic.authState.value).toBe("authenticated");
  });

  it("is anonymous when currentuser answers with no user (the endpoint allows anonymous calls)", async () => {
    mockGetCurrentUser.mockResolvedValueOnce({});

    const logic = _createInternalUserLogic();
    await logic.loadUser();

    expect(logic.authState.value).toBe("anonymous");
  });

  it.each([401, 403])("is anonymous when currentuser answers %i", async (status) => {
    mockGetCurrentUser.mockRejectedValueOnce(apiError(status));

    const logic = _createInternalUserLogic();
    await logic.loadUser();

    expect(logic.authState.value).toBe("anonymous");
  });

  it.each([
    ["a 500", apiError(500)],
    ["a 503", apiError(503)],
    ["a dropped connection", new TypeError("Failed to fetch")],
  ])("stays unknown after %s — the failure says nothing about the session", async (_label, error) => {
    mockGetCurrentUser.mockRejectedValueOnce(error);

    const logic = _createInternalUserLogic();
    await logic.loadUser();

    expect(logic.authState.value).toBe("unknown");
    expect(mockGetCurrentUser).toHaveBeenCalledTimes(1);
  });

  it("keeps a signed-in session when a later reload fails with a 5xx", async () => {
    mockGetCurrentUser
      .mockResolvedValueOnce({ userName: "seller@vc.com", isAdministrator: false })
      .mockRejectedValueOnce(apiError(500));

    const logic = _createInternalUserLogic();
    await logic.loadUser();
    await logic.loadUser();

    expect(logic.authState.value).toBe("authenticated");
    expect(logic.user.value?.userName).toBe("seller@vc.com");
  });

  it("becomes anonymous after a sign-out", async () => {
    mockGetCurrentUser.mockResolvedValueOnce({ userName: "seller@vc.com", isAdministrator: false });

    const logic = _createInternalUserLogic();
    await logic.loadUser();
    await logic.signOut();

    expect(logic.authState.value).toBe("anonymous");
  });
});

describe("isAuthenticationFailure()", () => {
  it.each([401, 403])("treats status %i as the platform's 'not signed in'", (status) => {
    expect(isAuthenticationFailure(apiError(status))).toBe(true);
  });

  it.each([400, 404, 408, 429, 500, 503])("does not treat status %i as one", (status) => {
    expect(isAuthenticationFailure(apiError(status))).toBe(false);
  });

  it("does not treat an error with no status (a dropped connection) as one", () => {
    expect(isAuthenticationFailure(new TypeError("Failed to fetch"))).toBe(false);
  });
});

// ── signIn() - Remember me ───────────────────────────────────────────────────

describe("signIn() - rememberMe", () => {
  it("sends rememberMe: false to the platform login by default", async () => {
    // A failed login returns before the token and user requests, so only the login call matters.
    mockLogin.mockResolvedValueOnce({ succeeded: false });

    const logic = _createInternalUserLogic();
    await logic.signIn("seller@vc.com", "secret");

    expect(mockLogin).toHaveBeenCalledWith(expect.objectContaining({ userName: "seller@vc.com", rememberMe: false }));
  });

  it("sends rememberMe: true when asked to remember the user", async () => {
    mockLogin.mockResolvedValueOnce({ succeeded: false });

    const logic = _createInternalUserLogic();
    await logic.signIn("seller@vc.com", "secret", true);

    expect(mockLogin).toHaveBeenCalledWith(expect.objectContaining({ userName: "seller@vc.com", rememberMe: true }));
  });
});

// ── cleanup ────────────────────────────────────────────────────────────────────

describe("cleanup", () => {
  it("unmount() produces no Vue warnings", async () => {
    mockGetCurrentUser.mockResolvedValue({ userName: "cleanup@vc.com", isAdministrator: false });

    await expectNoVueWarnings(async () => {
      // Restore a minimal performance stub that includes .now() so Vue's internal
      // startMeasure() works. The beforeEach stubs performance with { mark } only.
      vi.stubGlobal("performance", { mark: mockPerformanceMark, now: () => Date.now() });

      // _createInternalUserLogic is pure function-level (no lifecycle hooks).
      // A plain component mount/unmount exercises the Vue lifecycle without
      // triggering any outstanding async work from the user logic.
      const Comp = defineComponent({
        setup() {
          return () => h("div");
        },
      });
      const wrapper = mount(Comp);
      await wrapper.vm.$nextTick();
      wrapper.unmount();
    });
  });
});

// ── hasAccessToken ─────────────────────────────────────────────────────────────

describe("signIn() - previous session's token", () => {
  const stored = (token: string) =>
    JSON.stringify({ access_token: token, token, refresh_token: null, expires_at: null });

  it("clears the stored token before the cookie login", async () => {
    localStorageStore["vc_auth_data"] = stored("old");
    mockLogin.mockImplementationOnce(async () => {
      // the old token must already be gone when the platform is asked
      expect(localStorageStore["vc_auth_data"]).toBeUndefined();
      return { succeeded: false, requiresTwoFactor: true };
    });

    const logic = _createInternalUserLogic();
    await logic.signIn("u", "p");

    expect(mockLogin).toHaveBeenCalledTimes(1);
    expect(localStorageStore["vc_auth_data"]).toBeUndefined();
    expect(await logic.getAccessToken()).toBeNull();
  });
});

// ── stored token belongs to one user ─────────────────────────────────────────

describe("getAccessToken() - token of another session", () => {
  const stored = (token: string, userName?: string) =>
    JSON.stringify({ access_token: token, token, refresh_token: null, expires_at: null, userName });

  it("drops a token stored for another user", async () => {
    localStorageStore["vc_auth_data"] = stored("a-token", "user-a");
    mockGetCurrentUser.mockResolvedValueOnce({ userName: "user-b" });
    const logic = _createInternalUserLogic();
    await logic.loadUser();

    expect(await logic.getAccessToken()).toBeNull();
    expect(localStorageStore["vc_auth_data"]).toBeUndefined();
  });

  it("keeps the token of the signed-in user", async () => {
    localStorageStore["vc_auth_data"] = stored("b-token", "user-b");
    mockGetCurrentUser.mockResolvedValueOnce({ userName: "user-b" });
    const logic = _createInternalUserLogic();
    await logic.loadUser();

    expect(await logic.getAccessToken()).toBe("b-token");
  });

  it("keeps a token stored before tokens named their user", async () => {
    localStorageStore["vc_auth_data"] = stored("legacy");
    mockGetCurrentUser.mockResolvedValueOnce({ userName: "user-b" });
    const logic = _createInternalUserLogic();
    await logic.loadUser();

    expect(await logic.getAccessToken()).toBe("legacy");
  });

  it("loadUser clears a stored token when the platform says nobody is signed in", async () => {
    localStorageStore["vc_auth_data"] = stored("a-token", "user-a");
    mockGetCurrentUser.mockResolvedValueOnce({});
    const logic = _createInternalUserLogic();

    await logic.loadUser();

    expect(localStorageStore["vc_auth_data"]).toBeUndefined();
    expect(await logic.getAccessToken()).toBeNull();
  });

  it("signIn stores the token with the user it was issued to", async () => {
    mockLogin.mockResolvedValueOnce({ succeeded: true });
    mockGetCurrentUser.mockResolvedValueOnce({ userName: "seller@vc.com" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ access_token: "new", expires_in: 3600 }), { status: 200 })),
    );

    const logic = _createInternalUserLogic();
    await logic.signIn("seller@vc.com", "secret");

    expect(JSON.parse(localStorageStore["vc_auth_data"]).userName).toBe("seller@vc.com");
    vi.unstubAllGlobals();
  });
});

// ── hasAccessToken ─────────────────────────────────────────────────────────────

describe("hasAccessToken", () => {
  const stored = (token: string, userName?: string) =>
    JSON.stringify({ access_token: token, token, refresh_token: null, expires_at: null, userName });

  it("is true right away when a token is stored, without a request", () => {
    localStorageStore["vc_auth_data"] = stored("t", "user-a");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    expect(_createInternalUserLogic().hasAccessToken.value).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("is false without a stored token", () => {
    expect(_createInternalUserLogic().hasAccessToken.value).toBe(false);
  });

  it("turns false when a sign-in clears the previous session's token", async () => {
    localStorageStore["vc_auth_data"] = stored("old", "user-a");
    mockLogin.mockResolvedValueOnce({ succeeded: false, requiresTwoFactor: true });
    const logic = _createInternalUserLogic();

    await logic.signIn("u", "p");

    expect(logic.hasAccessToken.value).toBe(false);
  });

  it("is false for a token stored for another user", async () => {
    localStorageStore["vc_auth_data"] = stored("a-token", "user-a");
    mockGetCurrentUser.mockResolvedValueOnce({ userName: "user-b" });
    const logic = _createInternalUserLogic();

    await logic.loadUser();

    expect(logic.hasAccessToken.value).toBe(false);
  });

  it("turns false on sign-out", async () => {
    localStorageStore["vc_auth_data"] = stored("t", "user-a");
    const logic = _createInternalUserLogic();

    await logic.signOut();

    expect(logic.hasAccessToken.value).toBe(false);
  });

  it("is part of useUser()", () => {
    // mounting needs performance.now(); beforeEach stubs performance with mark() only
    vi.stubGlobal("performance", { mark: mockPerformanceMark, now: () => Date.now() });
    const Comp = defineComponent({
      setup() {
        expect(useUser().hasAccessToken.value).toBe(false);
        return () => h("div");
      },
    });
    mount(Comp).unmount();
  });
});
