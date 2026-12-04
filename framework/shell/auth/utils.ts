import type { ITwoFactorError } from "@shell/auth/sign-in/twoFactorSignIn";

/**
 * Validates and sanitizes a post-login redirect path.
 * Prevents open-redirect attacks by rejecting non-relative URLs.
 */
export function resolveSafeRedirectPath(candidate: string | null): string {
  if (!candidate) return "/";
  const redirectPath = candidate.trim();
  if (!redirectPath.startsWith("/") || redirectPath.startsWith("//")) {
    return "/";
  }
  return redirectPath;
}

/** Minimal translate function shape (compatible with vue-i18n's `t`). */
type TranslateFn = (key: string, named?: Record<string, unknown>) => string;

/**
 * Maps a sign-in result to a user-facing, localized error message.
 * Takes the `t` function so the util stays pure and testable.
 */
export function formatSignInError(result: { status?: number; error?: string }, t: TranslateFn): string {
  if (result.status === 401) {
    return t("LOGIN.ERRORS.INVALID_CREDENTIALS");
  }
  if (result.status) {
    return t("LOGIN.ERRORS.AUTH_WITH_CODE", { code: result.status });
  }
  if (result.error) {
    return t("LOGIN.ERRORS.AUTH_GENERIC", { detail: result.error });
  }
  return t("LOGIN.ERRORS.INVALID_CREDENTIALS");
}

const TWO_FACTOR_ERROR_KEYS: Record<string, string> = {
  invalid_code: "INVALID_CODE",
  invalid_two_factor_token: "INVALID_TWO_FACTOR_TOKEN",
  code_attempts_exceeded: "CODE_ATTEMPTS_EXCEEDED",
  user_is_locked_out: "LOCKED_OUT",
  user_is_temporary_locked_out: "TEMPORARY_LOCKED_OUT",
  sign_in_not_allowed: "SIGN_IN_NOT_ALLOWED",
  lockout_disabled: "LOCKOUT_DISABLED",
  mfa_provider_not_available: "PROVIDER_NOT_AVAILABLE",
  // the module found no sign-in waiting for a code (the two-factor cookie is gone)
  login_failed: "INVALID_TWO_FACTOR_TOKEN",
  two_factor_unavailable: "UNAVAILABLE",
};

/** Message for a failed step of the sign-in code; codes without a message of their own read as a sign-in error. */
export function formatTwoFactorError(error: ITwoFactorError, t: TranslateFn): string {
  const key = error.code ? TWO_FACTOR_ERROR_KEYS[error.code] : undefined;
  if (key) return t(`LOGIN.MFA.ERRORS.${key}`);
  if (error.code === "invalid_grant") return t("LOGIN.ERRORS.INVALID_CREDENTIALS");
  // no answer at all (offline, a dropped connection): the password was fine, the request wasn't
  if (error.status === undefined) return t("LOGIN.MFA.ERRORS.REQUEST_FAILED");
  // the module refuses with HTTP 200 and a code: the code says more than the status
  if (error.code && error.status === 200) return formatSignInError({ error: error.code }, t);
  return formatSignInError({ status: error.status }, t);
}

/**
 * Whether the step stays usable after the failure: a wrong code, or a request that got no answer, was throttled
 * or met a server error (the same code can be sent again). Every other answer ends the step.
 */
export const isRetryableTwoFactorError = (error: ITwoFactorError): boolean =>
  error.code === "invalid_code" ||
  (!error.code && (error.status === undefined || error.status === 429 || error.status >= 500));

export interface PasswordClientError {
  code: string;
}

/**
 * Performs client-side password change validation.
 * Returns additional error codes to append to server-side validation results.
 */
export function validatePasswordChange(fields: {
  password: string;
  confirmPassword: string;
  currentPassword: string;
}): PasswordClientError[] {
  const errors: PasswordClientError[] = [];
  if (fields.confirmPassword !== fields.password) {
    errors.push({ code: "Repeat-password" });
  }
  if (fields.password === fields.currentPassword && fields.confirmPassword === fields.currentPassword) {
    errors.push({ code: "Equal-passwords" });
  }
  return errors;
}
