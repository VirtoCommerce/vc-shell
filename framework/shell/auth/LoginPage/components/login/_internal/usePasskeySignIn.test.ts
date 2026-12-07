import { describe, it, expect, vi, beforeEach } from "vitest";
import { usePasskeySignIn } from "./usePasskeySignIn";

const api = vi.hoisted(() => ({
  isPasskeySupported: vi.fn(),
  isPasskeyOffered: vi.fn(),
  signInWithPasskey: vi.fn(),
}));

vi.mock("@shell/auth/sign-in/passkeys", () => api);

describe("usePasskeySignIn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.isPasskeySupported.mockReturnValue(true);
    api.isPasskeyOffered.mockResolvedValue(true);
    api.signInWithPasskey.mockResolvedValue({ ok: true });
  });

  it("is available when the platform offers passkeys and the browser can use them", async () => {
    const passkey = usePasskeySignIn();
    expect(passkey.available.value).toBe(false);
    await passkey.load();
    expect(passkey.available.value).toBe(true);
  });

  it("isn't available when the platform doesn't offer passkeys", async () => {
    api.isPasskeyOffered.mockResolvedValue(false);
    const passkey = usePasskeySignIn();
    await passkey.load();
    expect(passkey.available.value).toBe(false);
  });

  it("doesn't ask the platform in a browser without passkeys", async () => {
    api.isPasskeySupported.mockReturnValue(false);
    const passkey = usePasskeySignIn();
    await passkey.load();
    expect(passkey.available.value).toBe(false);
    expect(api.isPasskeyOffered).not.toHaveBeenCalled();
  });

  it("resolves true after a sign-in and is busy meanwhile", async () => {
    let finish!: (value: unknown) => void;
    api.signInWithPasskey.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const passkey = usePasskeySignIn();
    const result = passkey.signIn();
    expect(passkey.busy.value).toBe(true);
    // a second click while the browser's prompt is open asks nothing
    expect(await passkey.signIn()).toBeUndefined();
    finish({ ok: true });
    expect(await result).toBe(true);
    expect(passkey.busy.value).toBe(false);
    expect(api.signInWithPasskey).toHaveBeenCalledTimes(1);
  });

  it("resolves undefined when the user cancelled", async () => {
    api.signInWithPasskey.mockResolvedValue({ ok: false, cancelled: true });
    expect(await usePasskeySignIn().signIn()).toBeUndefined();
  });

  it("resolves the error", async () => {
    api.signInWithPasskey.mockResolvedValue({ ok: false, code: "login_failed", status: 400 });
    expect(await usePasskeySignIn().signIn()).toEqual({ code: "login_failed", status: 400 });
  });
});
