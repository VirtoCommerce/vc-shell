import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { effectScope } from "vue";
import { flushPromises } from "@vue/test-utils";

const api = vi.hoisted(() => ({ requestTwoFactorCode: vi.fn(), verifyTwoFactorCode: vi.fn() }));
vi.mock("@shell/auth/sign-in/twoFactorSignIn", () => api);

import { useTwoFactorStep } from "./useTwoFactorStep";

const challenge = (token: string, seconds = 30) => ({
  ok: true,
  challenge: {
    twoFactorToken: token,
    provider: "Email",
    destination: "j•••h@acme.com",
    resendSecondsRemaining: seconds,
  },
});

function setup() {
  const scope = effectScope();
  const step = scope.run(() => useTwoFactorStep())!;
  return { step, scope };
}

beforeEach(() => {
  vi.useFakeTimers();
  api.requestTwoFactorCode.mockReset().mockResolvedValue(challenge("tk1"));
  api.verifyTwoFactorCode.mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useTwoFactorStep", () => {
  it("begin shows the step with the masked destination and starts the countdown", async () => {
    const { step } = setup();

    const error = await step.begin("seller@vc.com", "secret");

    expect(error).toBeUndefined();
    expect(api.requestTwoFactorCode).toHaveBeenCalledWith("seller@vc.com", "secret");
    expect(step.active.value).toBe(true);
    expect(step.destination.value).toBe("j•••h@acme.com");
    expect(step.resendSecondsLeft.value).toBe(30);
    vi.advanceTimersByTime(10_000);
    expect(step.resendSecondsLeft.value).toBe(20);
  });

  it("begin returns the error and stays inactive when the code can't be sent", async () => {
    api.requestTwoFactorCode.mockResolvedValueOnce({ ok: false, code: "mfa_provider_not_available", status: 400 });
    const { step } = setup();

    const error = await step.begin("u", "p");

    expect(error).toEqual({ code: "mfa_provider_not_available", status: 400 });
    expect(step.active.value).toBe(false);
  });

  it("resend is ignored while the countdown runs", async () => {
    const { step } = setup();
    await step.begin("u", "p");

    await step.resend();

    expect(api.requestTwoFactorCode).toHaveBeenCalledTimes(1);
  });

  it("resend after the countdown replaces the token and reports the code as resent", async () => {
    const { step } = setup();
    await step.begin("u", "p");
    vi.advanceTimersByTime(30_000);
    api.requestTwoFactorCode.mockResolvedValueOnce(challenge("tk2"));

    await step.resend();
    await step.verify("123456");

    expect(api.requestTwoFactorCode).toHaveBeenLastCalledWith("u", "p");
    expect(step.resendSecondsLeft.value).toBe(30);
    expect(api.verifyTwoFactorCode).toHaveBeenCalledWith("tk2", "123456");
  });

  it("reports the code as resent only after a successful resend", async () => {
    const { step } = setup();
    await step.begin("u", "p");
    expect(step.codeResent.value).toBe(false);
    vi.advanceTimersByTime(30_000);

    await step.resend();

    expect(step.codeResent.value).toBe(true);
  });

  it("verify sends the current token and the code", async () => {
    const { step } = setup();
    await step.begin("u", "p");

    const ok = await step.verify("123456");

    expect(ok).toBe(true);
    expect(api.verifyTwoFactorCode).toHaveBeenCalledWith("tk1", "123456");
  });

  it("invalid_code keeps the step usable", async () => {
    api.verifyTwoFactorCode.mockResolvedValueOnce({ ok: false, code: "invalid_code", status: 400 });
    const { step } = setup();
    await step.begin("u", "p");

    const ok = await step.verify("000000");

    expect(ok).toBe(false);
    expect(step.error.value).toEqual({ code: "invalid_code", status: 400 });
    expect(step.isFinal.value).toBe(false);
    expect(step.active.value).toBe(true);
  });

  it("any other error is final", async () => {
    api.verifyTwoFactorCode.mockResolvedValueOnce({ ok: false, code: "code_attempts_exceeded", status: 400 });
    const { step } = setup();
    await step.begin("u", "p");

    await step.verify("000000");
    await step.verify("111111");

    expect(step.isFinal.value).toBe(true);
    expect(api.verifyTwoFactorCode).toHaveBeenCalledTimes(1);
  });

  it("verify is ignored while a verification is in flight", async () => {
    let resolve!: (value: { ok: true }) => void;
    api.verifyTwoFactorCode.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const { step } = setup();
    await step.begin("u", "p");

    const first = step.verify("123456");
    expect(step.verifying.value).toBe(true);
    const second = await step.verify("123456");
    resolve({ ok: true });

    expect(second).toBe(false);
    expect(await first).toBe(true);
    expect(api.verifyTwoFactorCode).toHaveBeenCalledTimes(1);
  });

  it("verify resets verifying after a thrown request", async () => {
    api.verifyTwoFactorCode.mockRejectedValueOnce(new Error("boom"));
    const { step } = setup();
    await step.begin("u", "p");

    const ok = await step.verify("123456");

    expect(ok).toBe(false);
    expect(step.verifying.value).toBe(false);
    expect(step.error.value).toEqual({});
    // a failed request is not a wrong code: the same code can be sent again
    expect(step.isFinal.value).toBe(false);
  });

  it("drops a verification that finishes after Back", async () => {
    let resolve!: (value: { ok: true }) => void;
    api.verifyTwoFactorCode.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const { step } = setup();
    await step.begin("u", "p");

    const pending = step.verify("123456");
    step.cancel();
    resolve({ ok: true });

    expect(await pending).toBe(false);
    expect(step.verifying.value).toBe(false);
  });

  it("keeps a late failure of the previous step out of the new one", async () => {
    let resolve!: (value: { ok: false; code: string; status: number }) => void;
    api.verifyTwoFactorCode.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const { step } = setup();
    await step.begin("a", "pa");
    const pending = step.verify("123456");

    step.cancel();
    await step.begin("b", "pb");
    resolve({ ok: false, code: "invalid_code", status: 400 });
    await pending;

    expect(step.error.value).toBeUndefined();
    expect(step.active.value).toBe(true);
  });

  it("cancel clears challenge and credentials", async () => {
    const { step } = setup();
    await step.begin("first", "pw1");

    step.cancel();

    expect(step.active.value).toBe(false);
    expect(step.destination.value).toBeUndefined();
    expect(await step.verify("123456")).toBe(false);
    expect(api.verifyTwoFactorCode).not.toHaveBeenCalled();
    await step.resend();
    expect(api.requestTwoFactorCode).toHaveBeenCalledTimes(1);

    await step.begin("other", "pw2");
    expect(api.requestTwoFactorCode).toHaveBeenLastCalledWith("other", "pw2");
  });

  it("forgets the credentials after a successful code", async () => {
    const { step } = setup();
    await step.begin("u", "p");
    await step.verify("123456");
    vi.advanceTimersByTime(30_000);

    await step.resend();

    // the step stays on screen while the page leaves, but can't be used again
    expect(api.requestTwoFactorCode).toHaveBeenCalledTimes(1);
    expect(await step.verify("123456")).toBe(false);
    expect(api.verifyTwoFactorCode).toHaveBeenCalledTimes(1);
  });

  it("stops the countdown timer when the scope is disposed", async () => {
    const { step, scope } = setup();
    await step.begin("u", "p");
    expect(vi.getTimerCount()).toBe(1);

    scope.stop();
    await flushPromises();

    expect(vi.getTimerCount()).toBe(0);
  });
});
