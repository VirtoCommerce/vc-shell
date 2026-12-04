<template>
  <div
    ref="rootRef"
    class="vc-two-factor-step"
  >
    <p
      v-if="!isFinal"
      class="vc-two-factor-step__subtitle"
    >
      <!-- the masked address is isolated so it keeps its own direction in a right-to-left sentence -->
      {{
        destination
          ? $t("LOGIN.MFA.SUBTITLE", { destination: `⁨${destination}⁩` })
          : $t("LOGIN.MFA.SUBTITLE_NO_DESTINATION")
      }}
    </p>

    <VcHint
      v-if="error"
      error
      role="alert"
      class="vc-two-factor-step__message"
    >
      {{ error }}
    </VcHint>
    <div
      aria-live="polite"
      class="vc-two-factor-step__notices"
    >
      <VcHint
        v-if="codeResent && !isFinal"
        class="vc-two-factor-step__message"
      >
        {{ $t("LOGIN.MFA.CODE_RESENT") }}
      </VcHint>
      <VcHint
        v-if="rememberMeIgnored && !isFinal"
        class="vc-two-factor-step__message"
      >
        {{ $t("LOGIN.MFA.REMEMBER_ME_IGNORED") }}
      </VcHint>
    </div>

    <VcForm
      v-if="!isFinal"
      class="tw-gap-5"
      @submit="submit"
    >
      <div dir="ltr">
        <VcInput
          v-model="code"
          :label="$t('LOGIN.MFA.CODE')"
          :placeholder="$t('LOGIN.MFA.CODE_PLACEHOLDER')"
          name="code"
          inputmode="numeric"
          autocomplete="one-time-code"
          required
          autofocus
          :disabled="verifying"
          @update:model-value="onInput"
          @keyup.enter="submit"
        />
      </div>

      <VcButton
        variant="primary"
        class="tw-w-full"
        icon="lucide-log-in"
        :disabled="!isComplete || sending"
        :loading="verifying"
        @click="submit"
      >
        {{ $t("LOGIN.BUTTON") }}
      </VcButton>
    </VcForm>

    <div class="vc-two-factor-step__links">
      <template v-if="!isFinal">
        <span
          v-if="resendSecondsLeft > 0"
          class="vc-two-factor-step__countdown"
        >
          {{ $t("LOGIN.MFA.RESEND_COUNTDOWN", { seconds: resendSecondsLeft }) }}
        </span>
        <VcButton
          v-else
          variant="link"
          type="button"
          :disabled="sending || verifying"
          @click="emit('resend')"
        >
          {{ $t("LOGIN.MFA.RESEND") }}
        </VcButton>
      </template>
      <VcButton
        variant="link"
        type="button"
        @click="emit('back')"
      >
        {{ $t("LOGIN.MFA.BACK") }}
      </VcButton>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, ref, watch } from "vue";
import { VcButton, VcForm, VcHint, VcInput } from "@ui/components";

export interface Props {
  /** Masked address the code went to */
  destination?: string;
  /** Message of the last failure */
  error?: string;
  /** The failure can't be fixed with another code: only "Back to sign in" is left */
  isFinal: boolean;
  codeResent: boolean;
  /** "Remember me" was checked: it has no effect on a sign-in with a code */
  rememberMeIgnored?: boolean;
  resendSecondsLeft: number;
  sending: boolean;
  verifying: boolean;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  verify: [code: string];
  resend: [];
  back: [];
}>();

const rootRef = ref<HTMLElement>();
const code = ref("");
const isComplete = computed(() => /^\d{6}$/.test(code.value));

function onInput(value: string | number | Date | null | undefined) {
  // no native maxlength: it would cut a pasted "123 456" before the separator is removed
  const digits = String(value ?? "")
    .replace(/\D/g, "")
    .slice(0, 6);
  if (digits !== code.value) code.value = digits;
}

function submit() {
  if (!isComplete.value || props.verifying || props.sending) return;
  emit("verify", code.value);
}

function focusCode() {
  nextTick(() => rootRef.value?.querySelector<HTMLInputElement>('input[name="code"]')?.focus());
}

// a wrong code or a new one: the field is cleared for the next try
watch(
  () => [props.error, props.codeResent],
  ([error, codeResent]) => {
    if ((error || codeResent) && !props.isFinal) {
      code.value = "";
      focusCode();
    }
  },
);
</script>

<style lang="scss">
.vc-two-factor-step {
  @apply tw-flex tw-flex-col tw-gap-4;

  &__subtitle {
    @apply tw-text-sm tw-text-[color:var(--neutrals-600)];
  }

  &__notices {
    @apply tw-flex tw-flex-col tw-gap-2;
  }

  &__links {
    @apply tw-flex tw-flex-wrap tw-items-center tw-justify-between tw-gap-x-6 tw-gap-y-3;
  }

  &__countdown {
    @apply tw-text-sm tw-text-[color:var(--neutrals-500)];
    font-variant-numeric: tabular-nums;
  }
}
</style>
