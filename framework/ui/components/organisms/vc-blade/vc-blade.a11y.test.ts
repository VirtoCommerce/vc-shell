import { afterEach, describe, expect, it, vi } from "vitest";

// Use real vue-i18n — this test uses createI18n with real messages
vi.unmock("vue-i18n");

import { defineComponent, h, provide, computed, ref } from "vue";
import { mount, VueWrapper } from "@vue/test-utils";
import axe from "axe-core";
import { createI18n } from "vue-i18n";
import VcBlade from "@ui/components/organisms/vc-blade/vc-blade.vue";
import { BladeBackButtonKey, ToolbarServiceKey, WidgetServiceKey } from "@framework/injection-keys";
import {
  BladeStackKey,
  BladeMessagingKey,
  BladeDescriptorKey,
  BladeRenderingStateKey,
} from "@core/blade-navigation/types";
import { createToolbarService } from "@core/services/toolbar-service";
import { createWidgetService } from "@core/services/widget-service";
import type { BladeDescriptor } from "@core/blade-navigation/types";

// useBlade reads module-level singletons from plugin-v2.
// Mock them so VcBlade's blade actions succeed without the full plugin.
vi.mock("@shell/_internal/blade-navigation/plugin-v2", () => ({
  bladeStackInstance: {
    blades: ref([]),
    workspace: ref(undefined),
    activeBlade: ref(null),
    openBlade: vi.fn().mockResolvedValue(undefined),
    closeBlade: vi.fn().mockResolvedValue(false),
    replaceCurrentBlade: vi.fn().mockResolvedValue(undefined),
    registerBeforeClose: vi.fn(),
    setBladeError: vi.fn(),
    clearBladeError: vi.fn(),
    setBladeTitle: vi.fn(),
  },
  bladeMessagingInstance: {
    callParent: vi.fn().mockResolvedValue(undefined),
    exposeToChildren: vi.fn(),
  },
  bladeRegistryInstance: undefined,
  bladeNavigationInstance: {
    router: {
      currentRoute: ref({ path: "/", params: {}, query: {}, name: undefined }),
      push: vi.fn(),
      replace: vi.fn(),
    },
  },
}));

// Also mock urlSync to avoid router dependency in useBlade
vi.mock("@core/blade-navigation/utils/urlSync", () => ({
  buildUrlFromStack: vi.fn().mockReturnValue("/"),
  createUrlSync: vi.fn().mockReturnValue({ syncUrlPush: vi.fn(), syncUrlReplace: vi.fn() }),
  getTenantPrefix: vi.fn().mockReturnValue(""),
}));

const i18n = createI18n({ legacy: false, locale: "en", fallbackWarn: false, missingWarn: false, messages: { en: {} } });

/**
 * VcBlade requires blade injection context. We wrap it in a parent component
 * that provides all required injection keys via provide/inject.
 */
function createBladeWrapper(
  bladeProps: Record<string, unknown> = {},
  descriptorOverrides: Partial<BladeDescriptor> = {},
  renderingState?: { maximized: boolean; breadcrumbs?: unknown[] },
) {
  return defineComponent({
    setup() {
      provide(BladeBackButtonKey, null as any);
      if (renderingState) {
        provide(BladeRenderingStateKey, computed(() => renderingState) as any);
      }
      provide(ToolbarServiceKey, createToolbarService());
      provide(WidgetServiceKey, createWidgetService());
      provide(BladeStackKey, {
        blades: ref([]),
        activeBlade: ref(null),
        openBlade: async () => {},
        closeBlade: async () => {},
        closeSelf: async () => {},
        closeChildren: async () => {},
        replaceBlade: async () => {},
        setBladeTitle: vi.fn(),
      } as any);
      provide(BladeMessagingKey, {
        callParent: async () => undefined,
        onParentCall: () => () => {},
      } as any);
      provide(
        BladeDescriptorKey,
        // closable is derived from `parentId` (a child blade is closable), so drive it
        // via the descriptor — VcBlade ignores the deprecated `closable` prop in-context.
        computed<BladeDescriptor>(() => ({
          id: "test-blade",
          name: "TestBlade",
          visible: true,
          ...descriptorOverrides,
        })),
      );

      return () => h(VcBlade as any, bladeProps);
    },
  });
}

describe("VcBlade a11y", () => {
  let wrapper: VueWrapper;

  afterEach(() => {
    wrapper?.unmount();
  });

  const mountBlade = (
    bladeProps: Record<string, unknown> = {},
    descriptorOverrides: Partial<BladeDescriptor> = {},
    renderingState?: { maximized: boolean; breadcrumbs?: unknown[] },
  ) => {
    const Wrapper = createBladeWrapper(bladeProps, descriptorOverrides, renderingState);
    wrapper = mount(Wrapper, {
      global: {
        plugins: [i18n],
        stubs: {
          VcIcon: true,
          BladeHeader: {
            // Use <div> (not <header>) to avoid axe landmark-banner-is-top-level violation
            // when nested inside role="region". Still supports :title-id for aria-labelledby tests.
            // Renders the close button only when `closable` — mirrors the real header so the
            // closable/non-closable a11y cases produce genuinely different DOM.
            props: ["title", "titleId", "closable"],
            template:
              '<div role="heading" aria-level="2"><h2 :id="titleId">{{ title }}</h2><button v-if="closable" aria-label="Close" @click="$emit(\'close\')"></button><slot /><slot name="prepend" /><slot name="actions" /></div>',
          },
          BladeToolbar: true,
          BladeContentSkeleton: true,
          BladeStatusBanners: true,
          WidgetContainer: true,
          // Renders the #trigger slot so the overriding button in vc-blade is
          // actually exercised — the real VcBreadcrumbs labels its own trigger,
          // and overriding the slot drops that label (VCST-5596).
          VcBreadcrumbs: {
            template: '<div><slot name="trigger" :click="() => {}" :is-active="false" /></div>',
          },
          VcButton: true,
          teleport: true,
        },
        config: {
          globalProperties: {
            $isMobile: ref(false),
            $isDesktop: ref(true),
          },
        },
      },
      attachTo: document.body,
    });
    return wrapper;
  };

  it("has no a11y violations for a closable blade (has a parent)", async () => {
    const w = mountBlade({ title: "Test Blade" }, { parentId: "parent-blade" });
    // Closable → the header renders an accessible close button.
    expect(w.find('[aria-label="Close"]').exists()).toBe(true);
    const results = await axe.run(w.element as HTMLElement);
    expect(results).toHaveNoViolations();
  });

  it("has no a11y violations for a non-closable workspace root (no parent)", async () => {
    const w = mountBlade({ title: "Read-only Blade" });
    // No parent → not closable → no close button.
    expect(w.find('[aria-label="Close"]').exists()).toBe(false);
    const results = await axe.run(w.element as HTMLElement);
    expect(results).toHaveNoViolations();
  });

  it("has role='region' with aria-labelledby when title is provided", async () => {
    const w = mountBlade({ title: "Test Blade" });
    // Wait for isInitializing to settle (nextTick in onMounted)
    await w.vm.$nextTick();
    await w.vm.$nextTick();
    const region = w.find('[role="region"]');
    expect(region.exists()).toBe(true);
    const labelledBy = region.attributes("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    // The referenced element should exist in the DOM
    const titleEl = w.find(`#${labelledBy}`);
    expect(titleEl.exists()).toBe(true);
  });

  it("names the breadcrumbs overflow trigger it supplies through the #trigger slot", async () => {
    const w = mountBlade({ title: "Item" }, {}, { maximized: false, breadcrumbs: [{ id: "root", title: "Root" }] });
    await w.vm.$nextTick();

    const trigger = w.find(".vc-blade__breadcrumbs-button");
    expect(trigger.exists()).toBe(true);
    // Overriding #trigger replaces VcBreadcrumbs' own labelled button, so vc-blade
    // has to carry the name itself — without it the control is a bare "button".
    expect(trigger.attributes("aria-label")).toBe("COMPONENTS.MOLECULES.VC_BREADCRUMBS.SHOW_MORE");
  });

  it("gives blades in separate apps distinct title ids, each linked from its own region", async () => {
    const first = mountBlade({ title: "First" });
    const second = mountBlade({ title: "Second" });
    try {
      await second.vm.$nextTick();
      await second.vm.$nextTick();

      const ids = [first, second].map((w) => {
        const region = w.find('[role="region"]');
        const labelledBy = region.attributes("aria-labelledby");
        expect(labelledBy).toMatch(/^blade-title-/);
        // The referenced title lives inside this blade, not in the other one
        expect(region.find(`[id="${labelledBy}"]`).exists()).toBe(true);
        return labelledBy;
      });

      expect(ids[0]).not.toBe(ids[1]);
    } finally {
      first.unmount();
    }
  });

  it("falls back to aria-label when no title is provided", async () => {
    const w = mountBlade({});
    await w.vm.$nextTick();
    await w.vm.$nextTick();
    const region = w.find('[role="region"]');
    expect(region.exists()).toBe(true);
    expect(region.attributes("aria-label")).toBeTruthy();
    expect(region.attributes("aria-labelledby")).toBeUndefined();
  });
});
