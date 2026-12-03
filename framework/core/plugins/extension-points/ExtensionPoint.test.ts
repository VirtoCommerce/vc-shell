import { describe, it, expect, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import ExtensionPoint from "./ExtensionPoint.vue";
import { useExtensionPoint } from "./useExtensionPoint";
import { getRegistry } from "./store";
import type { ExtensionComponent } from "./types";

beforeEach(() => {
  const registry = getRegistry();
  for (const key of Object.keys(registry)) {
    delete registry[key];
  }
});

const Item = defineComponent({
  props: { label: { type: String, default: "" } },
  setup: (props) => () => h("span", { class: "item" }, props.label),
});

describe("ExtensionPoint", () => {
  it("skips entries without a component", () => {
    const { add } = useExtensionPoint("ep-plain");
    add({ id: "a", component: Item, props: { label: "A" } });
    add({ id: "cmd", meta: { title: "Command" } });

    const w = mount(ExtensionPoint, { props: { name: "ep-plain" } });
    expect(w.findAll(".item").map((x) => x.text())).toEqual(["A"]);
  });

  it("renders no layout wrapper when every entry is data only", () => {
    useExtensionPoint("ep-layout").add({ id: "cmd", meta: { title: "Command" } });

    const w = mount(ExtensionPoint, { props: { name: "ep-layout", separator: true, wrapperClass: "wrap" } });
    expect(w.find(".wrap").exists()).toBe(false);
    expect(w.find("hr").exists()).toBe(false);
  });

  it("passes data-only entries to the scoped slot", () => {
    const { add } = useExtensionPoint("ep-slot");
    add({ id: "a", component: Item });
    add({ id: "cmd", meta: { title: "Command" } });

    let received: ExtensionComponent[] = [];
    mount(ExtensionPoint, {
      props: { name: "ep-slot" },
      slots: {
        default: (p: { components: ExtensionComponent[] }) => {
          received = p.components;
          return [];
        },
      },
    });
    expect(received.map((c) => c.id)).toEqual(["a", "cmd"]);
  });
});
