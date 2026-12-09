import { describe, expect, it, vi, beforeEach } from "vitest";
import { ref, reactive, computed, defineComponent, h, nextTick } from "vue";
import { mount } from "@vue/test-utils";
import { BladeContextKey, IsMobileKey } from "@framework/injection-keys";
import { BladeDescriptorKey } from "@core/blade-navigation/types";
import { createWidgetService, type IWidgetService } from "@core/services/widget-service";

const mockWidgets = ref<Record<string, unknown>[]>([]);
// Reactive, as the real registry: a module loaded later adds to it
const mockExternalWidgets = reactive<Record<string, unknown>[]>([]);
const registerWidget = vi.fn();
let realService: IWidgetService | undefined;

vi.mock("@core/composables/useWidgets", () => ({
  useWidgets: () =>
    realService ?? {
      getWidgets: (_bladeId: string) => mockWidgets.value,
      registerWidget,
      unregisterWidget: vi.fn(),
      getAllExternalWidgets: () => [...mockExternalWidgets],
    },
}));

import WidgetContainer from "./WidgetContainer.vue";

const StubWidgetComponent = defineComponent({
  name: "StubWidget",
  setup() {
    return () => h("div", { class: "stub-widget" }, "Widget");
  },
});

function mountContainer(
  props: Record<string, unknown> = {},
  options: { isMobile?: boolean; bladeName?: string; context?: Record<string, unknown> } = {},
) {
  return mount(WidgetContainer, {
    props: {
      bladeId: "test-blade",
      ...props,
    },
    global: {
      provide: {
        [IsMobileKey as symbol]: ref(options.isMobile ?? false),
        ...(options.bladeName && { [BladeDescriptorKey as symbol]: computed(() => ({ name: options.bladeName })) }),
        ...(options.context && { [BladeContextKey as symbol]: ref(options.context) }),
      },
      stubs: {
        WidgetContainerDesktop: {
          name: "WidgetContainerDesktop",
          props: ["widgets", "bladeId"],
          template: '<div class="stub-desktop-widgets" :data-count="widgets.length" />',
        },
        WidgetContainerMobile: {
          name: "WidgetContainerMobile",
          props: ["widgets", "bladeId"],
          template: '<div class="stub-mobile-widgets" :data-count="widgets.length" />',
        },
      },
    },
  });
}

describe("WidgetContainer", () => {
  beforeEach(() => {
    mockWidgets.value = [];
    mockExternalWidgets.length = 0;
    realService = undefined;
    registerWidget.mockClear();
  });

  it("registers an external widget that targets the blade", () => {
    mockExternalWidgets.push({ id: "ext", component: StubWidgetComponent, targetBlades: ["productdetails"] });

    mountContainer({}, { bladeName: "ProductDetails" });
    expect(registerWidget).toHaveBeenCalledWith(expect.objectContaining({ id: "ext" }), "test-blade");
  });

  it("passes the external widget's props on to the registered widget", () => {
    mockExternalWidgets.push({
      id: "ext",
      component: StubWidgetComponent,
      targetBlades: ["productdetails"],
      props: { group: "prices" },
    });

    mountContainer({}, { bladeName: "ProductDetails" });
    expect(registerWidget).toHaveBeenCalledWith(
      expect.objectContaining({ id: "ext", props: { group: "prices" } }),
      "test-blade",
    );
  });

  it("registers an external widget whose module loads after the blade opened", async () => {
    mountContainer({}, { bladeName: "ProductDetails" });
    expect(registerWidget).not.toHaveBeenCalled();

    mockExternalWidgets.push({ id: "late", component: StubWidgetComponent, targetBlades: ["productdetails"] });
    await nextTick();
    expect(registerWidget).toHaveBeenCalledWith(expect.objectContaining({ id: "late" }), "test-blade");
  });

  it("renders nothing when no widgets exist", () => {
    const wrapper = mountContainer();
    expect(wrapper.find(".stub-desktop-widgets").exists()).toBe(false);
    expect(wrapper.find(".stub-mobile-widgets").exists()).toBe(false);
  });

  it("renders desktop widget container when widgets exist and not mobile", () => {
    mockWidgets.value = [{ id: "w1", component: StubWidgetComponent, isVisible: true }];

    const wrapper = mountContainer({}, { isMobile: false });
    expect(wrapper.find(".stub-desktop-widgets").exists()).toBe(true);
    expect(wrapper.find(".stub-mobile-widgets").exists()).toBe(false);
  });

  it("renders mobile widget container when widgets exist and is mobile", () => {
    mockWidgets.value = [{ id: "w1", component: StubWidgetComponent, isVisible: true }];

    const wrapper = mountContainer({}, { isMobile: true });
    expect(wrapper.find(".stub-mobile-widgets").exists()).toBe(true);
    expect(wrapper.find(".stub-desktop-widgets").exists()).toBe(false);
  });

  it("filters out widgets where isVisible is false", () => {
    mockWidgets.value = [{ id: "w1", component: StubWidgetComponent, isVisible: false }];

    const wrapper = mountContainer();
    expect(wrapper.find(".stub-desktop-widgets").exists()).toBe(false);
  });

  it("passes the blade and the blade context to an isVisible function", () => {
    const isVisible = vi.fn((_blade: unknown, ctx: Record<string, unknown>) => ctx.status === "draft");
    mockWidgets.value = [{ id: "w1", component: StubWidgetComponent, isVisible }];

    const wrapper = mountContainer({}, { context: { status: "draft" }, bladeName: "OrderDetails" });

    expect(wrapper.find(".stub-desktop-widgets").attributes("data-count")).toBe("1");
    expect(isVisible).toHaveBeenCalledWith({ name: "OrderDetails" }, { status: "draft" });
  });

  // Most modules hide a widget on unsaved entities this way; it must keep getting the blade first
  it("keeps the `(blade) => !!blade?.param` form working", () => {
    mockWidgets.value = [{ id: "w1", component: StubWidgetComponent, isVisible: (blade: any) => !!blade?.param }];

    const saved = mount(WidgetContainer, {
      props: { bladeId: "test-blade" },
      global: {
        provide: {
          [IsMobileKey as symbol]: ref(false),
          [BladeDescriptorKey as symbol]: computed(() => ({ name: "OrderDetails", param: "42" })),
          [BladeContextKey as symbol]: ref({ item: { id: "42" } }),
        },
        stubs: { WidgetContainerDesktop: { props: ["widgets"], template: '<div class="stub-desktop-widgets" />' } },
      },
    });
    expect(saved.find(".stub-desktop-widgets").exists()).toBe(true);

    const unsaved = mountContainer({}, { bladeName: "OrderDetails", context: { item: {} } });
    expect(unsaved.find(".stub-desktop-widgets").exists()).toBe(false);
  });

  it("normalizes bladeId to lowercase", () => {
    mockWidgets.value = [{ id: "w1", component: StubWidgetComponent, isVisible: true }];

    const wrapper = mountContainer({ bladeId: "My-Blade" });
    const desktopStub = wrapper.find(".stub-desktop-widgets");
    expect(desktopStub.exists()).toBe(true);
  });

  it("shows multiple visible widgets", () => {
    mockWidgets.value = [
      { id: "w1", component: StubWidgetComponent, isVisible: true },
      { id: "w2", component: StubWidgetComponent, isVisible: true },
    ];

    const wrapper = mountContainer();
    const desktopStub = wrapper.find(".stub-desktop-widgets");
    expect(desktopStub.attributes("data-count")).toBe("2");
  });

  it("mixes visible and hidden widgets correctly", () => {
    mockWidgets.value = [
      { id: "w1", component: StubWidgetComponent, isVisible: true },
      { id: "w2", component: StubWidgetComponent, isVisible: false },
      { id: "w3", component: StubWidgetComponent, isVisible: true },
    ];

    const wrapper = mountContainer();
    const desktopStub = wrapper.find(".stub-desktop-widgets");
    expect(desktopStub.attributes("data-count")).toBe("2");
  });

  describe("widgets registered by blade name", () => {
    function mountInBlade(bladeId: string, name: string) {
      return mount(WidgetContainer, {
        props: { bladeId },
        global: {
          provide: {
            [IsMobileKey as symbol]: ref(false),
            [BladeDescriptorKey as symbol]: ref({ id: bladeId, name }),
          },
          stubs: {
            WidgetContainerDesktop: {
              props: ["widgets", "bladeId"],
              template: '<div class="stub-desktop-widgets" :data-count="widgets.length" />',
            },
          },
        },
      });
    }

    it("shows a widget registered under the blade name", async () => {
      realService = createWidgetService();
      realService.registerWidget({ id: "by-name", title: "By name" }, "OrderDetails");

      const wrapper = mountInBlade("blade_1_abc", "OrderDetails");
      await nextTick();

      expect(wrapper.find(".stub-desktop-widgets").attributes("data-count")).toBe("1");
      expect(realService.getWidgets("blade_1_abc").map((w) => w.id)).toEqual(["by-name"]);
    });

    it("gives each blade instance its own copy and removes it on unmount", () => {
      realService = createWidgetService();
      realService.registerWidget({ id: "by-name" }, "OrderDetails");

      const first = mountInBlade("blade_1_abc", "OrderDetails");
      mountInBlade("blade_2_def", "OrderDetails");

      realService.updateWidget({ id: "by-name", bladeId: "blade_1_abc", widget: { title: "First" } });
      expect(realService.getWidgets("blade_2_def")[0].title).toBeUndefined();

      first.unmount();
      expect(realService.getWidgets("blade_1_abc")).toHaveLength(0);
      expect(realService.getWidgets("orderdetails")).toHaveLength(1);
    });

    it("picks up a widget registered by name after the blade opened", async () => {
      realService = createWidgetService();
      const wrapper = mountInBlade("blade_1_abc", "OrderDetails");

      realService.registerWidget({ id: "late-by-name" }, "OrderDetails");
      await nextTick();
      await nextTick();

      expect(realService.getWidgets("blade_1_abc").map((w) => w.id)).toEqual(["late-by-name"]);
      expect(wrapper.find(".stub-desktop-widgets").attributes("data-count")).toBe("1");
    });

    it("keeps the blade's own widget when ids collide", () => {
      realService = createWidgetService();
      realService.registerWidget({ id: "w", title: "Name" }, "OrderDetails");
      realService.registerWidget({ id: "w", title: "Own" }, "blade_1_abc");

      mountInBlade("blade_1_abc", "OrderDetails");

      expect(realService.getWidgets("blade_1_abc").map((w) => w.title)).toEqual(["Own"]);
    });

    it("ignores widgets registered for another blade name", async () => {
      realService = createWidgetService();
      realService.registerWidget({ id: "other" }, "ProductDetails");

      const wrapper = mountInBlade("blade_1_abc", "OrderDetails");
      await nextTick();

      expect(wrapper.find(".stub-desktop-widgets").exists()).toBe(false);
    });
  });

  describe("order", () => {
    // Externals registered by these tests stay in the module-level registry; distinct blade names keep them apart
    let bladeSeq = 0;

    function mountOrdered(name: string, externals: Record<string, unknown>[] = []) {
      externals.forEach((ext) =>
        mockExternalWidgets.push({ component: StubWidgetComponent, targetBlades: [name.toLowerCase()], ...ext }),
      );
      const bladeId = `blade_${++bladeSeq}`;
      const wrapper = mount(WidgetContainer, {
        props: { bladeId },
        global: {
          provide: {
            [IsMobileKey as symbol]: ref(false),
            [BladeDescriptorKey as symbol]: ref({ id: bladeId, name }),
          },
          stubs: {
            WidgetContainerDesktop: {
              props: ["widgets"],
              template: `<div class="stub-desktop-widgets" :data-ids="widgets.map((w) => w.id).join(',')" />`,
            },
          },
        },
      });
      return { wrapper, bladeId, ids: () => wrapper.find(".stub-desktop-widgets").attributes("data-ids") };
    }

    function useRealServiceWithMockExternals() {
      const service = createWidgetService();
      realService = { ...service, getAllExternalWidgets: () => [...mockExternalWidgets] } as IWidgetService;
      return realService;
    }

    it("keeps the blade's own widgets first, though they register after the externals", async () => {
      const service = useRealServiceWithMockExternals();
      const { bladeId, ids } = mountOrdered("UserDetails", [{ id: "ext" }]);

      // useBladeWidgets registers in the blade's onMounted, which runs after the container's
      service.registerWidget({ id: "own-a" }, bladeId);
      service.registerWidget({ id: "own-b" }, bladeId);
      await nextTick();

      expect(ids()).toBe("own-a,own-b,ext");
    });

    it("orders external widgets the same whatever order their modules load in", async () => {
      useRealServiceWithMockExternals();
      const first = mountOrdered("UserDetails", [{ id: "Mfa" }, { id: "Contact" }]);
      mockExternalWidgets.length = 0;
      const second = mountOrdered("UserDetails", [{ id: "Contact" }, { id: "Mfa" }]);
      await nextTick();

      expect(first.ids()).toBe("Contact,Mfa");
      expect(second.ids()).toBe("Contact,Mfa");
    });

    it("puts a module loaded after the blade opened in its place, not at the end", async () => {
      useRealServiceWithMockExternals();
      const { ids } = mountOrdered("UserDetails", [{ id: "B" }]);

      mockExternalWidgets.push({ id: "A", component: StubWidgetComponent, targetBlades: ["userdetails"] });
      await nextTick();
      await nextTick();

      expect(ids()).toBe("A,B");
    });

    it("orders external widgets by priority, lower first, then by id", async () => {
      useRealServiceWithMockExternals();
      const { ids } = mountOrdered("UserDetails", [
        { id: "A" },
        { id: "Late", priority: 10 },
        { id: "Mfa", priority: -1 },
        { id: "B", priority: 0 },
      ]);
      await nextTick();

      expect(ids()).toBe("Mfa,A,B,Late");
    });
  });
});
