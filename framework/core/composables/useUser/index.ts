import { computed, Ref, ref, ComputedRef } from "vue";
import {
  UserDetail,
  SecurityClient,
  ResetPasswordConfirmRequest,
  SecurityResult,
  ValidatePasswordResetTokenRequest,
  IdentityResult,
  ChangePasswordRequest,
  LoginType,
  LoginRequest,
  SignInResult,
} from "@core/api/platform";
import type { RequestPasswordResult } from "@core/types";
import { createSharedComposable } from "@vueuse/core";
import { useExternalProvider } from "@core/composables/useExternalProvider";
import { createLogger } from "@core/utilities";
import { resetSessionExpired } from "@core/utilities/sessionExpiration";

export interface TokenData {
  token: string | null;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: number | null;
  /** The user the token was issued to; absent in tokens stored by earlier versions */
  userName?: string;
}

const AUTH_STORAGE_KEY = "vc_auth_data";

const logger = createLogger("use-user");

// Interface for the full internal API provided by _createInternalUserLogic
export interface IUserInternalAPI {
  user: ComputedRef<UserDetail | undefined>;
  loading: ComputedRef<boolean>;
  isAdministrator: ComputedRef<boolean | undefined>;
  loadUser: () => Promise<UserDetail>;
  signIn: (
    username: string,
    password: string,
    rememberMe?: boolean,
  ) => Promise<SignInResult | { succeeded: boolean; error?: any }>;
  signOut: () => Promise<void>;
  validateToken: (userId: string, token: string) => Promise<boolean>;
  validatePassword: (password: string) => Promise<IdentityResult>;
  resetPasswordByToken: (userId: string, password: string, token: string) => Promise<SecurityResult>;
  requestPasswordReset: (loginOrEmail: string) => Promise<RequestPasswordResult>;
  changeUserPassword: (oldPassword: string, newPassword: string) => Promise<SecurityResult | undefined>;
  getLoginType: () => Promise<LoginType[]>;
  getAccessToken: () => Promise<string | null>;
  isAuthenticated: ComputedRef<boolean>;
  authState: ComputedRef<AuthState>;
  /**
   * Whether the session holds an access token for the signed-in user, known without a request. A sign-in with
   * an external provider or a second factor gets none; `getAccessToken()` then returns `null`.
   */
  hasAccessToken: ComputedRef<boolean>;
}

export interface UseUserReturn {
  user: ComputedRef<UserDetail | undefined>;
  loading: ComputedRef<boolean>;
  isAuthenticated: ComputedRef<boolean>;
  isAdministrator: ComputedRef<boolean | undefined>;
  loadUser: () => Promise<UserDetail>;
  signOut: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  /**
   * Whether the session holds an access token for the signed-in user, known without a request. A sign-in with
   * an external provider or a second factor gets none; `getAccessToken()` then returns `null`.
   */
  hasAccessToken: ComputedRef<boolean>;
}

/** @deprecated Use UseUserReturn instead */
export type IAppUserAPI = UseUserReturn;

function readAuthData(): TokenData | null {
  try {
    const stored = localStorage.getItem(AUTH_STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored) as TokenData;
    }
  } catch (e) {
    logger.error("Failed to read auth data from storage:", e);
  }
  return null;
}

function storeAuthData(data: TokenData): void {
  try {
    logger.debug("storeAuthData - Saving:", data);
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(data));
    logger.debug("storeAuthData - Saved successfully");
  } catch (e) {
    logger.error("Failed to store auth data:", e);
  }
}

function clearAuthData(): void {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch (e) {
    logger.error("Failed to clear auth data:", e);
  }
}

/**
 * What the app knows about the session.
 *
 * - `authenticated` / `anonymous` — the platform answered: `currentuser` returned a user, returned
 *   no user (it is `[AllowAnonymous]`), or refused with 401/403.
 * - `unknown` — no answer yet, or the last load failed without one (a 5xx, a dropped connection).
 *
 * Only `anonymous` may send the user to Login. Treating a failed load as "not signed in" is what
 * ended live sessions on a server blip (VM-1829); the platform's own admin UI makes the same
 * distinction — a `currentuser` error changes nothing there, only a 401 or an empty user does.
 */
export type AuthState = "unknown" | "authenticated" | "anonymous";

/** A 401/403: the platform's own answer that this session is not signed in. */
export function isAuthenticationFailure(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 401 || status === 403;
}

// Direct fetch to /connect/token endpoint
async function fetchToken(params: Record<string, string>): Promise<TokenData | null> {
  try {
    const body = new URLSearchParams(params).toString();

    const response = await fetch("/connect/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      logger.error("fetchToken - HTTP error:", response.status, response.statusText, errorBody);
      return null;
    }

    const data = await response.json();
    logger.debug("fetchToken - Response:", data);

    const accessToken = data.access_token;
    const refreshToken = data.refresh_token;
    const expiresIn = data.expires_in;

    if (data.error || !accessToken) {
      logger.error("fetchToken - Error:", data.error_description || data.error || "No access token");
      return null;
    }

    const expiresAt = expiresIn ? Date.now() + expiresIn * 1000 : null;

    return {
      token: accessToken,
      access_token: accessToken,
      refresh_token: refreshToken ?? null,
      expires_at: expiresAt,
    };
  } catch (e) {
    logger.error("fetchToken - Exception:", e);
    return null;
  }
}

/** @internal — shared user-logic factory; use `useUser` / `useUserManagement`. Not public API. */
export function _createInternalUserLogic(): IUserInternalAPI {
  const loading: Ref<boolean> = ref(false);
  const user: Ref<UserDetail | undefined> = ref();
  // read now, so hasAccessToken is right on the first render after a reload
  const authData: Ref<TokenData | null> = ref(readAuthData());

  const { storage: externalSignInStorage, signOut: externalSignOut } = useExternalProvider();

  const securityClient = new SecurityClient();

  const isAuthenticated = computed(() => user.value?.userName != null);
  const hasAccessToken = computed(() => {
    const data = authData.value;
    if (!(data?.access_token ?? data?.token)) return false;
    // a token stored for another user (left by an earlier session) is not this session's
    return !data?.userName || !user.value?.userName || data.userName === user.value.userName;
  });
  // False until the platform has answered about the session — see AuthState.
  const sessionResolved = ref(false);
  const authState = computed<AuthState>(() => {
    if (!sessionResolved.value) return "unknown";
    return isAuthenticated.value ? "authenticated" : "anonymous";
  });

  async function validateToken(userId: string, token: string): Promise<boolean> {
    let result = false;
    try {
      loading.value = true;
      result = await securityClient.validatePasswordResetToken(userId, {
        token,
      } as ValidatePasswordResetTokenRequest);
    } catch (_e) {
      //TODO: log error
    } finally {
      loading.value = false;
    }
    return result;
  }

  async function validatePassword(password: string): Promise<IdentityResult> {
    return securityClient.validatePassword(password);
  }

  async function resetPasswordByToken(userId: string, password: string, token: string): Promise<SecurityResult> {
    return securityClient.resetPasswordByToken(userId, {
      newPassword: password,
      token,
    } as ResetPasswordConfirmRequest);
  }

  /**
   * Signs in with a login and password.
   *
   * `rememberMe` is passed to the platform's cookie login: `true` gets a persistent session cookie
   * that survives closing the browser (the platform admin UI's "Remember me"), `false` — the
   * default — a session cookie that ends with the browser session.
   */
  async function signIn(
    username: string,
    password: string,
    rememberMe = false,
  ): Promise<SignInResult | { succeeded: boolean; error?: any; status?: number }> {
    logger.debug("signIn - Entry point");
    try {
      loading.value = true;

      // A fresh sign-in starts a clean session: clear any prior expired flag so
      // real data-load errors surface again after re-authentication.
      resetSessionExpired();
      // a token left by an earlier session must not outlive it: a sign-in with a second factor gets none
      clearAuthData();
      authData.value = null;

      // First do the standard login to set cookies/session
      const result = await securityClient.login({ userName: username, password, rememberMe } as LoginRequest);
      logger.debug("signIn - Cookie login completed:", result);

      if (!result.succeeded) {
        return result;
      }

      // Then get OAuth token for API calls (direct fetch, bypasses API client)
      // Request offline_access scope to get refresh_token for automatic token renewal
      logger.debug("signIn - Requesting token...");
      const tokenData = await fetchToken({
        grant_type: "password",
        username,
        password,
        scope: "offline_access",
      });

      if (tokenData) {
        authData.value = tokenData;
        storeAuthData(authData.value);
        logger.debug("signIn - Token saved:", authData.value);
      }

      // Load current user info
      const userInfo = await securityClient.getCurrentUser();
      if (userInfo) {
        if (authData.value && userInfo.userName) {
          // the token belongs to this user: another session in this browser must not pick it up
          authData.value = { ...authData.value, userName: userInfo.userName };
          storeAuthData(authData.value);
        }
        user.value = userInfo;
        sessionResolved.value = true;
        return result;
      }

      throw { succeeded: false };
    } catch (e: any) {
      logger.error("signIn failed:", e);

      // Extract human-readable error from ApiException.response (raw JSON from server)
      let error = e.message;
      if (e.response) {
        try {
          const body = JSON.parse(e.response);
          error = body.errorDescription || body.errors?.[0]?.description || body.error || error;
        } catch {
          // response is not JSON, keep e.message
        }
      }

      return { succeeded: false, error, status: e.status };
    } finally {
      loading.value = false;
    }
  }

  async function signOut(): Promise<void> {
    logger.debug("signOut - Entry point");

    user.value = undefined;
    sessionResolved.value = true;

    // Clear stored auth data
    clearAuthData();
    authData.value = null;

    if (externalSignInStorage.value?.providerType) {
      await externalSignOut(externalSignInStorage.value.providerType);
    } else {
      securityClient.logout();
    }
  }

  let loadUserPromise: Promise<UserDetail> | null = null;

  async function loadUser(): Promise<UserDetail> {
    // Deduplicate concurrent calls — reuse the in-flight promise
    if (loadUserPromise) {
      return loadUserPromise;
    }

    loadUserPromise = (async () => {
      logger.debug("loadUser - Entry point");

      try {
        loading.value = true;
        performance.mark("vc:auth-start");

        // Only the user is loaded here. The access token is not part of the session check: its one consumer,
        // the AI agent, reads hasAccessToken to decide whether it is shown and asks getAccessToken() when it
        // talks to the chatbot.
        const userDetail = await securityClient.getCurrentUser();

        user.value = userDetail;
        sessionResolved.value = true;
        if (!userDetail?.userName) {
          // nobody is signed in: a stored token is left from a session that ended without a 401
          clearAuthData();
          authData.value = null;
        }
        performance.mark("vc:auth-done");
        logger.debug("User details loaded:", user.value);
      } catch (e: any) {
        logger.error("loadUser failed:", e);
        if (isAuthenticationFailure(e)) {
          // The platform's answer: not signed in.
          user.value = undefined;
          sessionResolved.value = true;
        }
        // Any other failure (5xx, dropped connection) says nothing about the session: the state is
        // left as it was, so a load that could not reach the platform never signs anyone out.
      } finally {
        loading.value = false;
        loadUserPromise = null;
      }

      return { ...user.value } as UserDetail;
    })();

    return loadUserPromise;
  }

  async function requestPasswordReset(loginOrEmail: string): Promise<RequestPasswordResult> {
    try {
      loading.value = true;
      await securityClient.requestPasswordReset(loginOrEmail);
      return { succeeded: true };
    } catch (e) {
      //TODO: log error
      return { succeeded: false, error: e as string };
    } finally {
      loading.value = false;
    }
  }

  async function changeUserPassword(oldPassword: string, newPassword: string): Promise<SecurityResult | undefined> {
    let result;

    try {
      loading.value = true;
      const command: ChangePasswordRequest = {
        oldPassword,
        newPassword,
      };

      result = await securityClient.changeCurrentUserPassword(command);
    } catch (e: any) {
      return { succeeded: false, errors: [e.message] } as SecurityResult;
    } finally {
      loading.value = false;
    }

    return result;
  }

  async function getLoginType() {
    let result: LoginType[] | null = null;
    try {
      result = await securityClient.getLoginTypes();
    } catch (e) {
      logger.error("getLoginType failed:", e);
      throw e;
    }

    return result;
  }

  // Buffer time in ms - refresh token this much before actual expiration
  const TOKEN_REFRESH_BUFFER_MS = 60 * 1000; // 60 seconds

  async function getAccessToken(): Promise<string | null> {
    logger.debug("getAccessToken - Entry point");

    // Load auth data from storage if not yet loaded
    if (!authData.value) {
      authData.value = readAuthData();
    }

    // a token stored for another user (left by an earlier session in this browser) is not this session's
    const owner = authData.value?.userName;
    if (owner && user.value?.userName && owner !== user.value.userName) {
      clearAuthData();
      authData.value = null;
    }

    // No auth data available
    if (!authData.value) {
      logger.debug("getAccessToken - No auth data available");
      return null;
    }

    // Check if token is expired or about to expire (with buffer)
    const now = Date.now();
    const expiresAt = authData.value.expires_at;
    const shouldRefresh = expiresAt ? now >= expiresAt - TOKEN_REFRESH_BUFFER_MS : false;

    logger.debug("getAccessToken - Token status:", {
      hasToken: !!authData.value.access_token,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : "not set",
      now: new Date(now).toISOString(),
      shouldRefresh,
      hasRefreshToken: !!authData.value.refresh_token,
    });

    if (shouldRefresh && authData.value.refresh_token) {
      logger.debug("getAccessToken - Token expired or expiring soon, attempting refresh");

      const tokenData = await fetchToken({
        grant_type: "refresh_token",
        refresh_token: authData.value.refresh_token,
        scope: "offline_access",
      });

      if (tokenData) {
        // Keep old refresh_token if new one not provided
        tokenData.refresh_token = tokenData.refresh_token ?? authData.value.refresh_token;
        authData.value = tokenData;
        storeAuthData(authData.value);
        logger.debug("getAccessToken - Token refreshed successfully, new expiry:", {
          expiresAt: tokenData.expires_at ? new Date(tokenData.expires_at).toISOString() : "not set",
        });
      } else {
        // Refresh failed - log error but return existing token (it might still work)
        // Don't clear auth data - let the API call fail naturally if token is truly invalid
        logger.warn("getAccessToken - Failed to refresh token, returning existing token");
      }
    }

    return authData.value?.access_token ?? authData.value?.token ?? null;
  }

  return {
    user: computed(() => user.value),
    loading: computed(() => loading.value),
    isAdministrator: computed(() => user.value?.isAdministrator),
    isAuthenticated,
    authState,
    loadUser,
    signIn,
    signOut,
    validateToken,
    validatePassword,
    resetPasswordByToken,
    requestPasswordReset,
    changeUserPassword,
    getLoginType,
    getAccessToken,
    hasAccessToken,
  };
}

// Single shared instance across the application: all callers of useUser() and
// useUserManagement() observe the same internals. createSharedComposable
// reference-counts subscribers via tryOnScopeDispose, but bootstrap calls
// useUserManagement() outside any component scope, and that no-scope subscriber is
// never decremented, so the singleton survives for the lifetime of the app.
/** @internal — shared singleton behind useUser/useUserManagement. Not public API. */
export const _sharedInternalUserLogic = createSharedComposable(_createInternalUserLogic);

export const useUser = (): UseUserReturn => {
  const internals = _sharedInternalUserLogic();
  return {
    user: internals.user,
    loading: internals.loading,
    isAuthenticated: internals.isAuthenticated,
    isAdministrator: internals.isAdministrator,
    loadUser: internals.loadUser,
    signOut: internals.signOut,
    getAccessToken: internals.getAccessToken,
    hasAccessToken: internals.hasAccessToken,
  };
};
