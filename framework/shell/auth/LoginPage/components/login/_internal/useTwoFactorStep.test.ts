import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { effectScope } from "vue";
import { flushPromises } from "@vue/test-utils";

const api = vi.hoisted(() => ({ sendTwoFactorCode: vi.fn(), verifyTwoFactorCode: vi.fn() }));
vi.mock("@shell/auth/sign-in/twoFactorSignIn", () => api);

import { useTwoFactorStep } from "./useTwoFactorStep";

const challenge = (provider: string, seconds = 30) => ({
  ok: true,
  challenge: {
    provider,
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
  api.sendTwoFactorCode.mockReset().mockResolvedValue(challenge("Email"));
  api.verifyTwoFactorCode.mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useTwoFactorStep", () => {
  it("begin shows the step with the masked destination and starts the countdown", async () => {
    const { step } = setup();

    const error = await step.begin();

    expect(error).toBeUndefined();
    expect(api.sendTwoFactorCode).toHaveBeenCalledWith();
    expect(step.active.value).toBe(true);
    expect(step.destination.value).toBe("j•••h@acme.com");
    expect(step.resendSecondsLeft.value).toBe(30);
    vi.advanceTimersByTime(10_000);
    expect(step.resendSecondsLeft.value).toBe(20);
  });

  it("begin returns the error and stays inactive when the code can't be sent", async () => {
    api.sendTwoFactorCode.mockResolvedValueOnce({ ok: false, code: "mfa_provider_not_available", status: 400 });
    const { step } = setup();

    const error = await step.begin();

    expect(error).toEqual({ code: "mfa_provider_not_available", status: 400 });
    expect(step.active.value).toBe(false);
  });

  it("resend is ignored while the countdown runs", async () => {
    const { step } = setup();
    await step.begin();

    await step.resend();

    expect(api.sendTwoFactorCode).toHaveBeenCalledTimes(1);
  });

  it("resend after the countdown asks the same provider and verifies with the one it answered", async () => {
    const { step } = setup();
    await step.begin();
    vi.advanceTimersByTime(30_000);
    api.sendTwoFactorCode.mockResolvedValueOnce(challenge("Sms"));

    await step.resend();
    await step.verify("123456");

    expect(api.sendTwoFactorCode).toHaveBeenLastCalledWith("Email");
    expect(step.resendSecondsLeft.value).toBe(30);
    expect(api.verifyTwoFactorCode).toHaveBeenCalledWith("123456", "Sms", false);
  });

  it("reports the code as resent only after a successful resend", async () => {
    const { step } = setup();
    await step.begin();
    expect(step.codeResent.value).toBe(false);
    vi.advanceTimersByTime(30_000);

    await step.resend();

    expect(step.codeResent.value).toBe(true);
  });

  it("verify sends the code with the provider and Remember me", async () => {
    const { step } = setup();
    await step.begin(true);

    const ok = await step.verify("123456");

    expect(ok).toBe(true);
    expect(api.verifyTwoFactorCode).toHaveBeenCalledWith("123456", "Email", true);
  });

  it("invalid_code keeps the step usable", async () => {
    api.verifyTwoFactorCode.mockResolvedValueOnce({ ok: false, code: "invalid_code", status: 400 });
    const { step } = setup();
    await step.begin();

    const ok = await step.verify("000000");

    expect(ok).toBe(false);
    expect(step.error.value).toEqual({ code: "invalid_code", status: 400 });
    expect(step.isFinal.value).toBe(false);
    expect(step.active.value).toBe(true);
  });

  it("any other error is final", async () => {
    api.verifyTwoFactorCode.mockResolvedValueOnce({ ok: false, code: "code_attempts_exceeded", status: 400 });
    const { step } = setup();
    await step.begin();

    await step.verify("000000");
    await step.verify("111111");

    expect(step.isFinal.value).toBe(true);
    expect(api.verifyTwoFactorCode).toHaveBeenCalledTimes(1);
  });

  it("verify is ignored while a verification is in flight", async () => {
    let resolve!: (value: { ok: true }) => void;
    api.verifyTwoFactorCode.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const { step } = setup();
    await step.begin();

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
    await step.begin();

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
    await step.begin();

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
    await step.begin();
    const pending = step.verify("123456");

    step.cancel();
    await step.begin();
    resolve({ ok: false, code: "invalid_code", status: 400 });
    await pending;

    expect(step.error.value).toBeUndefined();
    expect(step.active.value).toBe(true);
  });

  it("cancel clears the challenge", async () => {
    const { step } = setup();
    await step.begin();

    step.cancel();

    expect(step.active.value).toBe(false);
    expect(step.destination.value).toBeUndefined();
    expect(await step.verify("123456")).toBe(false);
    expect(api.verifyTwoFactorCode).not.toHaveBeenCalled();
    await step.resend();
    expect(api.sendTwoFactorCode).toHaveBeenCalledTimes(1);

    await step.begin();
    expect(api.sendTwoFactorCode).toHaveBeenCalledTimes(2);
  });

  it("can't be used again after a successful code", async () => {
    const { step } = setup();
    await step.begin();
    await step.verify("123456");
    vi.advanceTimersByTime(30_000);

    await step.resend();

    // the step stays on screen while the page leaves, but can't be used again
    expect(api.sendTwoFactorCode).toHaveBeenCalledTimes(1);
    expect(await step.verify("123456")).toBe(false);
    expect(api.verifyTwoFactorCode).toHaveBeenCalledTimes(1);
  });

  it("resend_too_soon restarts the countdown without an error", async () => {
    const { step } = setup();
    await step.begin();
    vi.advanceTimersByTime(30_000);
    api.sendTwoFactorCode.mockResolvedValueOnce({
      ok: true,
      challenge: { provider: "Email", destination: "j•••h@acme.com", resendSecondsRemaining: 12, alreadySent: true },
    });

    await step.resend();

    expect(step.error.value).toBeUndefined();
    expect(step.codeResent.value).toBe(false);
    expect(step.resendSecondsLeft.value).toBe(12);
  });

  it("begin opens the step when a code was sent moments ago (signing in again within the interval)", async () => {
    api.sendTwoFactorCode.mockResolvedValueOnce({
      ok: true,
      challenge: { provider: "Email", destination: "j•••h@acme.com", resendSecondsRemaining: 12, alreadySent: true },
    });
    const { step } = setup();

    const error = await step.begin();

    expect(error).toBeUndefined();
    expect(step.active.value).toBe(true);
    expect(step.destination.value).toBe("j•••h@acme.com");
    expect(step.resendSecondsLeft.value).toBe(12);
    expect(step.codeResent.value).toBe(false);
    expect(await step.verify("123456")).toBe(true);
    expect(api.verifyTwoFactorCode).toHaveBeenCalledWith("123456", "Email", false);
  });

  it("stops the countdown timer when the scope is disposed", async () => {
    const { step, scope } = setup();
    await step.begin();
    expect(vi.getTimerCount()).toBe(1);

    scope.stop();
    await flushPromises();

    expect(vi.getTimerCount()).toBe(0);
  });
});
