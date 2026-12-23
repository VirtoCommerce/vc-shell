---
title: useWidgets
category: composables
group: services
---

# useWidgets

Provides access to the `IWidgetService` singleton for managing blade widget registrations and external widgets. This is the low-level composable for direct widget service interaction. It exposes the widget lifecycle API: registering widgets to specific blades, querying and updating registered widgets, and managing external (cross-module) widget registrations.

Also exports `provideWidgetService()` for framework-level initialization and `registerWidget()` / `registerExternalWidget()` for global pre-registration before the service is created.

## When to Use

- When you need low-level access to the widget service (register, unregister, query widgets)
- When building framework infrastructure that manages widget lifecycles
- When pre-registering widgets from a module's `install()` function before the component tree exists
- When NOT to use: for typical blade widget work, prefer `useBladeWidgets()` which handles lifecycle automatically. For widget-side logic (badge, refresh), use headless widgets.

## Quick Start

```typescript
import { useWidgets } from "@vc-shell/framework";

const widgetService = useWidgets();

// Query all widgets registered for a specific blade
const widgets = widgetService.getWidgets("order-details");

// Query external widgets contributed by other modules
const externalWidgets = widgetService.getExternalWidgetsForBlade("order-details");
```

## API

### Parameters

None.

### Returns (`IWidgetService`)

| Property / Method            | Type                                                                                           | Description                                                                                  |
| ---------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `registerWidget`             | `(widget: IWidget, bladeId: string) => void`                                                   | Registers a widget for a specific blade. The widget will appear in that blade's widget area. |
| `unregisterWidget`           | `(widgetId: string, bladeId: string) => void`                                                  | Removes a widget from a blade by ID.                                                         |
| `getWidgets`                 | `(bladeId: string) => IWidget[]`                                                               | Returns all widgets registered for a specific blade.                                         |
| `updateWidget`               | `({ id, bladeId, widget }: { id: string; bladeId: string; widget: Partial<IWidget> }) => void` | Updates properties of a registered widget (trigger, badge, etc.).                            |
| `getExternalWidgetsForBlade` | `(bladeId: string) => IExternalWidgetRegistration[]`                                           | Gets external widgets that target a specific blade (registered by other modules).            |
| `getAllExternalWidgets`      | `() => IExternalWidgetRegistration[]`                                                          | Gets all registered external widgets across all modules.                                     |
| `cloneWidget`                | `<T extends IWidget \| IExternalWidgetRegistration>(widget: T) => T`                           | Returns a deep-ish clone of a widget or external widget registration.                        |

### Additional Exports

| Export                                 | Description                                                                                                                                                                                                            |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provideWidgetService()`               | Creates and provides the widget service via Vue injection. Idempotent -- returns existing service if already provided. Cleans up via `onScopeDispose`.                                                                 |
| `registerWidget(widget, bladeId)`      | Global pre-registration. Widgets registered this way are picked up when `provideWidgetService()` creates the service. Use in module `install()`. Pass a blade name to show the widget on every instance of that blade. |
| `registerExternalWidget(registration)` | Global pre-registration for cross-module widgets. These widgets are rendered in blades owned by other modules.                                                                                                         |

<!-- internal:start -->

## How It Works

The widget system has three layers:

1. **Pre-registration** (`registerWidget`, `registerExternalWidget`): Module `install()` functions call these global functions before the component tree exists. Registrations are stored in a module-level queue.

2. **Service creation** (`provideWidgetService()`): Called once in VcApp. Creates the service, drains the pre-registration queue, and provides the service via Vue injection.

3. **Runtime access** (`useWidgets()`): Components inject the service and use it to query or modify widget state.

The service stores widget registrations per blade and returns cloned widget definitions on query. It does not track active/expanded/focused state.

<!-- internal:end -->

## Recipe: Pre-Registering a Widget from a Module

```typescript
// my-module/index.ts
import { registerWidget } from "@vc-shell/framework";
import { markRaw } from "vue";
import OrderStatusWidget from "./widgets/OrderStatusWidget.vue";

export default {
  install() {
    registerWidget(
      {
        id: "order-status",
        title: "Order Status",
        component: markRaw(OrderStatusWidget),
        icon: "fas fa-clipboard-check",
      },
      "OrderDetails", // blade name (from defineBlade); the widget appears on every open instance of it
    );
  },
};
```

## Recipe: Cross-Module Widget Extension

A shipping module can add a widget to the order module's detail blade:

```typescript
// shipping-module/index.ts
import { registerExternalWidget } from "@vc-shell/framework";
import { markRaw } from "vue";
import ShippingTracker from "./widgets/ShippingTracker.vue";

export default {
  install() {
    registerExternalWidget({
      id: "shipping-tracker",
      targetBlades: ["OrderDetails"], // blade names from other modules
      component: markRaw(ShippingTracker),
      title: "Shipping",
    });
  },
};
```

The widget component reads the blade's data with [`injectBladeContext()`](../bladeContext/), since it renders inside the blade. `isVisible` runs before the component exists, so a function form receives `(blade, ctx)`: the blade descriptor and the blade context.

```typescript
registerExternalWidget({
  id: "shipping-tracker",
  targetBlades: ["OrderDetails"],
  component: markRaw(ShippingTracker),
  // the blade calls defineBladeContext({ item })
  isVisible: (_blade, ctx) => (ctx.item as Order | undefined)?.status === "Shipped",
});
```

Static props for the widget component go in `props`; there is no need to wrap the component to pass them:

```typescript
registerExternalWidget({
  id: "price-history",
  targetBlades: ["ProductDetails"],
  component: markRaw(PriceHistoryWidget),
  props: { group: "retail" },
});
```

The blade's own widgets come first, in the order the blade declares them. Widgets from other modules follow, ordered by `priority` (lower first, default `0`) and then by `id`, so the order does not depend on which module loads first. Give a widget a negative `priority` to place it ahead of other modules' widgets:

```typescript
registerExternalWidget({
  id: "mfa-mode",
  targetBlades: ["UserDetails"],
  component: markRaw(MfaModeWidget),
  priority: -1,
});
```

This is the default order. Once the user rearranges the blade's widgets, their layout wins.

A headless widget registered by blade name has no component to inject from, so its `onClick` and a function `disabled` receive `(blade, ctx)` too:

```typescript
registerWidget(
  {
    id: "invoice",
    title: "Invoice",
    headless: {
      icon: "lucide-receipt",
      disabled: (_blade, ctx) => !ctx.item,
      onClick: (_blade, ctx) => openInvoice((ctx.item as Order).id),
    },
  },
  "OrderDetails",
);
```

## Recipe: Listing All Widgets for a Blade

```vue
<script setup lang="ts">
import { useWidgets } from "@vc-shell/framework";
import { computed } from "vue";

const props = defineProps<{ bladeId: string }>();
const widgetService = useWidgets();

const bladeWidgets = computed(() => widgetService.getWidgets(props.bladeId));
const externalWidgets = computed(() => widgetService.getExternalWidgetsForBlade(props.bladeId));

const allWidgets = computed(() => [...bladeWidgets.value, ...externalWidgets.value]);
</script>
```

## Tips

- **Use `markRaw` for widget components.** Widget components stored in the registry should be wrapped with `markRaw()` to prevent Vue from making them reactive, which causes warnings and unnecessary overhead.
- **Prefer `useBladeWidgets()` for typical blade work.** It handles registration/unregistration tied to the blade lifecycle automatically. Only use `useWidgets()` when you need direct access to the global service.
- **`provideWidgetService()` is idempotent.** Calling it multiple times in the same component tree returns the same service instance. This is safe for nested module structures.
- **Widget IDs must be globally unique.** Since widgets can be registered from multiple modules targeting the same blade, use descriptive, namespaced IDs like `'shipping-tracker'` rather than generic names like `'status'`.

## Related

- [useBladeWidgets](../useBladeWidgets/index.docs.md) -- lifecycle-managed widget registration for blades (preferred API)
- `framework/core/services/widget-service.ts` -- underlying service implementation
