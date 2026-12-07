/**
 * Passkeys, when the platform offers them (the passkeys module is installed). The platform lists its sign-in methods
 * and the user's keys, and signs in with a cookie through the module's `passkey` grant; the module gives the WebAuthn
 * options and saves a new passkey. No `api/passkeys` call is made unless the platform lists the method.
 */

export const PASSKEY_METHOD = "Passkey";

export interface ISignInKey {
  id: string;
  name?: string;
  createdDate?: string;
  modifiedDate?: string;
  /** Where a passkey lives: `DeviceOnly`, `BackedUp`, `NotBackedUp` */
  state?: string;
}

export interface ISignInMethod {
  /** `Password`, `External`, or a method a module adds */
  kind?: string;
  name: string;
  displayName?: string;
  canCreateKey?: boolean;
  canRenameKey?: boolean;
  canDeleteKey?: boolean;
  keys?: ISignInKey[];
}

export interface IPasskeyError {
  /** Platform error code, e.g. `login_failed`, `user_is_locked_out` */
  code?: string;
  /** HTTP status; absent when the request could not be made */
  status?: number;
}

export type PasskeySignInResult = { ok: true } | { ok: false; cancelled: true } | ({ ok: false } & IPasskeyError);

const SIGN_IN_METHODS_URL = "/api/platform/security/sign-in-methods";
const USER_SIGN_IN_METHODS_URL = "/api/platform/security/currentuser/sign-in-methods";

type JsonCredentialParsers = {
  parseCreationOptionsFromJSON?: (options: unknown) => PublicKeyCredentialCreationOptions;
  parseRequestOptionsFromJSON?: (options: unknown) => PublicKeyCredentialRequestOptions;
};

function credentialParsers(): Required<JsonCredentialParsers> | undefined {
  if (typeof window === "undefined" || !navigator.credentials) return undefined;
  const credential = window.PublicKeyCredential as unknown as JsonCredentialParsers | undefined;
  if (
    typeof credential?.parseCreationOptionsFromJSON !== "function" ||
    typeof credential.parseRequestOptionsFromJSON !== "function"
  ) {
    return undefined;
  }
  return credential as Required<JsonCredentialParsers>;
}

/** The browser can sign in with a passkey and create one (it parses the JSON forms of WebAuthn options) */
export const isPasskeySupported = () => !!credentialParsers();

let offeredMethods: Promise<ISignInMethod[]> | undefined;

/**
 * The installation's sign-in methods (anonymous), loaded once per page. A platform without them (before 3.1091)
 * or a failed request reads as none.
 */
export function loadSignInMethods(): Promise<ISignInMethod[]> {
  offeredMethods ??= fetch(SIGN_IN_METHODS_URL, { headers: { Accept: "application/json" } })
    .then(async (response) => {
      if (response.status === 404) return [];
      if (!response.ok) throw new Error(`${response.status}`);
      return (await response.json()) as ISignInMethod[];
    })
    .catch(() => {
      // a failed request is not remembered: the next caller asks again
      offeredMethods = undefined;
      return [];
    });
  return offeredMethods;
}

/** Forgets the loaded sign-in methods; for tests and stories */
export function resetSignInMethods() {
  offeredMethods = undefined;
}

/** The platform offers passkeys */
export const isPasskeyOffered = async () => (await loadSignInMethods()).some((m) => m.name === PASSKEY_METHOD);

/** The current user's sign-in methods with their keys; a platform without them answers none */
export async function loadUserSignInMethods(): Promise<ISignInMethod[]> {
  const response = await fetch(USER_SIGN_IN_METHODS_URL, { headers: { Accept: "application/json" } });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return (await response.json()) as ISignInMethod[];
}

async function post(url: string, body?: unknown) {
  return fetch(url, {
    method: "POST",
    headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function webAuthnOptions(url: string): Promise<unknown> {
  const response = await post(url);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.json();
}

// the user closed the browser's prompt, it timed out, or no passkey was picked: nothing to report
const isCancelled = (error: unknown) =>
  error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "AbortError");

/**
 * Asks the browser for a passkey and signs in with it. On success the platform has set the session cookie.
 */
export async function signInWithPasskey(): Promise<PasskeySignInResult> {
  const parsers = credentialParsers();
  if (!parsers) return { ok: false, cancelled: true };

  let credential: Credential | null;
  try {
    const options = await webAuthnOptions("/api/passkeys/request-options");
    credential = await navigator.credentials.get({ publicKey: parsers.parseRequestOptionsFromJSON(options) });
  } catch (error) {
    if (isCancelled(error)) return { ok: false, cancelled: true };
    // no options from the module, or the browser refused (another site's passkey, no authenticator)
    return { ok: false, code: "passkey_failed" };
  }
  if (!credential) return { ok: false, cancelled: true };

  let response: Response;
  try {
    response = await post("/api/platform/security/sign-in", {
      grant_type: "passkey",
      credential: JSON.stringify(credential),
    });
  } catch {
    return { ok: false };
  }
  if (response.ok) return { ok: true };

  const body = (await response.json().catch(() => undefined)) as { code?: string; error?: string } | undefined;
  const code = body?.code ?? body?.error;
  return code ? { ok: false, code, status: response.status } : { ok: false, status: response.status };
}

/** Thrown when a passkey can't be saved or a key can't be changed; the message is for the user */
export class PasskeyError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

// IdentityResult errors ("You can't delete your only sign-in key") or a module's list of messages
async function failureMessage(response: Response): Promise<string | undefined> {
  const body = (await response.json().catch(() => undefined)) as
    | { errors?: (string | { description?: string })[] }
    | undefined;
  const message = (body?.errors ?? [])
    .map((e) => (typeof e === "string" ? e : e?.description))
    .filter(Boolean)
    .join("\n");
  return message || undefined;
}

/**
 * Creates a passkey in the browser and saves it for the current user. Resolves false when the user cancelled.
 * Throws a {@link PasskeyError}: code `already_registered` when this authenticator already holds one of the account.
 */
export async function createPasskey(): Promise<boolean> {
  const parsers = credentialParsers();
  if (!parsers) return false;

  const options = await webAuthnOptions("/api/passkeys/creation-options");
  let credential: Credential | null;
  try {
    credential = await navigator.credentials.create({ publicKey: parsers.parseCreationOptionsFromJSON(options) });
  } catch (error) {
    if (isCancelled(error)) return false;
    // excludeCredentials: the authenticator already has a passkey of this account
    if (error instanceof DOMException && error.name === "InvalidStateError") {
      throw new PasskeyError(error.message, "already_registered");
    }
    throw error;
  }
  if (!credential) return false;

  // the server names the passkey after its authenticator; the user can rename it
  const response = await post("/api/passkeys", { credential: JSON.stringify(credential) });
  if (!response.ok) throw new PasskeyError((await failureMessage(response)) ?? "", "save_failed");
  return true;
}

const keyUrl = (method: string, key: ISignInKey) =>
  `${USER_SIGN_IN_METHODS_URL}/${encodeURIComponent(method)}/keys/${encodeURIComponent(key.id)}`;

async function ensureOk(response: Response) {
  if (response.ok) return;
  throw new PasskeyError((await failureMessage(response)) ?? `${response.status} ${response.statusText}`);
}

export async function renameSignInKey(method: string, key: ISignInKey, name: string) {
  await ensureOk(
    await fetch(keyUrl(method, key), {
      method: "PUT",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }),
  );
}

export async function deleteSignInKey(method: string, key: ISignInKey) {
  await ensureOk(await fetch(keyUrl(method, key), { method: "DELETE", headers: { Accept: "application/json" } }));
}
