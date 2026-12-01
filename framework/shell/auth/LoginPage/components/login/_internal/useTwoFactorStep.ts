import { computed, onScopeDispose, readonly, ref } from "vue";
import { requestTwoFactorCode, verifyTwoFactorCode, type ITwoFactorError } from "@shell/auth/sign-in/twoFactorSignIn";
import { isRetryableTwoFactorError } from "@shell/auth/utils";

/**
 * State of the sign-in code step that follows a password the platform answered with `requiresTwoFactor`.
 * The password is kept only to ask for another code, and forgotten when the step ends.
 */
export function useTwoFactorStep() {
  const active = ref(false);
  const token = ref<string>();
  const destination = ref<string>();
  const error = ref<ITwoFactorError>();
  const codeResent = ref(false);
  const sending = ref(false);
  const verifying = ref(false);
  const resendSecondsLeft = ref(0);
  // a code was accepted: the session exists and the page is on its way out
  const done = ref(false);

  let credentials: { username: string; password: string } | undefined;
  // bumped by cancel(): an answer that arrives for an earlier step is dropped
  let generation = 0;
  let resendDeadline = 0;
  let timer: ReturnType<typeof setInterval> | undefined;

  const isFinal = computed(() => !!error.value && !isRetryableTwoFactorError(error.value));
  const usable = () => active.value && !done.value && !isFinal.value && !!credentials && !!token.value;

  function stopCountdown() {
    if (timer) clearInterval(timer);
    timer = undefined;
  }

  function tick() {
    resendSecondsLeft.value = Math.max(0, Math.ceil((resendDeadline - Date.now()) / 1000));
    if (!resendSecondsLeft.value) stopCountdown();
  }

  function startCountdown(seconds: number | undefined) {
    stopCountdown();
    if (!seconds) {
      resendSecondsLeft.value = 0;
      return;
    }
    resendDeadline = Date.now() + seconds * 1000;
    tick();
    timer = setInterval(tick, 1000);
  }

  async function begin(username: string, password: string): Promise<ITwoFactorError | undefined> {
    cancel();
    sending.value = true;
    try {
      const result = await requestTwoFactorCode(username, password);
      if (!result.ok) return { code: result.code, status: result.status };
      credentials = { username, password };
      token.value = result.challenge.twoFactorToken;
      destination.value = result.challenge.destination;
      active.value = true;
      startCountdown(result.challenge.resendSecondsRemaining);
      return undefined;
    } finally {
      sending.value = false;
    }
  }

  async function resend(): Promise<void> {
    if (!usable() || sending.value || verifying.value || resendSecondsLeft.value > 0) return;
    const { username, password } = credentials!;
    const current = generation;
    error.value = undefined;
    codeResent.value = false;
    sending.value = true;
    try {
      const result = await requestTwoFactorCode(username, password);
      if (current !== generation) return;
      if (!result.ok) {
        error.value = { code: result.code, status: result.status };
        return;
      }
      token.value = result.challenge.twoFactorToken;
      destination.value = result.challenge.destination ?? destination.value;
      codeResent.value = true;
      startCountdown(result.challenge.resendSecondsRemaining);
    } finally {
      if (current === generation) sending.value = false;
    }
  }

  async function verify(code: string): Promise<boolean> {
    if (!usable() || sending.value || verifying.value) return false;
    const current = generation;
    error.value = undefined;
    codeResent.value = false;
    verifying.value = true;
    try {
      const result = await verifyTwoFactorCode(token.value!, code);
      if (current !== generation) return false;
      if (!result.ok) {
        error.value = { code: result.code, status: result.status };
        return false;
      }
      done.value = true;
      credentials = undefined;
      stopCountdown();
      return true;
    } catch {
      if (current === generation) error.value = {};
      return false;
    } finally {
      if (current === generation) verifying.value = false;
    }
  }

  function cancel() {
    generation++;
    verifying.value = false;
    sending.value = false;
    stopCountdown();
    credentials = undefined;
    active.value = false;
    done.value = false;
    token.value = undefined;
    destination.value = undefined;
    error.value = undefined;
    codeResent.value = false;
    resendSecondsLeft.value = 0;
  }

  onScopeDispose(stopCountdown);

  return {
    active: readonly(active),
    destination: readonly(destination),
    error: readonly(error),
    isFinal,
    codeResent: readonly(codeResent),
    sending: readonly(sending),
    verifying: readonly(verifying),
    resendSecondsLeft: readonly(resendSecondsLeft),
    begin,
    resend,
    verify,
    cancel,
  };
}
