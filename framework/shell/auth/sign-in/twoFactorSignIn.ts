/**
 * The second step of a password sign-in, through platform endpoints only. The platform asks for it when an
 * MFA module is installed and enabled; the module plugs into the password grant (which sends the code) and
 * registers the `mfa` grant (which checks it).
 */

export interface ITwoFactorChallenge {
  twoFactorToken: string;
  provider?: string;
  /** Masked address the code went to, e.g. `j•••h@acme.com` */
  destination?: string;
  resendSecondsRemaining?: number;
}

export interface ITwoFactorError {
  /** Error code of the platform or the module, e.g. `invalid_code` */
  code?: string;
  /** HTTP status; absent when the request could not be made */
  status?: number;
}

export type TwoFactorChallengeResult = { ok: true; challenge: ITwoFactorChallenge } | ({ ok: false } & ITwoFactorError);
export type TwoFactorVerifyResult = { ok: true } | ({ ok: false } & ITwoFactorError);

interface IErrorBody {
  errors?: { code?: string }[];
  code?: string;
  error?: string;
  twoFactorToken?: string;
  provider?: string;
  providers?: { name?: string; destination?: string }[];
  resendSecondsRemaining?: number;
}

async function readBody(response: Response): Promise<IErrorBody | undefined> {
  try {
    return (await response.json()) as IErrorBody;
  } catch {
    return undefined;
  }
}

function failure(status: number, body: IErrorBody | undefined): { ok: false } & ITwoFactorError {
  const code = body?.errors?.[0]?.code ?? body?.code ?? body?.error;
  return code ? { ok: false, code, status } : { ok: false, status };
}

/**
 * Checks the password again with the password grant. When the platform requires a second factor, the module
 * sends a code (at most once per its resend interval) and answers `two_factor_required` with a token for it.
 */
export async function requestTwoFactorCode(username: string, password: string): Promise<TwoFactorChallengeResult> {
  let response: Response;
  try {
    response = await fetch("/connect/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "password", username, password }).toString(),
    });
  } catch {
    return { ok: false };
  }

  if (response.ok) {
    // tokens without a second factor: the platform no longer asks for one
    return { ok: false, code: "unexpected_response", status: response.status };
  }

  const body = await readBody(response);
  const result = failure(response.status, body);
  if (result.code !== "two_factor_required" || !body?.twoFactorToken) return result;

  return {
    ok: true,
    challenge: {
      twoFactorToken: body.twoFactorToken,
      provider: body.provider,
      destination: body.providers?.find((p) => p.name === body.provider)?.destination,
      resendSecondsRemaining: body.resendSecondsRemaining,
    },
  };
}

/** Checks the code with the `mfa` grant; on success the platform sets the session cookie. */
export async function verifyTwoFactorCode(twoFactorToken: string, code: string): Promise<TwoFactorVerifyResult> {
  let response: Response;
  try {
    response = await fetch("/api/platform/security/sign-in", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ grant_type: "mfa", two_factor_token: twoFactorToken, code }),
    });
  } catch {
    return { ok: false };
  }

  if (response.ok) return { ok: true };
  return failure(response.status, await readBody(response));
}
