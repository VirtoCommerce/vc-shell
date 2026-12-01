import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { requestTwoFactorCode, verifyTwoFactorCode } from "./twoFactorSignIn";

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

describe("requestTwoFactorCode", () => {
  it("requests a code with the password grant and returns the challenge", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(400, {
        error: "invalid_grant",
        errors: [{ code: "two_factor_required", description: "..." }],
        twoFactorToken: "tk",
        provider: "Email",
        providers: [
          { name: "Sms", destination: "+1•••5" },
          { name: "Email", destination: "j•••h@acme.com" },
        ],
        resendSecondsRemaining: 30,
      }),
    );

    const result = await requestTwoFactorCode("seller@vc.com", "secret");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/connect/token");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    const body = new URLSearchParams(init.body);
    expect(Object.fromEntries(body)).toEqual({ grant_type: "password", username: "seller@vc.com", password: "secret" });
    expect(result).toEqual({
      ok: true,
      challenge: { twoFactorToken: "tk", provider: "Email", destination: "j•••h@acme.com", resendSecondsRemaining: 30 },
    });
  });

  it("reads the error code from errors[0].code, then code, then error", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(400, { errors: [{ code: "lockout_disabled" }], code: "x", error: "y" }))
      .mockResolvedValueOnce(jsonResponse(400, { code: "mfa_provider_not_available", error: "invalid_grant" }))
      .mockResolvedValueOnce(jsonResponse(400, { error: "invalid_grant" }));

    expect(await requestTwoFactorCode("u", "p")).toEqual({ ok: false, code: "lockout_disabled", status: 400 });
    expect(await requestTwoFactorCode("u", "p")).toEqual({
      ok: false,
      code: "mfa_provider_not_available",
      status: 400,
    });
    expect(await requestTwoFactorCode("u", "p")).toEqual({ ok: false, code: "invalid_grant", status: 400 });
  });

  it("maps two_factor_unavailable to a failure", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(400, { errors: [{ code: "two_factor_unavailable" }] }));

    expect(await requestTwoFactorCode("u", "p")).toEqual({ ok: false, code: "two_factor_unavailable", status: 400 });
  });

  it("treats two_factor_required without a token as a failure", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(400, { errors: [{ code: "two_factor_required" }] }));

    expect(await requestTwoFactorCode("u", "p")).toEqual({ ok: false, code: "two_factor_required", status: 400 });
  });

  it("maps a non-JSON error response to status-only failure", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>Bad gateway</html>", { status: 502 }));

    expect(await requestTwoFactorCode("u", "p")).toEqual({ ok: false, status: 502 });
  });

  it("treats a 200 token response as unexpected", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "a" }));

    expect(await requestTwoFactorCode("u", "p")).toEqual({ ok: false, code: "unexpected_response", status: 200 });
  });

  it("returns a failure without status when the request can't be made", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    expect(await requestTwoFactorCode("u", "p")).toEqual({ ok: false });
  });
});

describe("verifyTwoFactorCode", () => {
  it("verifies the code with the mfa grant on the cookie sign-in endpoint", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    const result = await verifyTwoFactorCode("tk", "123456");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/platform/security/sign-in");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ grant_type: "mfa", two_factor_token: "tk", code: "123456" });
    expect(result).toEqual({ ok: true });
  });

  it("returns the error code of a rejected code", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(400, { errors: [{ code: "invalid_code" }] }));

    expect(await verifyTwoFactorCode("tk", "000000")).toEqual({ ok: false, code: "invalid_code", status: 400 });
  });

  it("returns a failure without status when the request can't be made", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    expect(await verifyTwoFactorCode("tk", "123456")).toEqual({ ok: false });
  });
});
