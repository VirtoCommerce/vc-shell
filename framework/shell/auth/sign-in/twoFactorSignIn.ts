/**
 * The second step of a password sign-in. The platform's cookie login answers `requiresTwoFactor` when an MFA
 * module is installed and enabled, and keeps the half-done sign-in in its two-factor cookie. The module's
 * cookie endpoints finish it: `api/mfa/signin/send` emails the code, `api/mfa/signin/verify` checks it and
 * sets the session cookie. They answer HTTP 200 with `error.code` when they refuse.
 */

export interface ITwoFactorChallenge {
  provider?: string;
  /** Masked address the code went to, e.g. `j•••h@acme.com` */
  destination?: string;
  resendSecondsRemaining?: number;
  /** No code was sent now: one sent moments ago (`resend_too_soon`) is still valid */
  alreadySent?: boolean;
}

export interface ITwoFactorError {
  /** Error code of the platform or the module, e.g. `invalid_code` */
  code?: string;
  /** HTTP status; absent when the request could not be made */
  status?: number;
}

export type TwoFactorChallengeResult = { ok: true; challenge: ITwoFactorChallenge } | ({ ok: false } & ITwoFactorError);
export type TwoFactorVerifyResult = { ok: true } | ({ ok: false } & ITwoFactorError);

interface IMfaBody {
  succeeded?: boolean;
  error?: { code?: string } | null;
  provider?: string;
  providers?: { name?: string; destination?: string }[];
  resendSecondsRemaining?: number | null;
}

type Answer = { ok: true; body: IMfaBody } | ({ ok: false; body?: IMfaBody } & ITwoFactorError);

async function post(url: string, payload: unknown): Promise<Answer> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false };
  }

  let body: IMfaBody | undefined;
  try {
    body = (await response.json()) as IMfaBody;
  } catch {
    body = undefined;
  }

  if (!response.ok || !body) return { ok: false, status: response.status };
  const code = body.error?.code;
  if (code || body.succeeded === false) return { ok: false, code, status: response.status, body };
  return { ok: true, body };
}

function challenge(body: IMfaBody, alreadySent?: boolean): ITwoFactorChallenge {
  return {
    provider: body.provider,
    destination: body.providers?.find((p) => p.name === body.provider)?.destination,
    resendSecondsRemaining: body.resendSecondsRemaining ?? undefined,
    ...(alreadySent ? { alreadySent } : {}),
  };
}

/**
 * Emails a code for the sign-in the cookie login started. Without a provider the module picks the default one.
 * Within the module's resend interval (signing in again, a second tab) it sends none and answers `resend_too_soon`:
 * the code sent moments ago is still valid, so that is a challenge too, as in the Back Office.
 */
export async function sendTwoFactorCode(provider?: string): Promise<TwoFactorChallengeResult> {
  const answer = await post("/api/mfa/signin/send", { provider: provider ?? null });
  if (answer.ok) return { ok: true, challenge: challenge(answer.body) };
  if (answer.code === "resend_too_soon" && answer.body) return { ok: true, challenge: challenge(answer.body, true) };
  return { ok: false, code: answer.code, status: answer.status };
}

/** Checks the code; on success the platform sets the session cookie. */
export async function verifyTwoFactorCode(
  code: string,
  provider: string | undefined,
  rememberMe: boolean,
): Promise<TwoFactorVerifyResult> {
  const answer = await post("/api/mfa/signin/verify", { code, provider: provider ?? null, rememberMe });
  if (answer.ok) return { ok: true };
  return { ok: false, code: answer.code, status: answer.status };
}
