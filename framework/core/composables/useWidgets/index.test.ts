import { describe, it, expect, vi } from "vitest";
import { defineComponent, h, inject } from "vue";
import { mount } from "@vue/test-utils";
import { WidgetServiceKey } from "@framework/injection-keys";
import { provideWidgetService, useWidgets } from "@core/composables/useWidgets";
import { createWidgetService, widgetBus } from "@core/services/widget-service";
import { InjectionError } from "@core/utilities";

// The setup file stubs createLogger silently; capture the logger this module creates instead.
const { loggerError } = vi.hoisted(() => ({ loggerError: vi.fn() }));
vi.mock("@core/utilities", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@core/utilities")>();
  return {
    ...actual,
    createLogger: () => ({ debug: vi.fn(), warn: vi.fn(), error: loggerError, info: vi.fn() }),
  };
});

describe("useWidgets", () => {
  it("throws InjectionError when no service is provided", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const TestComp = defineComponent({
      setup() {
        expect(() => useWidgets()).toThrow("WidgetService");
        return () => h("div");
      },
    });

    mount(TestComp);
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("returns injected service", () => {
    const service = createWidgetService();

    const TestComp = defineComponent({
      setup() {
        const result = useWidgets();
        expect(result).toBe(service);
        return () => h("div");
      },
    });

    mount(TestComp, {
      global: {
        provide: { [WidgetServiceKey as symbol]: service },
      },
    });
  });
});

describe("provideWidgetService", () => {
  it("creates and provides a service", () => {
    let providedService: any;
    let injectedService: any;

    const Parent = defineComponent({
      setup() {
        providedService = provideWidgetService();
        return () => h(Child);
      },
    });

    const Child = defineComponent({
      setup() {
        injectedService = inject(WidgetServiceKey);
        return () => h("div");
      },
    });

    mount(Parent);

    expect(providedService).toBeDefined();
    expect(injectedService).toBe(providedService);
  });

  it("is idempotent — returns existing service if already provided", () => {
    let firstResult: any;
    let secondResult: any;

    const GrandParent = defineComponent({
      setup() {
        firstResult = provideWidgetService();
        return () => h(Parent);
      },
    });

    const Parent = defineComponent({
      setup() {
        secondResult = provideWidgetService();
        return () => h("div");
      },
    });

    mount(GrandParent);

    expect(firstResult).toBe(secondResult);
  });
});

describe("useWidgets() diagnostics when the service is missing", () => {
  it("throws InjectionError and logs without attaching the component instance", () => {
    loggerError.mockClear();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    let thrown: unknown;
    const TestComp = defineComponent({
      setup() {
        try {
          useWidgets();
        } catch (e) {
          thrown = e;
        }
        return () => h("div");
      },
    });

    try {
      mount(TestComp);
    } finally {
      warnSpy.mockRestore();
    }

    expect(thrown).toBeInstanceOf(InjectionError);
    expect((thrown as Error).message).toMatch(/^WidgetService not provided/);
    expect(loggerError).toHaveBeenCalledTimes(1);
    const args = loggerError.mock.calls[0];
    expect(String(args[0]).startsWith("Widget service not found in current context")).toBe(true);
    const isComponentInstance = (arg: unknown) =>
      typeof arg === "object" && arg !== null && "uid" in arg && "vnode" in arg;
    expect(args.some(isComponentInstance)).toBe(false);
  });
});

describe("provideWidgetService lifecycle", () => {
  it("returns the ancestor's service when one exists", () => {
    const ancestorService = createWidgetService();
    let result: unknown;
    const TestComp = defineComponent({
      setup() {
        result = provideWidgetService();
        return () => h("div");
      },
    });

    mount(TestComp, { global: { provide: { [WidgetServiceKey as symbol]: ancestorService } } });

    expect(result).toBe(ancestorService);
  });

  it("disposes the service it created through widgetBus when its scope ends", () => {
    const disposeSpy = vi.spyOn(widgetBus, "dispose");
    let created: unknown;
    const TestComp = defineComponent({
      setup() {
        created = provideWidgetService();
        return () => h("div");
      },
    });

    const wrapper = mount(TestComp);
    expect(disposeSpy).not.toHaveBeenCalled();

    wrapper.unmount();
    expect(disposeSpy).toHaveBeenCalledWith(created);
    disposeSpy.mockRestore();
  });
});
