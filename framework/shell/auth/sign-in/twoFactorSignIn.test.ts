import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { sendTwoFactorCode, verifyTwoFactorCode } from "./twoFactorSignIn";

const fetchMock = vi.fn();

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sendTwoFactorCode", () => {
  it("asks the module to email a code and returns where it went", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        succeeded: true,
        error: null,
        provider: "Email",
        providers: [{ name: "Email", destination: "j•••h@acme.com" }],
        resendSecondsRemaining: 30,
        twoFactorToken: null,
      }),
    );

    const result = await sendTwoFactorCode();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/mfa/signin/send");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ provider: null });
    expect(result).toEqual({
      ok: true,
      challenge: { provider: "Email", destination: "j•••h@acme.com", resendSecondsRemaining: 30 },
    });
  });

  it("sends the provider it is given", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { succeeded: true, provider: "Email" }));

    await sendTwoFactorCode("Email");

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ provider: "Email" });
  });

  it("returns the module's error code from a 200 answer", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { succeeded: false, error: { code: "mfa_provider_not_available", description: "x" } }),
    );

    expect(await sendTwoFactorCode()).toEqual({
      ok: false,
      code: "mfa_provider_not_available",
      status: 200,
      resendSecondsRemaining: undefined,
    });
  });

  it("reads resend_too_soon as a code sent moments ago, still valid", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        succeeded: false,
        error: { code: "resend_too_soon" },
        provider: "Email",
        providers: [{ name: "Email", destination: "j•••h@acme.com" }],
        resendSecondsRemaining: 12,
      }),
    );

    expect(await sendTwoFactorCode()).toEqual({
      ok: true,
      challenge: { provider: "Email", destination: "j•••h@acme.com", resendSecondsRemaining: 12, alreadySent: true },
    });
  });

  it("returns the status when the module isn't there", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));

    expect(await sendTwoFactorCode()).toEqual({ ok: false, status: 404, resendSecondsRemaining: undefined });
  });

  it("returns a failure without status when the request can't be made", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    expect(await sendTwoFactorCode()).toEqual({ ok: false, resendSecondsRemaining: undefined });
  });
});

describe("verifyTwoFactorCode", () => {
  it("checks the code with the provider and Remember me", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { succeeded: true, error: null }));

    const result = await verifyTwoFactorCode("123456", "Email", true);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/mfa/signin/verify");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ code: "123456", provider: "Email", rememberMe: true });
    expect(result).toEqual({ ok: true });
  });

  it("returns the error code of a rejected code", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { succeeded: false, error: { code: "invalid_code" } }));

    expect(await verifyTwoFactorCode("000000", "Email", false)).toEqual({
      ok: false,
      code: "invalid_code",
      status: 200,
    });
  });

  it("returns the status of a server error", async () => {
    fetchMock.mockResolvedValueOnce(new Response("oops", { status: 502 }));

    expect(await verifyTwoFactorCode("123456", undefined, false)).toEqual({ ok: false, status: 502 });
  });

  it("returns a failure without status when the request can't be made", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    expect(await verifyTwoFactorCode("123456", "Email", false)).toEqual({ ok: false });
  });
});
