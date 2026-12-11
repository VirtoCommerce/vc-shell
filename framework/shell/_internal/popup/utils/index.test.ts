import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h, shallowReactive } from "vue";
import { mount } from "@vue/test-utils";
import { PopupPluginKey } from "@shell/_internal/popup/keys";
import type { PopupPlugin } from "@core/composables/usePopup/types";
import { getPopupPlugin } from "./index";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getPopupPlugin", () => {
  it("returns the provided plugin inside a component", () => {
    const plugin: PopupPlugin = { popups: shallowReactive([]) };

    let result: PopupPlugin | undefined;
    const Comp = defineComponent({
      setup() {
        result = getPopupPlugin();
        return () => h("div");
      },
    });
    mount(Comp, { global: { provide: { [PopupPluginKey as symbol]: plugin } } });

    expect(result).toBe(plugin);
  });

  it("returns undefined from a plain call, without a warning", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(getPopupPlugin()).toBeUndefined();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
