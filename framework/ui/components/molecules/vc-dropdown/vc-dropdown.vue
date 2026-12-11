<template>
  <div class="vc-dropdown">
    <!--
      Passive container: the trigger control lives inside the slot (a real
      button that calls `toggle`). Making this wrapper a role="button"/tabindex
      element on top of that produced nested interactive controls
      (WCAG 4.1.2 / nested-interactive) and a duplicate tab stop.
      ARIA state (aria-expanded/haspopup/controls) is exposed to the slot via
      `is-active` / `panel-id` so consumers can bind it on their own control.
    -->
    <div
      v-if="$slots.trigger"
      ref="referenceEl"
      class="vc-dropdown__trigger"
    >
      <slot
        name="trigger"
        :is-active="isOpen"
        :toggle="toggle"
        :open="open"
        :close="close"
        :panel-id="panelId"
        :item-id="itemId"
      />
    </div>

    <Teleport
      :to="teleportTarget"
      defer
      :disabled="!shouldTeleport"
    >
      <Transition
        name="vc-dropdown-transition"
        appear
      >
        <div
          v-if="isOpen || forceMount"
          v-show="isOpen"
          :id="panelId"
          ref="floatingEl"
          v-on-click-outside="outsideClickBinding"
          :inert="!isOpen || undefined"
          class="vc-dropdown__dropdown"
          :style="{
            maxHeight: normalizedMaxHeight,
            ...panelStyle,
          }"
          :class="panelClasses"
          :role="role"
          :aria-label="ariaLabel"
          :aria-activedescendant="combobox ? undefined : activeDescendantId"
          :tabindex="combobox ? -1 : 0"
          @keydown="onPanelKeydown"
          @mousedown="combobox && $event.preventDefault()"
        >
          <div
            class="vc-dropdown__content"
            :class="{ 'vc-dropdown__content--padded': padded }"
          >
            <slot name="header" />
            <slot
              name="items-container"
              :items="items"
              :close="close"
            >
              <div
                v-if="items.length"
                class="vc-dropdown__items-container"
              >
                <div
                  v-for="(item, index) in items"
                  :id="itemId(index)"
                  :key="getItemKey(item, index)"
                  class="vc-dropdown__item"
                  :class="{
                    'vc-dropdown__item--padded': padded,
                    'vc-dropdown__item--mobile': isMobile,
                    'vc-dropdown__item--active': isItemActive?.(item),
                    'vc-dropdown__item--focused': focusedIndex === index,
                  }"
                  :role="itemRole"
                  :aria-selected="role === 'listbox' ? !!isItemActive?.(item) : undefined"
                  :aria-disabled="isItemDisabled?.(item) || undefined"
                  @click="selectItem(item, index)"
                >
                  <slot
                    name="item"
                    :item="item"
                    :click="() => selectItem(item, index)"
                  >
                    {{ itemText?.(item) }}
                  </slot>
                </div>
              </div>
              <div
                v-else
                class="vc-dropdown__empty"
              >
                <slot name="empty">
                  {{ emptyText }}
                </slot>
              </div>
            </slot>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script lang="ts">
// Module-level counter: ids stay unique across instances and across separate Vue apps.
let dropdownPanelCounter = 0;
</script>

<script lang="ts" setup generic="T">
import { computed, nextTick, onBeforeUnmount, ref, watch, type Ref } from "vue";
import { vOnClickOutside } from "@vueuse/components";
import { useFloatingPosition, type FloatingOffset, useTeleportTarget } from "@ui/composables";
import type { Placement } from "@floating-ui/vue";
import { useResponsive } from "@framework/core/composables/useResponsive";
import { panelAnchorRegistry } from "@ui/components/molecules/vc-popover/panel-anchor-registry";

export type DropdownRole = "menu" | "listbox";
export type DropdownCloseReason = "outside" | "escape" | "action";

export interface VcDropdownProps<T> {
  modelValue?: boolean;
  items?: T[];
  emptyText?: string;
  itemText?: (item: T) => string;
  isItemActive?: (item: T) => boolean;
  /** A disabled item stays in the list and reachable by the arrow keys, but cannot be chosen. */
  isItemDisabled?: (item: T) => boolean;
  itemKey?: (item: T, index: number) => string | number;
  floating?: boolean;
  teleport?: boolean;
  teleportTo?: string | HTMLElement;
  placement?: Placement;
  variant?: "default" | "secondary";
  offset?: FloatingOffset;
  maxHeight?: number | string;
  role?: DropdownRole;
  closeOnClickOutside?: boolean;
  closeOnEscape?: boolean;
  closeOnSelect?: boolean;
  autoFocusPanel?: boolean;
  zIndex?: number;
  /** When true (default), applies compact menu padding and rounded item backgrounds.
   *  Set to false for rich content like notifications where items should span full width. */
  padded?: boolean;
  /** Accessible name for the dropdown panel (menu/listbox). Required for a named listbox. */
  ariaLabel?: string;
  /** Keep the panel content mounted (hidden and inert) while closed. */
  forceMount?: boolean;
  /**
   * The trigger is a text field that keeps the focus while the panel is open (a combobox). The panel leaves
   * the tab order, a press on it does not take the focus from the field, and the field names the active
   * option itself (`aria-activedescendant` with the trigger slot's `itemId`; mark it with `isItemActive`).
   */
  combobox?: boolean;
}

const props = withDefaults(defineProps<VcDropdownProps<T>>(), {
  modelValue: false,
  items: () => [],
  emptyText: "",
  floating: false,
  placement: "bottom",
  variant: "default",
  maxHeight: 300,
  offset: () => ({
    mainAxis: 0,
    crossAxis: 0,
  }),
  role: "menu",
  closeOnClickOutside: true,
  closeOnEscape: true,
  closeOnSelect: false,
  autoFocusPanel: true,
  zIndex: 9300,
  padded: true,
  forceMount: false,
  combobox: false,
});

const emit = defineEmits<{
  (event: "update:modelValue", value: boolean): void;
  (event: "item-click", item: T): void;
  (event: "open"): void;
  (event: "close", reason: DropdownCloseReason): void;
}>();

defineSlots<{
  item?: (args: { item: T; click: () => void }) => unknown;
  empty?: () => unknown;
  trigger?: (args: {
    isActive: boolean;
    toggle: () => void;
    open: () => void;
    close: () => void;
    panelId: string;
    /** Id of the item at an index, for a combobox field's `aria-activedescendant` */
    itemId: (index: number) => string;
  }) => unknown;
  /** Content above the items, e.g. a title */
  header?: () => unknown;
  "items-container"?: (args: { items: T[]; close: () => void }) => unknown;
}>();

const panelId = `vc-dropdown-${++dropdownPanelCounter}`;

const { isMobile } = useResponsive();

const referenceEl = ref<HTMLElement | null>(null);
const floatingEl = ref<HTMLElement | null>(null);
const focusedIndex = ref(-1);

const { teleportTarget } = useTeleportTarget({
  to: computed(() => props.teleportTo),
});

const shouldTeleport = computed(() => props.teleport ?? props.floating);

const isOpen = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

// A closed force-mounted panel stays in the DOM; hiding it from floating-ui stops autoUpdate until it opens
const positionedEl = computed(() => (props.forceMount && !isOpen.value ? null : floatingEl.value));

const { x, y, resolvedPlacement, resolvedStrategy, update } = useFloatingPosition(referenceEl, positionedEl, {
  placement: computed(() => props.placement),
  strategy: computed(() => (props.floating ? "fixed" : "absolute")),
  offset: computed(() => props.offset),
  autoUpdate: computed(() => props.floating),
});

const panelClasses = computed(() => [
  {
    "vc-dropdown__dropdown--mobile": isMobile.value,
    "vc-dropdown__dropdown--floating": props.floating,
  },
  `vc-dropdown__dropdown--${props.variant}`,
  `vc-dropdown__dropdown--${resolvedPlacement.value}`,
]);

const panelStyle = computed(() => {
  if (!props.floating) {
    return {};
  }

  return {
    position: resolvedStrategy.value as "fixed" | "absolute",
    top: `${y.value ?? 0}px`,
    left: `${x.value ?? 0}px`,
    zIndex: props.zIndex,
    width: "max-content",
  };
});

const normalizedMaxHeight = computed(() => {
  if (!props.maxHeight) {
    return "";
  }

  return typeof props.maxHeight === "number" ? `${props.maxHeight}px` : props.maxHeight;
});

const itemRole = computed(() => (props.role === "listbox" ? "option" : "menuitem"));

const activeDescendantId = computed(() => {
  if (focusedIndex.value < 0 || focusedIndex.value >= props.items.length) {
    return undefined;
  }

  return itemId(focusedIndex.value);
});

// A popover opened from inside this panel is teleported out of it, yet belongs to it
const isChildPopover = (panel: Element) => {
  const anchor = panelAnchorRegistry.get(panel);
  return !!anchor && !!floatingEl.value?.contains(anchor);
};
const hasOpenChildPopover = () => Array.from(document.querySelectorAll(".vc-popover")).some(isChildPopover);

const outsideClickBinding: [(event: Event) => void, { ignore: Array<Ref<HTMLElement | null>> }] = [
  (event) => {
    const popover = (event.target as Element | null)?.closest?.(".vc-popover");
    if (popover && isChildPopover(popover)) return;
    if (props.closeOnClickOutside && isOpen.value) {
      closeByReason("outside");
    }
  },
  { ignore: [referenceEl] },
];

function syncFocusedIndex() {
  if (!props.items.length) {
    focusedIndex.value = -1;
    return;
  }

  const activeIndex = props.isItemActive ? props.items.findIndex((item) => props.isItemActive?.(item)) : -1;
  focusedIndex.value = activeIndex >= 0 ? activeIndex : 0;
}

function itemId(index: number) {
  return `${panelId}-item-${index}`;
}

function getItemKey(item: T, index: number) {
  return props.itemKey ? props.itemKey(item, index) : index;
}

function open() {
  if (isOpen.value) {
    return;
  }

  isOpen.value = true;
  emit("open");
}

function close() {
  closeByReason("action");
}

function closeByReason(reason: DropdownCloseReason) {
  if (!isOpen.value) {
    return;
  }

  isOpen.value = false;
  emit("close", reason);
}

function toggle() {
  if (isOpen.value) {
    closeByReason("action");
  } else {
    open();
  }
}

function selectItem(item: T, index: number) {
  if (props.isItemDisabled?.(item)) return;
  focusedIndex.value = index;
  emit("item-click", item);

  if (props.closeOnSelect) {
    closeByReason("action");
  }
}

function moveFocus(nextIndex: number) {
  const total = props.items.length;

  if (!total) {
    focusedIndex.value = -1;
    return;
  }

  const normalizedIndex = ((nextIndex % total) + total) % total;
  focusedIndex.value = normalizedIndex;
}

function onPanelKeydown(event: KeyboardEvent) {
  if (!isOpen.value) {
    return;
  }

  switch (event.key) {
    case "ArrowDown": {
      event.preventDefault();
      moveFocus(focusedIndex.value + 1);
      break;
    }
    case "ArrowUp": {
      event.preventDefault();
      moveFocus(focusedIndex.value - 1);
      break;
    }
    case "Home": {
      event.preventDefault();
      moveFocus(0);
      break;
    }
    case "End": {
      event.preventDefault();
      moveFocus(props.items.length - 1);
      break;
    }
    case "Enter":
    case " ": {
      if (focusedIndex.value < 0 || focusedIndex.value >= props.items.length) {
        return;
      }

      event.preventDefault();
      selectItem(props.items[focusedIndex.value], focusedIndex.value);
      break;
    }
    case "Escape": {
      if (!props.closeOnEscape || hasOpenChildPopover()) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      closeByReason("escape");
      break;
    }
    default:
      break;
  }
}

function onDocumentEscapeKeydown(event: KeyboardEvent) {
  // An open child popover takes this Escape; the next one closes the dropdown
  if (!props.closeOnEscape || !isOpen.value || event.key !== "Escape" || hasOpenChildPopover()) {
    return;
  }

  event.preventDefault();
  closeByReason("escape");
}

watch(
  () => isOpen.value,
  async (opened) => {
    // Always remove first to prevent accumulation
    document.removeEventListener("keydown", onDocumentEscapeKeydown);

    if (opened) {
      syncFocusedIndex();

      // A force-mounted panel was measured while display:none
      if (props.forceMount) {
        nextTick(() => update());
      }

      if (props.closeOnEscape) {
        document.addEventListener("keydown", onDocumentEscapeKeydown);
      }

      if (props.autoFocusPanel) {
        await nextTick();
        floatingEl.value?.focus();
      }
    }
  },
  { immediate: true },
);

watch(
  () => props.items,
  () => {
    if (isOpen.value) {
      syncFocusedIndex();
    }
  },
  { deep: true },
);

onBeforeUnmount(() => {
  document.removeEventListener("keydown", onDocumentEscapeKeydown);
});
</script>

<style lang="scss">
/* ── Transition ────────────────────────────────── */
.vc-dropdown-transition-enter-active {
  transition:
    opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1),
    transform 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}

.vc-dropdown-transition-leave-active {
  transition:
    opacity 0.12s ease-in,
    transform 0.12s ease-in;
}

.vc-dropdown-transition-enter-from {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}

.vc-dropdown-transition-leave-to {
  opacity: 0;
  transform: translateY(-2px) scale(0.99);
}

/* ── Placement-aware origins ──────────────────── */
.vc-dropdown__dropdown--top,
.vc-dropdown__dropdown--top-start,
.vc-dropdown__dropdown--top-end {
  &.vc-dropdown-transition-enter-from {
    transform: translateY(4px) scale(0.98);
  }

  &.vc-dropdown-transition-leave-to {
    transform: translateY(2px) scale(0.99);
  }
}

/* ── Component ─────────────────────────────────── */
.vc-dropdown {
  --vc-dropdown-bg: var(--additional-50);
  --vc-dropdown-text: var(--neutrals-950);
  --vc-dropdown-border: var(--neutrals-200);
  --vc-dropdown-accent: var(--neutrals-100);
  --vc-dropdown-accent-foreground: var(--neutrals-900);
  --vc-dropdown-divider: var(--neutrals-200);
  --vc-dropdown-trigger-focus-ring-width: 2px;
  --vc-dropdown-trigger-focus-ring-offset: 1px;
  --vc-dropdown-trigger-focus-ring-color: var(--primary-300);
  --vc-dropdown-trigger-flex: initial;
  --vc-dropdown-radius: 6px;
  --vc-dropdown-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);

  @apply tw-relative tw-flex tw-w-full tw-h-full;

  &__trigger {
    @apply tw-flex tw-items-center tw-justify-center;
    flex: var(--vc-dropdown-trigger-flex);

    &:focus-visible {
      @apply tw-outline-none
        tw-ring-[length:var(--vc-dropdown-trigger-focus-ring-width)]
        tw-ring-offset-[length:var(--vc-dropdown-trigger-focus-ring-offset)]
        tw-ring-[color:var(--vc-dropdown-trigger-focus-ring-color)];
    }
  }

  // ── Panel (= DropdownMenuContent) ──────
  &__dropdown {
    @apply tw-w-full tw-overflow-auto tw-flex tw-flex-col tw-relative;
    background-color: var(--vc-dropdown-bg);

    &:focus {
      outline: none;
    }

    &--mobile {
      @apply tw-w-full;
      display: flex !important;
    }

    // Floating panels
    &--floating {
      border: 1px solid var(--vc-dropdown-border);
      border-radius: var(--vc-dropdown-radius);
      box-shadow: var(--vc-dropdown-shadow);
    }
  }

  // ── Content wrapper ───────────────────────────
  &__content {
    @apply tw-w-full tw-h-full;

    // Compact menu mode
    &--padded {
      padding: 4px; // p-1
    }
  }

  &__items-container {
    @apply tw-overflow-y-auto;
  }

  // ── Item (= DropdownMenuItem) ──────────
  &__item {
    @apply tw-relative tw-flex tw-items-center tw-select-none tw-text-sm tw-w-full tw-cursor-default;
    color: var(--vc-dropdown-text);
    transition: background-color 0.1s ease;

    &:hover {
      background-color: var(--vc-dropdown-accent);
      color: var(--vc-dropdown-accent-foreground);
    }

    // The keyboard cursor shows only on a keyboard-focused panel; a mouse-opened one gets hover alone
    &--active,
    .vc-dropdown__dropdown:focus-visible &--focused {
      background-color: var(--vc-dropdown-accent);
      color: var(--vc-dropdown-accent-foreground);
    }

    // Compact menu mode: rounded hover backgrounds + consistent padding
    &--padded {
      border-radius: 4px; // rounded-sm
      padding: 4px;
    }

    &--mobile:not(:last-of-type) {
      @apply tw-border-solid tw-border-b tw-border-b-[color:var(--vc-dropdown-divider)];
      border-radius: 0;
    }
  }

  &__empty {
    @apply tw-flex tw-justify-center tw-items-center tw-p-4 tw-text-sm;
    color: var(--neutrals-400);
  }
}
</style>
