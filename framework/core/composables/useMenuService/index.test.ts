import { describe, it, expect, vi } from "vitest";
import { defineComponent, h, inject } from "vue";
import { mount } from "@vue/test-utils";
import { MenuServiceKey } from "@framework/injection-keys";
import { provideMenuService, useMenuService } from "@core/composables/useMenuService";
import { createMenuService } from "@core/services/menu-service";
import { expectNoVueWarnings } from "@framework/test-helpers";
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

describe("useMenuService", () => {
  it("throws InjectionError when no service is provided", () => {
    const TestComp = defineComponent({
      setup() {
        expect(() => useMenuService()).toThrow("MenuService");
        return () => h("div");
      },
    });

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      mount(TestComp);
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it("returns injected service", () => {
    const service = createMenuService();

    const TestComp = defineComponent({
      setup() {
        const result = useMenuService();
        expect(result).toBe(service);
        return () => h("div");
      },
    });

    mount(TestComp, {
      global: {
        provide: { [MenuServiceKey as symbol]: service },
      },
    });
  });
});

describe("provideMenuService", () => {
  it("creates and provides a service", () => {
    let providedService: any;
    let injectedService: any;

    const Parent = defineComponent({
      setup() {
        providedService = provideMenuService();
        return () => h(Child);
      },
    });

    const Child = defineComponent({
      setup() {
        injectedService = inject(MenuServiceKey);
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
        firstResult = provideMenuService();
        return () => h(Parent);
      },
    });

    const Parent = defineComponent({
      setup() {
        secondResult = provideMenuService();
        return () => h("div");
      },
    });

    mount(GrandParent);

    expect(firstResult).toBe(secondResult);
  });
});

// ── cleanup ────────────────────────────────────────────────────────────────────

describe("cleanup", () => {
  it("unmount() produces no Vue warnings", async () => {
    const service = createMenuService();

    await expectNoVueWarnings(async () => {
      const Comp = defineComponent({
        setup() {
          useMenuService();
          return () => h("div");
        },
      });

      const wrapper = mount(Comp, {
        global: {
          provide: { [MenuServiceKey as symbol]: service },
        },
      });
      await wrapper.vm.$nextTick();
      wrapper.unmount();
    });
  });
});

describe("useMenuService() diagnostics when the service is missing", () => {
  it("throws InjectionError and logs without attaching the component instance", () => {
    loggerError.mockClear();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    let thrown: unknown;
    const TestComp = defineComponent({
      setup() {
        try {
          useMenuService();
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
    expect((thrown as Error).message).toMatch(/^MenuService not provided/);
    expect(loggerError).toHaveBeenCalledTimes(1);
    const args = loggerError.mock.calls[0];
    expect(String(args[0]).startsWith("Menu service not found in current context")).toBe(true);
    const isComponentInstance = (arg: unknown) =>
      typeof arg === "object" && arg !== null && "uid" in arg && "vnode" in arg;
    expect(args.some(isComponentInstance)).toBe(false);
  });
});
