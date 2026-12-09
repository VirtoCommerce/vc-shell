<template>
  <WidgetContainerMobile
    v-if="visibleWidgets.length > 0 && isMobile"
    :widgets="visibleWidgets"
    :blade-id="normalizedBladeId"
    :blade-name="rawBladeName"
  />
  <WidgetContainerDesktop
    v-else-if="visibleWidgets.length > 0"
    :widgets="visibleWidgets"
    :blade-id="normalizedBladeId"
    :blade-name="rawBladeName"
  />
</template>

<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, shallowReactive, watch } from "vue";
import { useResponsive } from "@framework/core/composables/useResponsive";
import { useWidgets } from "@core/composables/useWidgets";
import WidgetContainerDesktop from "@ui/components/organisms/vc-blade/_internal/widgets/WidgetContainerDesktop.vue";
import WidgetContainerMobile from "@ui/components/organisms/vc-blade/_internal/widgets/WidgetContainerMobile.vue";
import { BladeDescriptorKey } from "@core/blade-navigation/types";
import { BladeContextKey } from "@framework/injection-keys";
import { IWidget } from "@core/services/widget-service";
import { resolveVisibility } from "@ui/components/organisms/vc-blade/utils";
import { createLogger } from "@core/utilities";

interface Props {
  bladeId: string;
}

const props = defineProps<Props>();
const { isMobile } = useResponsive();
const logger = createLogger("widget-container");

const normalizedBladeId = computed(() => props.bladeId.toLowerCase());
const widgetService = useWidgets();

const descriptor = inject(BladeDescriptorKey, undefined);
const bladeContext = inject(BladeContextKey, undefined);

// ── External widget auto-resolution ─────────────────────────────────────────

const rawBladeName = computed(() => descriptor?.value.name ?? "");
const bladeName = computed(() => descriptor?.value.name?.toLowerCase() ?? "");
// Widgets this container added from other modules, with their priority
const registeredExternalWidgets = shallowReactive(new Map<string, number>());

function registerExternalWidgets() {
  if (!bladeName.value) return;

  const allExternalWidgets = widgetService.getAllExternalWidgets();

  const matchingWidgets = allExternalWidgets.filter(
    (widget) => widget.targetBlades?.some((t) => t.toLowerCase() === bladeName.value) ?? false,
  );

  matchingWidgets.forEach((externalWidget) => {
    if (registeredExternalWidgets.has(externalWidget.id)) return;

    try {
      widgetService.registerWidget(
        {
          id: externalWidget.id,
          component: externalWidget.component,
          props: externalWidget.props,
          isVisible: externalWidget.isVisible,
          title: externalWidget.title,
        },
        normalizedBladeId.value,
      );
      registeredExternalWidgets.set(externalWidget.id, externalWidget.priority ?? 0);
    } catch (error) {
      logger.error(`Failed to register external widget '${externalWidget.id}':`, error);
    }
  });

  // Widgets registered by blade name (`registerWidget(widget, "OrderDetails")`) get a
  // per-instance copy, so triggers and refresh stay scoped to this blade instance.
  if (bladeName.value === normalizedBladeId.value) return;

  const ownWidgetIds = new Set(widgetService.getWidgets(normalizedBladeId.value).map((w) => w.id));

  widgetService.getWidgets(bladeName.value).forEach((widget) => {
    if (ownWidgetIds.has(widget.id) || registeredExternalWidgets.has(widget.id)) return;

    try {
      widgetService.registerWidget({ ...widget }, normalizedBladeId.value);
      registeredExternalWidgets.set(widget.id, 0);
    } catch (error) {
      logger.error(`Failed to register widget '${widget.id}' for blade '${bladeName.value}':`, error);
    }
  });
}

function unregisterExternalWidgets() {
  registeredExternalWidgets.forEach((_priority, widgetId) => {
    try {
      widgetService.unregisterWidget(widgetId, normalizedBladeId.value);
    } catch (error) {
      logger.error(`Failed to unregister external widget '${widgetId}':`, error);
    }
  });
  registeredExternalWidgets.clear();
}

onMounted(registerExternalWidgets);
// Remote modules can register their widgets after the blade opened
watch(
  () => [widgetService.getAllExternalWidgets().length, widgetService.getWidgets(bladeName.value).length],
  registerExternalWidgets,
);
onUnmounted(unregisterExternalWidgets);

// ── Standard widget rendering ───────────────────────────────────────────────

// Modules load in parallel, so the registry holds widgets in arrival order. The blade's own widgets
// come first as declared, then the others by priority and id.
const widgets = computed(() => {
  const all = widgetService.getWidgets(normalizedBladeId.value);
  const own = all.filter((w) => !registeredExternalWidgets.has(w.id));
  const external = all
    .filter((w) => registeredExternalWidgets.has(w.id))
    .sort(
      (a, b) =>
        registeredExternalWidgets.get(a.id)! - registeredExternalWidgets.get(b.id)! ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  return [...own, ...external];
});

const visibleWidgets = computed(() =>
  widgets.value.filter((widget: IWidget) =>
    resolveVisibility(widget.isVisible, descriptor?.value, bladeContext?.value),
  ),
);
</script>
