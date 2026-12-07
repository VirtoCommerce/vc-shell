import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createPasskey,
  deleteSignInKey,
  isPasskeyOffered,
  isPasskeySupported,
  loadSignInMethods,
  loadUserSignInMethods,
  PasskeyError,
  renameSignInKey,
  resetSignInMethods,
  signInWithPasskey,
} from "./passkeys";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const fetchMock = vi.fn<typeof fetch>();
const credentialsMock = { get: vi.fn(), create: vi.fn() };
const credential = { id: "cred", toJSON: () => ({ id: "cred" }) };

function supportPasskeys() {
  vi.stubGlobal("PublicKeyCredential", {
    parseRequestOptionsFromJSON: (options: unknown) => ({ parsed: options }),
    parseCreationOptionsFromJSON: (options: unknown) => ({ parsed: options }),
  });
  Object.defineProperty(navigator, "credentials", { value: credentialsMock, configurable: true });
}

const requests = () => fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${url}`);
const body = (index: number) => JSON.parse(fetchMock.mock.calls[index][1]!.body as string);

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  credentialsMock.get.mockReset();
  credentialsMock.create.mockReset();
  resetSignInMethods();
  supportPasskeys();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isPasskeySupported", () => {
  it("is true when the browser parses WebAuthn JSON options", () => {
    expect(isPasskeySupported()).toBe(true);
  });

  it("is false in a browser without the JSON parsers", () => {
    vi.stubGlobal("PublicKeyCredential", {});
    expect(isPasskeySupported()).toBe(false);
  });

  it("is false without WebAuthn", () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(isPasskeySupported()).toBe(false);
  });
});

describe("loadSignInMethods", () => {
  it("asks the platform once per page", async () => {
    fetchMock.mockResolvedValue(json([{ name: "Password" }, { name: "Passkey" }]));
    expect(await isPasskeyOffered()).toBe(true);
    expect(await isPasskeyOffered()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requests()).toEqual(["GET /api/platform/security/sign-in-methods"]);
  });

  it("offers no passkey when the module isn't installed", async () => {
    fetchMock.mockResolvedValue(json([{ name: "Password" }]));
    expect(await isPasskeyOffered()).toBe(false);
  });

  it("reads a platform without sign-in methods as none", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }));
    expect(await loadSignInMethods()).toEqual([]);
    await loadSignInMethods();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks again after a failed request", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    fetchMock.mockResolvedValueOnce(json([{ name: "Passkey" }]));
    expect(await isPasskeyOffered()).toBe(false);
    expect(await isPasskeyOffered()).toBe(false);
    expect(await isPasskeyOffered()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("loadUserSignInMethods", () => {
  it("returns the user's methods with their keys", async () => {
    const methods = [{ name: "Passkey", keys: [{ id: "k1" }] }];
    fetchMock.mockResolvedValue(json(methods));
    expect(await loadUserSignInMethods()).toEqual(methods);
    expect(requests()).toEqual(["GET /api/platform/security/currentuser/sign-in-methods"]);
  });

  it("returns none on a platform without them", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }));
    expect(await loadUserSignInMethods()).toEqual([]);
  });

  it("throws on a failed request", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
    await expect(loadUserSignInMethods()).rejects.toThrow("500");
  });
});

describe("signInWithPasskey", () => {
  it("signs in with the credential through the platform's passkey grant", async () => {
    fetchMock.mockResolvedValueOnce(json({ challenge: "abc" }));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    credentialsMock.get.mockResolvedValue(credential);

    expect(await signInWithPasskey()).toEqual({ ok: true });
    expect(credentialsMock.get).toHaveBeenCalledWith({ publicKey: { parsed: { challenge: "abc" } } });
    expect(requests()).toEqual(["POST /api/passkeys/request-options", "POST /api/platform/security/sign-in"]);
    expect(body(1)).toEqual({ grant_type: "passkey", credential: JSON.stringify(credential) });
  });

  it("is cancelled when the user closes the browser's prompt", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    credentialsMock.get.mockRejectedValue(new DOMException("closed", "NotAllowedError"));
    expect(await signInWithPasskey()).toEqual({ ok: false, cancelled: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("is cancelled when no passkey was picked", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    credentialsMock.get.mockResolvedValue(null);
    expect(await signInWithPasskey()).toEqual({ ok: false, cancelled: true });
  });

  it("fails when the module gives no options", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    expect(await signInWithPasskey()).toEqual({ ok: false, code: "passkey_failed" });
    expect(credentialsMock.get).not.toHaveBeenCalled();
  });

  it("fails when the browser refuses", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    credentialsMock.get.mockRejectedValue(new DOMException("wrong site", "SecurityError"));
    expect(await signInWithPasskey()).toEqual({ ok: false, code: "passkey_failed" });
  });

  it("returns the platform's error code", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    fetchMock.mockResolvedValueOnce(json({ error: "invalid_grant", code: "login_failed" }, 400));
    credentialsMock.get.mockResolvedValue(credential);
    expect(await signInWithPasskey()).toEqual({ ok: false, code: "login_failed", status: 400 });
  });

  it("returns the status of an answer without a code", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    fetchMock.mockResolvedValueOnce(new Response("oops", { status: 502 }));
    credentialsMock.get.mockResolvedValue(credential);
    expect(await signInWithPasskey()).toEqual({ ok: false, status: 502 });
  });

  it("returns no status when the sign-in request could not be made", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    credentialsMock.get.mockResolvedValue(credential);
    expect(await signInWithPasskey()).toEqual({ ok: false });
  });

  it("asks nothing in a browser without passkeys", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(await signInWithPasskey()).toEqual({ ok: false, cancelled: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("createPasskey", () => {
  it("creates a passkey and saves it", async () => {
    fetchMock.mockResolvedValueOnce(json({ challenge: "new" }));
    fetchMock.mockResolvedValueOnce(json({ succeeded: true }));
    credentialsMock.create.mockResolvedValue(credential);

    expect(await createPasskey()).toBe(true);
    expect(credentialsMock.create).toHaveBeenCalledWith({ publicKey: { parsed: { challenge: "new" } } });
    expect(requests()).toEqual(["POST /api/passkeys/creation-options", "POST /api/passkeys"]);
    expect(body(1)).toEqual({ credential: JSON.stringify(credential) });
  });

  it("resolves false when the user cancels", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    credentialsMock.create.mockRejectedValue(new DOMException("closed", "NotAllowedError"));
    expect(await createPasskey()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("says when the authenticator already holds a passkey of the account", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    credentialsMock.create.mockRejectedValue(new DOMException("exists", "InvalidStateError"));
    await expect(createPasskey()).rejects.toMatchObject({ code: "already_registered" });
  });

  it("passes on the module's reasons when it refuses to save", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    fetchMock.mockResolvedValueOnce(json({ errors: ["Too many passkeys", { description: "Try later" }] }, 400));
    credentialsMock.create.mockResolvedValue(credential);
    const error = await createPasskey().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PasskeyError);
    expect(error).toMatchObject({ code: "save_failed", message: "Too many passkeys\nTry later" });
  });
});

describe("renameSignInKey / deleteSignInKey", () => {
  const key = { id: "a/b" };

  it("renames a key through the platform", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await renameSignInKey("Passkey", key, "Laptop");
    expect(requests()).toEqual(["PUT /api/platform/security/currentuser/sign-in-methods/Passkey/keys/a%2Fb"]);
    expect(body(0)).toEqual({ name: "Laptop" });
  });

  it("deletes a key through the platform", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await deleteSignInKey("Passkey", key);
    expect(requests()).toEqual(["DELETE /api/platform/security/currentuser/sign-in-methods/Passkey/keys/a%2Fb"]);
  });

  it("throws the platform's reason", async () => {
    fetchMock.mockResolvedValue(json({ errors: [{ description: "You can't delete your only sign-in key" }] }, 400));
    await expect(deleteSignInKey("Passkey", key)).rejects.toThrow("You can't delete your only sign-in key");
  });

  it("throws the status when there is no reason", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 403, statusText: "Forbidden" }));
    await expect(renameSignInKey("Passkey", key, "x")).rejects.toThrow("403 Forbidden");
  });
});
