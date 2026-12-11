import {
  createWidgetService,
  IWidgetService,
  registerWidget,
  registerExternalWidget,
  widgetBus,
} from "@core/services/widget-service";
import { WidgetServiceKey } from "@framework/injection-keys";
import { createLogger } from "@core/utilities";
import { createServiceRegistry } from "@core/composables/createServiceRegistry";

export type UseWidgetsReturn = IWidgetService;

const logger = createLogger("use-widgets");

const registry = createServiceRegistry<IWidgetService>({
  key: WidgetServiceKey,
  create: createWidgetService,
  bus: widgetBus,
  name: "WidgetService",
  onMissing: () => logger.error("Widget service not found in current context."),
});

export function provideWidgetService(): IWidgetService {
  return registry.provide();
}

/**
 * Returns the WidgetService instance. For blade-level widget registration,
 * prefer `useBladeWidgets()` which handles lifecycle automatically.
 */
export function useWidgets(): UseWidgetsReturn {
  return registry.use();
}

export { registerWidget, registerExternalWidget };
