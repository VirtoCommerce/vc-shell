import { readonly, ref } from "vue";
import {
  isPasskeyOffered,
  isPasskeySupported,
  signInWithPasskey,
  type IPasskeyError,
} from "@shell/auth/sign-in/passkeys";

/**
 * The "Sign in with a passkey" button of the sign-in page: shown when the platform offers passkeys and the browser
 * can use them.
 */
export function usePasskeySignIn() {
  const available = ref(false);
  const busy = ref(false);

  async function load() {
    available.value = isPasskeySupported() && (await isPasskeyOffered());
  }

  /**
   * Signs in with a passkey. Resolves `true` once the session cookie is set, `undefined` when the user cancelled
   * the browser's prompt, or the error.
   */
  async function signIn(): Promise<true | undefined | IPasskeyError> {
    if (busy.value) return undefined;
    busy.value = true;
    try {
      const result = await signInWithPasskey();
      if (result.ok) return true;
      if ("cancelled" in result) return undefined;
      return { code: result.code, status: result.status };
    } finally {
      busy.value = false;
    }
  }

  return { available: readonly(available), busy: readonly(busy), load, signIn };
}
