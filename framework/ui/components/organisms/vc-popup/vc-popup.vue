<template>
  <TransitionRoot
    appear
    :show="isVisible"
    as="template"
    @after-leave="onAfterLeave"
  >
    <Dialog
      as="div"
      class="vc-popup"
      :aria-labelledby="popupTitleId"
      @close="handleDialogDismiss"
      @keydown.esc="handleEscapeKeydown"
    >
      <TransitionChild
        as="template"
        enter="vc-popup__transition-enter"
        enter-from="vc-popup__transition-enter-from"
        enter-to="vc-popup__transition-enter-to"
        leave="vc-popup__transition-leave"
        leave-from="vc-popup__transition-leave-from"
        leave-to="vc-popup__transition-leave-to"
      >
        <div class="vc-popup__overlay" />
      </TransitionChild>

      <div
        class="vc-popup__container"
        :class="{
          'vc-popup__container--desktop': !isMobileView,
          'vc-popup__container--mobile': isMobileView,
          'vc-popup__container--fullscreen': isFullscreen,
        }"
      >
        <div class="vc-popup__center">
          <TransitionChild
            as="template"
            enter="vc-popup__dialog-enter"
            enter-from="vc-popup__dialog-enter-from"
            enter-to="vc-popup__dialog-enter-to"
            leave="vc-popup__dialog-leave"
            leave-from="vc-popup__dialog-leave-from"
            leave-to="vc-popup__dialog-leave-to"
          >
            <DialogPanel
              class="vc-popup__panel"
              :class="[
                {
                  'vc-popup__panel--desktop': !isMobileView,
                  'vc-popup__panel--mobile': isMobileView,
                  'vc-popup__panel--fullscreen': isFullscreen,
                },
                modalWidth,
              ]"
            >
              <!-- The Close button sits beside the title, not inside it: the dialog is named
                   by `popupTitleId`, so a button inside that element appended its own label to
                   the name and every modal announced itself as "<title> Close" (VCST-5676). -->
              <div class="vc-popup__header">
                <DialogTitle
                  :id="popupTitleId"
                  as="h3"
                  class="vc-popup__title"
                >
                  <slot name="header">{{ title }}</slot>
                </DialogTitle>

                <button
                  v-if="closable"
                  type="button"
                  class="vc-popup__close-btn"
                  :aria-label="$t('COMPONENTS.ORGANISMS.VC_POPUP.CLOSE')"
                  @click="closeFromAction"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M7.27173 5.99939L11.1499 2.12967C11.3198 1.95981 11.4152 1.72943 11.4152 1.48922C11.4152 1.24901 11.3198 1.01863 11.1499 0.848777C10.9801 0.67892 10.7497 0.583496 10.5096 0.583496C10.2694 0.583496 10.0391 0.67892 9.86922 0.848777L6.00004 4.72752L2.13086 0.848777C1.96103 0.67892 1.73069 0.583496 1.49051 0.583496C1.25033 0.583496 1.01999 0.67892 0.850156 0.848777C0.680324 1.01863 0.584913 1.24901 0.584913 1.48922C0.584913 1.72943 0.680324 1.95981 0.850156 2.12967L4.72835 5.99939L0.850156 9.86912C0.765622 9.95298 0.698526 10.0527 0.652737 10.1627C0.606948 10.2726 0.583374 10.3905 0.583374 10.5096C0.583374 10.6286 0.606948 10.7465 0.652737 10.8565C0.698526 10.9664 0.765622 11.0662 0.850156 11.15C0.934 11.2346 1.03375 11.3017 1.14366 11.3475C1.25356 11.3933 1.37145 11.4168 1.49051 11.4168C1.60957 11.4168 1.72746 11.3933 1.83736 11.3475C1.94727 11.3017 2.04702 11.2346 2.13086 11.15L6.00004 7.27126L9.86922 11.15C9.95306 11.2346 10.0528 11.3017 10.1627 11.3475C10.2726 11.3933 10.3905 11.4168 10.5096 11.4168C10.6286 11.4168 10.7465 11.3933 10.8564 11.3475C10.9663 11.3017 11.0661 11.2346 11.1499 11.15C11.2345 11.0662 11.3016 10.9664 11.3473 10.8565C11.3931 10.7465 11.4167 10.6286 11.4167 10.5096C11.4167 10.3905 11.3931 10.2726 11.3473 10.1627C11.3016 10.0527 11.2345 9.95298 11.1499 9.86912L7.27173 5.99939Z"
                      fill="currentColor"
                    />
                  </svg>
                </button>
              </div>

              <div class="vc-popup__content">
                <VcIcon
                  v-if="variant !== 'default'"
                  :class="['vc-popup__icon', iconStyle]"
                  :icon="icon"
                />

                <div
                  class="vc-popup__content-inner"
                  :class="{
                    'vc-popup__content-inner--grow': isMobileView,
                  }"
                >
                  <div
                    class="vc-popup__content-wrapper"
                    :class="{ 'vc-popup__content-wrapper--full': isFullscreen }"
                  >
                    <slot name="content"></slot>
                  </div>
                </div>
              </div>
              <div
                v-if="$slots.footer"
                class="vc-popup__footer"
              >
                <slot
                  name="footer"
                  :close="closeFromAction"
                >
                  <VcButton
                    class="vc-popup__close-button"
                    @click="closeFromAction"
                  >
                    {{ $t("COMPONENTS.ORGANISMS.VC_POPUP.CLOSE") }}
                  </VcButton>
                </slot>
              </div>
            </DialogPanel>
          </TransitionChild>
        </div>
      </div>
    </Dialog>
  </TransitionRoot>
</template>
<script lang="ts">
// Module-level counter: ids stay unique across instances and across separate Vue apps.
let popupTitleCounter = 0;
</script>
<!-- eslint-disable @typescript-eslint/no-explicit-any -->
<script lang="ts" setup>
import { computed, ref, inject, watch } from "vue";
import { useResponsive } from "@framework/core/composables/useResponsive";
import { focusFallbackTarget, focusIfLoose } from "@core/utilities/focus";
import { PopupInstanceKey } from "@core/composables/usePopup/keys";
import { TransitionRoot, TransitionChild, Dialog, DialogPanel, DialogTitle } from "@headlessui/vue";
import { VcButton } from "@ui/components/atoms/vc-button";
import { VcIcon } from "@ui/components/atoms/vc-icon";

export type PopupVariant = "default" | "error" | "warning" | "success" | "info";
export type PopupCloseReason = "overlay" | "escape" | "action";

export interface Props {
  modelValue?: boolean;
  title?: string;
  closable?: boolean;
  variant?: PopupVariant;
  isMobileFullscreen?: boolean;
  isFullscreen?: boolean;
  modalWidth?: string;
  closeOnOverlay?: boolean;
  closeOnEscape?: boolean;
}

interface Emits {
  (event: "close", reason?: PopupCloseReason): void;
  (event: "update:modelValue", value: boolean): void;
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: undefined,
  closable: true,
  variant: "default",
  modalWidth: "tw-max-w-md",
  closeOnOverlay: undefined,
  closeOnEscape: undefined,
});

const emit = defineEmits<Emits>();

defineSlots<{
  header: (props: any) => any;
  content: (props: any) => any;
  footer: (props: { close: () => void }) => any;
}>();

const popupTitleId = `vc-popup-title-${++popupTitleCounter}`;

const { isMobile } = useResponsive();
const pendingDismissReason = ref<PopupCloseReason | null>(null);

const variantMeta: Record<Exclude<PopupVariant, "default">, { icon: string; className: string }> = {
  warning: { icon: "lucide-triangle-alert", className: "vc-popup__icon--warning" },
  error: { icon: "lucide-circle-alert", className: "vc-popup__icon--error" },
  success: { icon: "lucide-circle-check", className: "vc-popup__icon--success" },
  info: { icon: "lucide-info", className: "vc-popup__icon--info" },
};

// Opened imperatively through usePopup there is no modelValue, so the instance context
// drives visibility: `closing` flips first, the leave transition runs, `@after-leave`
// tells the container to unmount. Without that the dialog was torn out instantly and
// Headless UI never restored focus to the opener (VCST-5632).
const popupInstance = inject(PopupInstanceKey, undefined);

const isVisible = computed(() => {
  if (props.modelValue !== undefined) return props.modelValue;
  return !popupInstance?.closing.value;
});
// Headless UI restores focus only when it owns the unmount, which is not the case on the
// `v-model` path: the dialog closed and focus was left on `<body>`, so the next Tab restarted
// at the top of the document (WCAG 2.4.3, measured on VcScheduler's editor for VCST-5676).
// `usePopup` already does this for imperative popups; this covers the declarative ones.
let opener: HTMLElement | null = null;

watch(
  isVisible,
  (visible) => {
    if (!visible) return;
    const active = document.activeElement;
    opener = active instanceof HTMLElement && active !== document.body ? active : null;
  },
  // A popup can be mounted already open, in which case there is no transition to false→true
  // to listen for and the opener would never be captured.
  { immediate: true },
);

// Only once the leave transition has unmounted the panel: before that the dialog still holds
// focus, and `focusIfLoose` would correctly decline and leave nothing behind it.
function onAfterLeave(): void {
  popupInstance?.finalize();

  const target = opener;
  opener = null;
  focusIfLoose(() => (target?.isConnected ? target : focusFallbackTarget()));
}

const canCloseOnOverlay = computed(() => props.closeOnOverlay ?? props.closable);
const canCloseOnEscape = computed(() => props.closeOnEscape ?? props.closable);

const icon = computed(() => {
  if (props.variant === "default") {
    return "";
  }

  return variantMeta[props.variant].icon;
});

const iconStyle = computed(() => {
  if (props.variant === "default") {
    return "";
  }

  return variantMeta[props.variant].className;
});

const isMobileView = computed(() => isMobile.value && props.isMobileFullscreen);

function emitClose(reason: PopupCloseReason): void {
  emit("update:modelValue", false);
  emit("close", reason);
}

function closeFromAction(): void {
  if (!props.closable) {
    return;
  }

  emitClose("action");
}

function handleEscapeKeydown(event: KeyboardEvent): void {
  // Always consume Escape while open so it does not leak to the nav-root blade
  // Esc shortcut (which skips when event.defaultPrevented). This preventDefault
  // also suppresses Headless UI's internal window-level close(), so we must own
  // the close decision here instead of relying on the Dialog's @close emit.
  event.preventDefault();

  if (!canCloseOnEscape.value) {
    return;
  }

  emitClose("escape");
}

function handleDialogDismiss(): void {
  const reason = pendingDismissReason.value ?? "overlay";
  pendingDismissReason.value = null;

  if (reason === "overlay" && !canCloseOnOverlay.value) {
    return;
  }

  if (reason === "escape" && !canCloseOnEscape.value) {
    return;
  }

  emitClose(reason);
}
</script>

<style lang="scss">
:root {
  --vc-popup-border-radius: var(--popup-border-radius, 6px);
  --vc-popup-shadow: var(--popup-shadow, var(--shadow-md));
  --vc-popup-overlay-blur: var(--popup-overlay-blur, var(--overlay-blur));

  // Deprecated aliases (prefer --vc-popup-* variables for new themes)
  --popup-close-btn-bg: var(--neutrals-100);
  --popup-close-btn-bg-hover: color-mix(in srgb, var(--popup-close-btn-bg), #000 5%);
  --popup-header-color: var(--primary-700);
  --popup-content-text-color: var(--primary-700);
  --popup-warning-icon-color: var(--warning-500);
  --popup-error-icon-color: var(--danger-500);
  --popup-success-icon-color: var(--success-500);
  --popup-info-icon-color: var(--info-500);
  --popup-footer-separator: var(--neutrals-200);
  --popup-overlay: var(--popup-overlay-override, var(--overlay-bg));
  --popup-bg: var(--additional-50);
}

.vc-popup {
  &__overlay {
    @apply tw-fixed tw-inset-0;
    z-index: var(--z-critical-popup);
    background: var(--popup-overlay);
    backdrop-filter: blur(var(--vc-popup-overlay-blur));
    -webkit-backdrop-filter: blur(var(--vc-popup-overlay-blur));
  }

  &__container {
    @apply tw-fixed tw-inset-0 tw-overflow-y-auto;
    z-index: var(--z-critical-popup);

    &--desktop {
      @apply tw-p-4;
    }

    &--mobile {
      @apply tw-p-0;
    }

    &--fullscreen {
      @apply tw-p-0 tw-overflow-hidden;
    }
  }

  &__center {
    @apply tw-flex tw-min-h-full tw-items-center tw-justify-center tw-text-center;
  }

  &__panel {
    @apply tw-w-full tw-transform tw-overflow-hidden tw-text-start tw-align-middle tw-transition-all;
    border-radius: var(--vc-popup-border-radius);
    background: var(--popup-bg);
    box-shadow: var(--vc-popup-shadow);

    &--desktop {
      @apply tw-flex tw-flex-col [max-height:calc(100vh-40px)];
    }

    &--mobile {
      @apply tw-max-w-full tw-h-[100dvh] tw-rounded-none tw-flex tw-flex-col;
    }

    &--fullscreen {
      @apply tw-h-[100dvh] tw-max-h-[100dvh] tw-w-screen tw-max-w-none tw-rounded-none #{!important};
    }
  }

  &__header {
    @apply tw-flex tw-items-center tw-gap-4 tw-px-6 tw-py-5;
  }

  // Keeps its own flex row so a #header slot with several children lays out as it did
  // when the title element was the header.
  &__title {
    @apply tw-text-lg tw-font-semibold tw-leading-5 tw-text-[var(--popup-header-color)] tw-flex tw-min-w-0 tw-items-center tw-gap-4;
  }

  &__close-btn {
    @apply tw-h-[26px] tw-w-[26px] tw-bg-[var(--popup-close-btn-bg)] tw-rounded-[4px] tw-inline-flex tw-items-center tw-justify-center tw-ms-auto tw-shrink-0 hover:tw-bg-[var(--popup-close-btn-bg-hover)] tw-outline-none tw-ring-offset-2 tw-ring-offset-transparent focus-visible:tw-ring-2 focus-visible:tw-ring-[var(--primary-300)];
  }

  &__content {
    @apply tw-flex tw-w-full tw-min-h-0 tw-grow tw-gap-5 tw-px-6 tw-pb-5 tw-pt-3;
  }

  &__panel--fullscreen &__content {
    @apply tw-p-0 tw-overflow-hidden tw-h-full;
  }

  &__content-inner {
    @apply tw-text-sm tw-font-normal tw-leading-5 tw-text-[var(--popup-content-text-color)] tw-flex tw-items-center tw-flex-auto tw-overflow-y-auto [word-break:break-word];

    &--grow {
      @apply tw-grow;
    }
  }

  &__panel--fullscreen &__content-inner {
    @apply tw-overflow-hidden tw-h-full tw-items-stretch;
  }

  &__content-wrapper {
    @apply tw-flex tw-flex-auto tw-self-center tw-min-h-0 tw-max-h-[-webkit-fill-available] tw-max-h-[-moz-available];

    &--full {
      @apply tw-h-full;
    }
  }

  &__panel--fullscreen &__content-wrapper {
    @apply tw-self-stretch tw-h-full tw-overflow-hidden tw-flex-col;
    min-width: 0;
  }

  &__footer {
    @apply tw-flex tw-items-center tw-px-6 tw-py-5 tw-border-t tw-border-t-[var(--popup-footer-separator)] tw-border-solid;
  }

  &__close-button {
    @apply tw-ms-auto;
  }

  &__icon {
    @apply tw-self-center tw-text-[40px];

    &--warning {
      @apply tw-text-[var(--popup-warning-icon-color)];
    }

    &--error {
      @apply tw-text-[var(--popup-error-icon-color)];
    }

    &--success {
      @apply tw-text-[var(--popup-success-icon-color)];
    }

    &--info {
      @apply tw-text-[var(--popup-info-icon-color)];
    }
  }

  &__transition-enter {
    @apply tw-duration-300 tw-ease-out;
  }

  &__transition-enter-from {
    @apply tw-opacity-0;
  }

  &__transition-enter-to {
    @apply tw-opacity-100;
  }

  &__transition-leave {
    @apply tw-duration-200 tw-ease-in;
  }

  &__transition-leave-from {
    @apply tw-opacity-100;
  }

  &__transition-leave-to {
    @apply tw-opacity-0;
  }

  &__dialog-enter {
    @apply tw-duration-300 tw-ease-out;
  }

  &__dialog-enter-from {
    @apply tw-opacity-0 tw-scale-95;
  }

  &__dialog-enter-to {
    @apply tw-opacity-100 tw-scale-100;
  }

  &__dialog-leave {
    @apply tw-duration-200 tw-ease-in;
  }

  &__dialog-leave-from {
    @apply tw-opacity-100 tw-scale-100;
  }

  &__dialog-leave-to {
    @apply tw-opacity-0 tw-scale-95;
  }
}
</style>
