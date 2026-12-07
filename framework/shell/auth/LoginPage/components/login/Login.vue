<template>
  <VcAuthLayout
    :logo="customization.logo"
    :background="background"
    :title="twoFactor.active.value ? $t('LOGIN.MFA.TITLE') : title || $t('LOGIN.TITLE')"
    :subtitle="twoFactor.active.value ? '' : subtitle || $t('LOGIN.SUBTITLE')"
    class="vc-login-page"
  >
    <!-- Sign-in code: the platform asked for a second factor after the password -->
    <TwoFactorStep
      v-if="twoFactor.active.value"
      :destination="twoFactor.destination.value"
      :error="twoFactorErrorMessage"
      :is-final="twoFactor.isFinal.value"
      :code-resent="twoFactor.codeResent.value"
      :remember-me-ignored="form.rememberMe"
      :resend-seconds-left="twoFactor.resendSecondsLeft.value"
      :sending="twoFactor.sending.value"
      :verifying="twoFactor.verifying.value || loading"
      @verify="verifyCode"
      @resend="twoFactor.resend"
      @back="backToPassword"
    />

    <!-- SSO providers and a passkey -->
    <div
      v-else-if="loginProviders?.length || showPasskey"
      class="vc-login-page__providers"
    >
      <ExternalProviders
        v-if="loginProviders?.length"
        :providers="loginProviders"
      />

      <VcButton
        v-if="showPasskey"
        variant="secondary"
        class="vc-login-page__passkey tw-w-full"
        :class="{ 'tw-mt-4': loginProviders?.length }"
        icon="lucide-fingerprint"
        data-test-id="login-passkey"
        :loading="passkey.busy.value"
        :disabled="loading || twoFactor.sending.value"
        @click="signInWithPasskey"
      >
        {{ $t("LOGIN.PASSKEY.SIGN_IN") }}
      </VcButton>

      <div
        v-if="!ssoOnly"
        class="vc-login-page__separator-line"
      >
        {{ $t("LOGIN.OR") }}
      </div>
    </div>

    <!-- SSO-only error: no providers configured -->
    <VcHint
      v-if="ssoOnly && providersLoaded && !loginProviders?.length && !twoFactor.active.value"
      class="tw-mt-4 tw-text-danger-500"
    >
      {{ $t("LOGIN.SSO_NO_PROVIDERS_ERROR") }}
    </VcHint>

    <template v-if="!ssoOnly && !twoFactor.active.value">
      <VcForm
        class="tw-gap-5"
        @submit="login"
      >
        <Field
          v-slot="{ errorMessage, handleChange, errors }"
          :label="$t('LOGIN.FIELDS.LOGIN.LABEL')"
          name="username"
          :model-value="form.username"
          rules="required"
        >
          <VcInput
            ref="loginField"
            v-model="form.username"
            :label="$t('LOGIN.FIELDS.LOGIN.LABEL')"
            :placeholder="$t('LOGIN.FIELDS.LOGIN.PLACEHOLDER')"
            autocomplete="username"
            required
            :error="!!errors.length"
            :error-message="errorMessage"
            @update:model-value="handleChange"
          />
        </Field>

        <Field
          v-slot="{ errorMessage, handleChange, errors }"
          :label="$t('LOGIN.FIELDS.PASSWORD.LABEL')"
          name="password"
          :model-value="form.password"
          rules="required"
        >
          <VcInput
            ref="passwordField"
            v-model="form.password"
            :label="$t('LOGIN.FIELDS.PASSWORD.LABEL')"
            :placeholder="$t('LOGIN.FIELDS.PASSWORD.PLACEHOLDER')"
            type="password"
            autocomplete="current-password"
            required
            :error="!!errors.length"
            :error-message="errorMessage"
            @keyup.enter="login"
            @update:model-value="handleChange"
          />
        </Field>

        <VcCheckbox
          v-model="form.rememberMe"
          name="rememberMe"
          data-test-id="login-remember-me"
        >
          {{ $t("LOGIN.FIELDS.REMEMBER_ME.LABEL") }}
        </VcCheckbox>

        <VcButton
          variant="primary"
          class="tw-w-full"
          icon="lucide-log-in"
          :disabled="!isValid"
          :loading="loading || twoFactor.sending.value"
          @click="login"
        >
          {{ $t("LOGIN.BUTTON") }}
        </VcButton>

        <VcButton
          variant="link"
          class="tw-w-full tw-justify-center"
          type="button"
          @click="goToForgotPassword"
        >
          {{ $t("LOGIN.FORGOT_PASSWORD_BUTTON") }}
        </VcButton>
      </VcForm>

      <!-- Plugin extension point -->
      <ExtensionPoint
        name="auth:after-form"
        separator
        separator-class="tw-border-t tw-border-[color:var(--login-separator)] tw-border-solid tw-pb-5"
        wrapper-class="vc-login-page__separator"
      />

      <VcHint
        v-if="!signInResult.succeeded"
        class="tw-mt-4 tw-text-danger-500"
      >
        {{ signInResult.error }}
      </VcHint>
    </template>
  </VcAuthLayout>
</template>

<!-- eslint-disable @typescript-eslint/no-explicit-any -->
<script lang="ts" setup>
import { ref, reactive, computed, onMounted, type Ref } from "vue";
import { useRouter } from "vue-router";
import { useIsFormValid, Field, useForm } from "vee-validate";
import { useSettings } from "@core/composables";
import { useUserManagement } from "@core/composables/useUserManagement";
import { ExternalSignInProviderInfo, SignInResult } from "@core/api/platform";
import { default as ExternalProviders } from "@shell/auth/sign-in/external-providers.vue";
import { useExternalProvider } from "@shell/auth/sign-in/useExternalProvider";
import {
  resolveSafeRedirectPath,
  formatSignInError,
  formatTwoFactorError,
  formatPasskeyError,
} from "@shell/auth/utils";
import TwoFactorStep from "@shell/auth/LoginPage/components/login/_internal/TwoFactorStep.vue";
import { useTwoFactorStep } from "@shell/auth/LoginPage/components/login/_internal/useTwoFactorStep";
import { usePasskeySignIn } from "@shell/auth/LoginPage/components/login/_internal/usePasskeySignIn";
import { useI18n } from "vue-i18n";
import { ExtensionPoint } from "@core/plugins/extension-points";
import { createLogger } from "@core/utilities";
import { takeRedirectAfterLogin } from "@core/utilities/redirectAfterLogin";
import { VcAuthLayout, VcButton, VcCheckbox, VcForm, VcHint, VcInput } from "@ui/components";

const logger = createLogger("login-page");

export interface Props {
  logo?: string;
  background?: string;
  title?: string;
  subtitle?: string;
  ssoOnly?: boolean;
}

const props = defineProps<Props>();

const { t } = useI18n({ useScope: "global" });
const router = useRouter();

const { validateField } = useForm({ validateOnMount: false });
const { uiSettings, loading: customizationLoading } = useSettings();
const signInResult = ref({ succeeded: true }) as Ref<SignInResult & { status?: number; error?: any }>;
const { signIn, loading, user, loadUser } = useUserManagement();
const twoFactor = useTwoFactorStep();
const twoFactorErrorMessage = computed(() =>
  twoFactor.error.value ? formatTwoFactorError(twoFactor.error.value, t) : undefined,
);
const passkey = usePasskeySignIn();
// SSO-only sign-in keeps to the organization's providers
const showPasskey = computed(() => !props.ssoOnly && passkey.available.value);
const { getProviders } = useExternalProvider();
const isValid = useIsFormValid();
const loginProviders = ref<ExternalSignInProviderInfo[]>();
const providersLoaded = ref(false);

onMounted(async () => {
  void passkey.load();
  loginProviders.value = await getProviders();
  providersLoaded.value = true;
});

const customization = computed(() => ({
  logo: !customizationLoading.value ? uiSettings.value?.logo || props.logo : "",
}));

const form = reactive({
  username: "",
  password: "",
  // Off by default, as in the platform admin UI: a session cookie unless the user asks to be remembered.
  rememberMe: false,
});

const login = async () => {
  // the code is being requested for this password: a second click would ask the platform again
  if (!isValid.value || twoFactor.sending.value) return;

  signInResult.value.error = "";
  signInResult.value = (await signIn(form.username, form.password, form.rememberMe)) as SignInResult & {
    status?: number;
    error?: any;
  };

  if (signInResult.value.succeeded) {
    await finishSignIn();
    return;
  }

  // the password is right and the platform asks for the emailed code (an MFA module is installed and on)
  if (signInResult.value.requiresTwoFactor) {
    const error = await twoFactor.begin(form.username, form.password);
    if (!error) return;
    signInResult.value = { succeeded: false, error: formatTwoFactorError(error, t) };
    form.password = "";
    validateField("password");
    return;
  }

  // Error handling
  signInResult.value.error = formatSignInError(signInResult.value, t);

  form.password = "";
  validateField("password");
};

async function finishSignIn() {
  if (user.value?.passwordExpired) {
    await router.push({ name: "ChangePassword" });
    return;
  }
  await router.push(resolveSafeRedirectPath(takeRedirectAfterLogin()));
}

async function verifyCode(code: string) {
  if (!(await twoFactor.verify(code))) return;
  // the code set the session cookie; the user is loaded as after any sign-in
  await loadUser();
  if (!user.value) {
    // the platform didn't answer with the user (a 5xx, a dropped connection): the used code can't be sent
    // again, so the step ends and the password form says what happened
    twoFactor.cancel();
    form.password = "";
    signInResult.value = { succeeded: false, error: formatTwoFactorError({}, t) };
    return;
  }
  await finishSignIn();
}

async function signInWithPasskey() {
  signInResult.value = { succeeded: true };
  const result = await passkey.signIn();
  // the user closed the browser's prompt
  if (result === undefined) return;
  if (result !== true) {
    signInResult.value = { succeeded: false, error: formatPasskeyError(result, t) };
    return;
  }
  // the passkey set the session cookie; the user is loaded as after any sign-in
  await loadUser();
  if (!user.value) {
    signInResult.value = { succeeded: false, error: formatPasskeyError({}, t) };
    return;
  }
  await finishSignIn();
}

function backToPassword() {
  twoFactor.cancel();
  form.password = "";
  signInResult.value = { succeeded: true };
}

const goToForgotPassword = () => {
  router.push({ name: "ForgotPassword" });
};

logger.debug("Init login-page");
</script>

<style lang="scss">
:root {
  --login-separator: var(--secondary-200);
  --login-separator-text: var(--neutrals-400);
}

.vc-login-page {
  &__separator {
    @apply tw-mt-5;
  }

  &__separator-line {
    @apply tw-flex tw-items-center tw-text-center tw-text-xs tw-text-[color:var(--login-separator-text)]
      before:tw-content-[''] before:tw-flex-1 before:tw-border-b before:tw-border-b-[color:var(--login-separator)] before:tw-me-3
      after:tw-content-[''] after:tw-flex-1 after:tw-border-b after:tw-border-b-[color:var(--login-separator)] after:tw-ms-3;
    @apply tw-my-4;
  }
}
</style>
