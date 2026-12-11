import { hasInjectionContext, inject } from "vue";
import { PopupPluginKey } from "@shell/_internal/popup/keys";

export function getPopupPlugin() {
  if (hasInjectionContext()) {
    return inject(PopupPluginKey, undefined);
  }
}
