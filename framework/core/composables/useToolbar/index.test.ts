import { describe, it, expect, vi } from "vitest";
import { createApp, defineComponent, effectScope, h, nextTick, provide } from "vue";
import { mount } from "@vue/test-utils";
import { mountWithSetup } from "@framework/test-helpers";
import { ToolbarServiceKey } from "@framework/injection-keys";
import { createToolbarService, type IToolbarService, type IToolbarItem } from "@core/services/toolbar-service";

// Mock the toolbar service creation so global fallback works
vi.mock("@core/services/toolbar-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@core/services/toolbar-service")>();
  return {
    ...actual,
    // Keep the real createToolbarService so useToolbar can create a global fallback
  };
});

vi.mock("@core/constants", () => ({
  FALLBACK_BLADE_ID: "__fallback__",
}));

import { useToolbar, provideToolbarService } from "./index";

function createMockToolbarService(): IToolbarService {
  return {
    registerToolbarItem: vi.fn(),
    unregisterToolbarItem: vi.fn(),
    getToolbarItems: vi.fn().mockReturnValue([]),
    clearBladeToolbarItems: vi.fn(),
    registeredToolbarItems: [],
    isToolbarItemRegistered: vi.fn().mockReturnValue(false),
    updateToolbarItem: vi.fn(),
  };
}

describe("useToolbar", () => {
  it("returns the expected API shape", () => {
    const { result } = mountWithSetup(() => useToolbar());
    expect(result).toHaveProperty("registerToolbarItem");
    expect(result).toHaveProperty("unregisterToolbarItem");
    expect(result).toHaveProperty("updateToolbarItem");
    expect(result).toHaveProperty("getToolbarItems");
    expect(result).toHaveProperty("clearBladeToolbarItems");
    expect(result).toHaveProperty("isToolbarItemRegistered");
    expect(result).toHaveProperty("registeredToolbarItems");
  });

  it("uses injected toolbar service when provided", () => {
    const mockService = createMockToolbarService();
    let result: ReturnType<typeof useToolbar>;

    const Inner = defineComponent({
      setup() {
        result = useToolbar();
        return () => h("div");
      },
    });

    const Outer = defineComponent({
      setup() {
        provide(ToolbarServiceKey, mockService);
        return () => h(Inner);
      },
    });

    mount(Outer);

    const item: IToolbarItem = { id: "btn1", title: "Save" } as IToolbarItem;
    result!.registerToolbarItem(item);
    expect(mockService.registerToolbarItem).toHaveBeenCalledWith(item, expect.any(String));
  });

  it("delegates unregisterToolbarItem to service", () => {
    const mockService = createMockToolbarService();
    let result: ReturnType<typeof useToolbar>;

    const Inner = defineComponent({
      setup() {
        result = useToolbar();
        return () => h("div");
      },
    });

    const Outer = defineComponent({
      setup() {
        provide(ToolbarServiceKey, mockService);
        return () => h(Inner);
      },
    });

    mount(Outer);
    result!.unregisterToolbarItem("btn1");
    expect(mockService.unregisterToolbarItem).toHaveBeenCalledWith("btn1", expect.any(String));
  });

  it("delegates getToolbarItems to service", () => {
    const mockService = createMockToolbarService();
    let result: ReturnType<typeof useToolbar>;

    const Inner = defineComponent({
      setup() {
        result = useToolbar();
        return () => h("div");
      },
    });

    const Outer = defineComponent({
      setup() {
        provide(ToolbarServiceKey, mockService);
        return () => h(Inner);
      },
    });

    mount(Outer);
    result!.getToolbarItems();
    expect(mockService.getToolbarItems).toHaveBeenCalled();
  });

  it("clears toolbar items on unmount when autoCleanup is true (default)", () => {
    const mockService = createMockToolbarService();

    const Inner = defineComponent({
      setup() {
        useToolbar(); // autoCleanup defaults to true
        return () => h("div");
      },
    });

    const Outer = defineComponent({
      setup() {
        provide(ToolbarServiceKey, mockService);
        return () => h(Inner);
      },
    });

    const wrapper = mount(Outer);
    wrapper.unmount();
    expect(mockService.clearBladeToolbarItems).toHaveBeenCalled();
  });

  it("does not clear toolbar items on unmount when autoCleanup is false", () => {
    const mockService = createMockToolbarService();

    const Inner = defineComponent({
      setup() {
        useToolbar({ autoCleanup: false });
        return () => h("div");
      },
    });

    const Outer = defineComponent({
      setup() {
        provide(ToolbarServiceKey, mockService);
        return () => h(Inner);
      },
    });

    const wrapper = mount(Outer);
    wrapper.unmount();
    expect(mockService.clearBladeToolbarItems).not.toHaveBeenCalled();
  });
});

describe("useToolbar outside a component", () => {
  it("inside app.runWithContext registers no cleanup and prints no lifecycle warning", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const service = createToolbarService();
    const clearSpy = vi.spyOn(service, "clearBladeToolbarItems");
    const app = createApp({ render: () => null });
    app.provide(ToolbarServiceKey, service);

    try {
      const toolbar = app.runWithContext(() => useToolbar());
      toolbar.registerToolbarItem({ id: "btn1", title: "Save" } as IToolbarItem);

      // Tearing the app down must not reach the items registered from outside a component
      app.mount(document.createElement("div"));
      app.unmount();
      await nextTick();

      const lifecycleWarnings = warnSpy.mock.calls.filter((args) =>
        /no active component instance|no active effect scope/.test(String(args[0])),
      );
      expect(lifecycleWarnings).toEqual([]);
      expect(clearSpy).not.toHaveBeenCalled();
      expect(toolbar.getToolbarItems().map((item) => item.id)).toEqual(["btn1"]);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("inside a standalone effect scope clears its blade's items when the scope stops", () => {
    const mockService = createMockToolbarService();
    const app = createApp({});
    app.provide(ToolbarServiceKey, mockService);
    const scope = effectScope();

    app.runWithContext(() => scope.run(() => useToolbar()));
    expect(mockService.clearBladeToolbarItems).not.toHaveBeenCalled();

    scope.stop();
    expect(mockService.clearBladeToolbarItems).toHaveBeenCalledWith("__fallback__");
  });
});

describe("provideToolbarService", () => {
  it("creates and provides a toolbar service", () => {
    const { result } = mountWithSetup(() => provideToolbarService());
    expect(result).toHaveProperty("registerToolbarItem");
    expect(result).toHaveProperty("getToolbarItems");
  });
});
