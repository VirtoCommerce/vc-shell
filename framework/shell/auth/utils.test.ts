import { describe, it, expect } from "vitest";
import {
  resolveSafeRedirectPath,
  formatSignInError,
  validatePasswordChange,
  formatTwoFactorError,
  formatPasskeyError,
  isRetryableTwoFactorError,
} from "./utils";

describe("resolveSafeRedirectPath", () => {
  it("returns '/' for null", () => {
    expect(resolveSafeRedirectPath(null)).toBe("/");
  });

  it("returns '/' for empty string", () => {
    expect(resolveSafeRedirectPath("")).toBe("/");
  });

  it("returns '/' for whitespace-only string", () => {
    expect(resolveSafeRedirectPath("  ")).toBe("/");
  });

  it("returns valid internal path as-is", () => {
    expect(resolveSafeRedirectPath("/orders/123")).toBe("/orders/123");
  });

  it("preserves query parameters on valid paths", () => {
    expect(resolveSafeRedirectPath("/orders/123?tab=details")).toBe("/orders/123?tab=details");
  });

  it("rejects absolute URL (https)", () => {
    expect(resolveSafeRedirectPath("https://evil.example/phishing")).toBe("/");
  });

  it("rejects protocol-relative URL (//)", () => {
    expect(resolveSafeRedirectPath("//evil.example")).toBe("/");
  });

  it("rejects absolute URL (http)", () => {
    expect(resolveSafeRedirectPath("http://evil.example")).toBe("/");
  });

  it("trims whitespace from valid path", () => {
    expect(resolveSafeRedirectPath(" /orders/123 ")).toBe("/orders/123");
  });
});

describe("formatSignInError", () => {
  // Fake translate function: echoes the key and interpolation params so the
  // tests assert key selection + params, not English wording.
  const t = (key: string, named?: Record<string, unknown>) => (named ? `${key}:${JSON.stringify(named)}` : key);

  it("returns invalid-credentials key for 401 status", () => {
    expect(formatSignInError({ status: 401 }, t)).toBe("LOGIN.ERRORS.INVALID_CREDENTIALS");
  });

  it("returns auth-with-code key and passes the status code for non-401 status", () => {
    expect(formatSignInError({ status: 500 }, t)).toBe('LOGIN.ERRORS.AUTH_WITH_CODE:{"code":500}');
  });

  it("returns auth-generic key and passes the error detail when no status is present", () => {
    expect(formatSignInError({ error: "Account locked" }, t)).toBe(
      'LOGIN.ERRORS.AUTH_GENERIC:{"detail":"Account locked"}',
    );
  });

  it("returns invalid-credentials key for empty result", () => {
    expect(formatSignInError({}, t)).toBe("LOGIN.ERRORS.INVALID_CREDENTIALS");
  });

  it("prioritizes status over error text (401 wins)", () => {
    expect(formatSignInError({ status: 401, error: "wrong" }, t)).toBe("LOGIN.ERRORS.INVALID_CREDENTIALS");
  });
});

describe("validatePasswordChange", () => {
  it("returns no errors when passwords match and differ from current", () => {
    expect(
      validatePasswordChange({
        password: "NewPass123!",
        confirmPassword: "NewPass123!",
        currentPassword: "OldPass456!",
      }),
    ).toEqual([]);
  });

  it("returns Repeat-password error when confirmPassword differs from password", () => {
    expect(
      validatePasswordChange({
        password: "NewPass123!",
        confirmPassword: "Mismatch999!",
        currentPassword: "OldPass456!",
      }),
    ).toEqual([{ code: "Repeat-password" }]);
  });

  it("returns Equal-passwords error when all three fields are identical", () => {
    expect(
      validatePasswordChange({
        password: "SamePass!",
        confirmPassword: "SamePass!",
        currentPassword: "SamePass!",
      }),
    ).toEqual([{ code: "Equal-passwords" }]);
  });

  it("returns both errors when confirmPassword differs and both equal current", () => {
    expect(
      validatePasswordChange({
        password: "OldPass!",
        confirmPassword: "Different!",
        currentPassword: "OldPass!",
      }),
    ).toEqual([{ code: "Repeat-password" }]);
  });

  it("returns Equal-passwords error when all fields are empty strings", () => {
    expect(
      validatePasswordChange({
        password: "",
        confirmPassword: "",
        currentPassword: "",
      }),
    ).toEqual([{ code: "Equal-passwords" }]);
  });
});

describe("formatTwoFactorError", () => {
  const t = (key: string, named?: Record<string, unknown>) => (named ? `${key}:${JSON.stringify(named)}` : key);

  it.each([
    ["invalid_code", "LOGIN.MFA.ERRORS.INVALID_CODE"],
    ["invalid_two_factor_token", "LOGIN.MFA.ERRORS.INVALID_TWO_FACTOR_TOKEN"],
    ["code_attempts_exceeded", "LOGIN.MFA.ERRORS.CODE_ATTEMPTS_EXCEEDED"],
    ["user_is_locked_out", "LOGIN.MFA.ERRORS.LOCKED_OUT"],
    ["user_is_temporary_locked_out", "LOGIN.MFA.ERRORS.TEMPORARY_LOCKED_OUT"],
    ["sign_in_not_allowed", "LOGIN.MFA.ERRORS.SIGN_IN_NOT_ALLOWED"],
    ["lockout_disabled", "LOGIN.MFA.ERRORS.LOCKOUT_DISABLED"],
    ["mfa_provider_not_available", "LOGIN.MFA.ERRORS.PROVIDER_NOT_AVAILABLE"],
    ["two_factor_unavailable", "LOGIN.MFA.ERRORS.UNAVAILABLE"],
  ])("maps %s to %s", (code, key) => {
    expect(formatTwoFactorError({ code, status: 400 }, t)).toBe(key);
  });

  it("reads a token issued without a second factor as the step being unavailable", () => {
    expect(formatTwoFactorError({ code: "unexpected_response", status: 200 }, t)).toBe("LOGIN.MFA.ERRORS.UNAVAILABLE");
  });

  it("reads a refused password grant as wrong credentials", () => {
    expect(formatTwoFactorError({ code: "invalid_grant", status: 400 }, t)).toBe("LOGIN.ERRORS.INVALID_CREDENTIALS");
  });

  it("falls back to the status for an unknown code", () => {
    expect(formatTwoFactorError({ code: "something_else", status: 400 }, t)).toBe(
      'LOGIN.ERRORS.AUTH_WITH_CODE:{"code":400}',
    );
  });

  it("says the server couldn't be reached when the request failed without an answer", () => {
    expect(formatTwoFactorError({}, t)).toBe("LOGIN.MFA.ERRORS.REQUEST_FAILED");
  });
});

describe("isRetryableTwoFactorError", () => {
  it("is true for a wrong code", () => {
    expect(isRetryableTwoFactorError({ code: "invalid_code" })).toBe(true);
  });

  it("is true when the request failed without an answer or with a server error", () => {
    expect(isRetryableTwoFactorError({})).toBe(true);
    expect(isRetryableTwoFactorError({ status: 502 })).toBe(true);
  });

  it("is true for a throttled request", () => {
    expect(isRetryableTwoFactorError({ status: 429 })).toBe(true);
  });

  it("is false for every answer a new code can't fix", () => {
    expect(isRetryableTwoFactorError({ code: "code_attempts_exceeded", status: 400 })).toBe(false);
    expect(isRetryableTwoFactorError({ code: "invalid_two_factor_token", status: 400 })).toBe(false);
    expect(isRetryableTwoFactorError({ status: 400 })).toBe(false);
  });
});

describe("formatPasskeyError", () => {
  const t = (key: string) => key;

  it("says the platform doesn't know the passkey", () => {
    expect(formatPasskeyError({ code: "login_failed", status: 400 }, t)).toBe("LOGIN.PASSKEY.ERRORS.NOT_RECOGNIZED");
    expect(formatPasskeyError({ code: "invalid_grant", status: 400 }, t)).toBe("LOGIN.PASSKEY.ERRORS.NOT_RECOGNIZED");
  });

  it("says the browser or the module failed", () => {
    expect(formatPasskeyError({ code: "passkey_failed" }, t)).toBe("LOGIN.PASSKEY.ERRORS.FAILED");
  });

  it("reads a locked account as for the sign-in code", () => {
    expect(formatPasskeyError({ code: "user_is_locked_out", status: 400 }, t)).toBe("LOGIN.MFA.ERRORS.LOCKED_OUT");
  });

  it("says the server couldn't be reached", () => {
    expect(formatPasskeyError({}, t)).toBe("LOGIN.MFA.ERRORS.REQUEST_FAILED");
  });
});
