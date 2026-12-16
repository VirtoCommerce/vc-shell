<template>
  <!-- Skeleton mode -->
  <div
    v-if="bladeLoading"
    class="vc-textarea vc-textarea--skeleton"
  >
    <VcSkeleton
      v-if="label"
      variant="block"
      :width="60 + (label?.length || 0) * 4"
      :height="11"
    />
    <VcSkeleton
      variant="block"
      width="100%"
      :height="120"
    />
  </div>

  <!-- Normal mode -->
  <div
    v-else
    class="vc-textarea"
    :class="{
      'vc-textarea--error': invalid,
      'vc-textarea--disabled': resolvedDisabled,
      'vc-textarea--readonly': isReadonly,
      'vc-textarea--focus': isFocused,
    }"
  >
    <!-- Textarea label -->
    <VcLabel
      v-if="label"
      :id="labelId"
      :html-for="textareaId"
      class="vc-textarea__label"
      :required="required"
      :multilanguage="multilanguage"
      :current-language="currentLanguage"
      :error="invalid"
    >
      <span>{{ label }}</span>
      <template
        v-if="tooltip"
        #tooltip
      >
        <span>{{ tooltip }}</span>
      </template>
    </VcLabel>

    <!-- Textarea field -->
    <div class="vc-textarea__field-wrapper">
      <textarea
        :id="textareaId"
        ref="textareaRef"
        class="vc-textarea__field"
        :placeholder="placeholder"
        :value="modelValue"
        :disabled="resolvedDisabled"
        :readonly="isReadonly"
        :maxlength="maxlength"
        :aria-invalid="invalid || undefined"
        :aria-required="ariaRequired"
        :aria-describedby="ariaDescribedBy"
        :aria-labelledby="label ? labelId : undefined"
        :aria-label="!label ? ariaLabel : undefined"
        tabindex="0"
        @input="onInput"
        @focus="isFocused = true"
        @blur="isFocused = false"
      ></textarea>
    </div>

    <Transition
      name="slide-up"
      mode="out-in"
    >
      <div v-if="invalid && errorMessage">
        <slot name="error">
          <VcHint
            v-if="errorMessage"
            :id="errorId"
            class="vc-textarea__hint-error"
            :error="true"
          >
            {{ errorMessage }}
          </VcHint>
        </slot>
      </div>
      <div v-else>
        <slot name="hint">
          <VcHint
            v-if="hint"
            :id="hintId"
            class="vc-textarea__desc"
          >
            {{ hint }}
          </VcHint>
        </slot>
      </div>
    </Transition>
  </div>
</template>
<script lang="ts" setup>
import { computed, ref, type VNode } from "vue";
import { VcHint } from "@ui/components/atoms/vc-hint";
import { VcLabel } from "@ui/components/atoms/vc-label";
import { VcSkeleton } from "@ui/components/atoms/vc-skeleton";
import { useFormField } from "@ui/composables/useFormField";
import { useBladeLoading } from "@ui/composables/useBladeLoading";
import type { IFormFieldProps } from "@ui/types";

export interface Props extends IFormFieldProps {
  placeholder?: string;
  modelValue?: string;
  /** Helper text displayed below the textarea */
  hint?: string;
  maxlength?: string;
  multilanguage?: boolean;
  currentLanguage?: string;
  /** Accessible name for the textarea when no visible `label` is provided. */
  ariaLabel?: string;
  /**
   * Shows the value without letting the user change it. The text stays at full opacity and can be
   * focused, scrolled, selected and copied. `disabled` (own or from a `VcInputGroup`) wins over it.
   */
  readonly?: boolean;
}

export interface Emits {
  (event: "update:modelValue", value: string | undefined): void;
}

defineSlots<{
  error: (props: Record<string, never>) => VNode[];
  hint: (props: Record<string, never>) => VNode[];
}>();

const props = withDefaults(defineProps<Props>(), {
  name: "Field",
  readonly: false,
});

const bladeLoading = useBladeLoading();

const emit = defineEmits<Emits>();

const {
  fieldId: textareaId,
  labelId,
  errorId,
  hintId,
  invalid,
  resolvedDisabled,
  ariaRequired,
  ariaDescribedBy,
} = useFormField(props);

const isReadonly = computed(() => props.readonly && !resolvedDisabled.value);

const textareaRef = ref<HTMLTextAreaElement>();
const isFocused = ref(false);

function onInput(e: Event) {
  if (props.readonly) return;
  const newValue = (e.target as HTMLInputElement).value;
  emit("update:modelValue", newValue);
}

defineExpose({
  focus: () => textareaRef.value?.focus(),
});
</script>

<style lang="scss">
:root {
  --textarea-height: 120px;
  --textarea-border-color: var(--neutrals-300);
  --textarea-text-color: var(--neutrals-800);
  --textarea-border-radius: 6px;
  --textarea-background-color: transparent;
  --textarea-placeholder-color: var(--neutrals-400);

  // Error
  --textarea-text-color-error: var(--danger-500);
  --textarea-border-color-error: var(--danger-500);
  --textarea-error-ring-color: var(--danger-100);

  // Focus
  --textarea-border-color-focus: var(--primary-500);
  --textarea-focus-ring-color: var(--primary-100);

  // Disabled
  --textarea-disabled-text-color: var(--neutrals-500);
}

.vc-textarea {
  &--skeleton {
    @apply tw-flex tw-flex-col tw-gap-1.5;
  }

  &__label {
    @apply tw-mb-2;
  }

  &__field-wrapper {
    @apply tw-border tw-border-solid
      tw-border-[color:var(--textarea-border-color)]
      tw-rounded-[var(--textarea-border-radius)] tw-box-border
      tw-bg-[color:var(--textarea-background-color)] tw-flex tw-items-stretch
      tw-shadow-sm tw-transition-[color,box-shadow] tw-duration-150 tw-ease-in-out
      tw-outline-none;

    textarea {
      @apply tw-text-[color:var(--textarea-text-color)];
    }
  }

  &--error &__field-wrapper {
    @apply tw-border tw-border-solid tw-border-[color:var(--textarea-border-color-error)]
      tw-ring-[3px] tw-ring-[color:var(--textarea-error-ring-color)];
  }

  &--error &__field-wrapper textarea {
    @apply tw-text-[color:var(--textarea-text-color-error)];
  }

  &__hint-error {
    @apply tw-mt-1 [--hint-error-color:var(--textarea-text-color-error)];
  }

  &__desc {
    @apply tw-text-[color:var(--textarea-placeholder-color)] tw-mt-1;
  }

  &__field {
    @apply tw-w-full tw-resize-y tw-box-border tw-border-none tw-outline-none
      tw-min-h-32
      placeholder:tw-text-[color:var(--textarea-placeholder-color)]
      tw-px-3 tw-py-2 tw-bg-[color:var(--textarea-background-color)] tw-text-sm tw-rounded-[var(--textarea-border-radius)];

    &::-webkit-input-placeholder {
      @apply tw-text-[color:var(--textarea-placeholder-color)];
    }

    &::-moz-placeholder {
      @apply tw-text-[color:var(--textarea-placeholder-color)];
    }

    &::-ms-placeholder {
      @apply tw-text-[color:var(--textarea-placeholder-color)];
    }
  }

  &--disabled &__field-wrapper {
    @apply tw-opacity-50;
  }

  &--disabled &__field-wrapper,
  &--disabled &__field {
    @apply tw-cursor-not-allowed tw-pointer-events-none;
  }

  &--focus &__field-wrapper {
    @apply tw-border-[color:var(--textarea-border-color-focus)]
      tw-ring-[3px] tw-ring-[color:var(--textarea-focus-ring-color)]
      tw-outline-none;
  }

  /* Respond to aria-invalid on child textarea (future-proof for form systems) */
  &__field-wrapper:has(textarea[aria-invalid="true"]) {
    @apply tw-border-[color:var(--textarea-border-color-error)]
      tw-ring-[3px] tw-ring-[color:var(--textarea-error-ring-color)];
  }
}
</style>
