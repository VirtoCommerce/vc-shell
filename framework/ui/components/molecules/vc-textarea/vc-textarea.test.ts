import { describe, expect, it } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import VcTextarea from "@ui/components/molecules/vc-textarea/vc-textarea.vue";
import { InputGroupContextKey } from "@ui/components/molecules/vc-input-group/context";

describe("VcTextarea", () => {
  const mountTextarea = (props: Record<string, unknown> = {}) =>
    mount(VcTextarea as any, {
      props: { modelValue: "", ...props },
      global: { stubs: { VcLabel: false, VcHint: false } },
    });

  it("does not limit the length unless maxlength is set", () => {
    const wrapper = mountTextarea();
    expect(wrapper.find("textarea").attributes("maxlength")).toBeUndefined();
  });

  describe("v-model contract", () => {
    it("renders modelValue in the textarea", () => {
      const wrapper = mountTextarea({ modelValue: "hello world" });
      expect((wrapper.find("textarea").element as HTMLTextAreaElement).value).toBe("hello world");
    });

    it("emits update:modelValue on user input", async () => {
      const wrapper = mountTextarea({ modelValue: "" });
      await wrapper.find("textarea").setValue("typed text");
      expect(wrapper.emitted("update:modelValue")?.[0]).toEqual(["typed text"]);
    });
  });

  describe("readonly", () => {
    it("renders no readonly attribute or modifier class by default", () => {
      const wrapper = mountTextarea();
      expect(wrapper.find("textarea").attributes("readonly")).toBeUndefined();
      expect(wrapper.find(".vc-textarea").classes()).not.toContain("vc-textarea--readonly");
    });

    it("sets the native readonly attribute without disabled", () => {
      const wrapper = mountTextarea({ readonly: true });
      const textarea = wrapper.find("textarea");
      expect(textarea.attributes("readonly")).toBeDefined();
      expect(textarea.attributes("disabled")).toBeUndefined();
    });

    it("adds the readonly modifier class and not the disabled one", () => {
      const wrapper = mountTextarea({ readonly: true });
      expect(wrapper.find(".vc-textarea").classes()).toContain("vc-textarea--readonly");
      expect(wrapper.find(".vc-textarea").classes()).not.toContain("vc-textarea--disabled");
    });

    it("stays in the tab order and can be focused", () => {
      const wrapper = mount(VcTextarea as any, {
        props: { modelValue: "Some text", readonly: true },
        attachTo: document.body,
      });
      const textarea = wrapper.find("textarea");
      expect(textarea.attributes("tabindex")).toBe("0");
      expect(textarea.attributes("disabled")).toBeUndefined();
      (wrapper.vm as unknown as { focus: () => void }).focus();
      expect(document.activeElement).toBe(textarea.element);
      wrapper.unmount();
    });

    it("does not emit update:modelValue on input", async () => {
      const wrapper = mountTextarea({ modelValue: "fixed", readonly: true });
      await wrapper.find("textarea").trigger("input");
      expect(wrapper.emitted("update:modelValue")).toBeUndefined();
    });

    it("lets disabled win when both props are set", () => {
      const wrapper = mountTextarea({ readonly: true, disabled: true });
      expect(wrapper.find(".vc-textarea").classes()).toContain("vc-textarea--disabled");
      expect(wrapper.find("textarea").attributes("disabled")).toBeDefined();
    });

    it("lets disabled from a VcInputGroup win over readonly", () => {
      const wrapper = mount(VcTextarea as any, {
        props: { modelValue: "", readonly: true },
        global: {
          provide: {
            [InputGroupContextKey as symbol]: {
              name: ref(undefined),
              disabled: ref(true),
              invalid: ref(false),
              describedBy: ref(undefined),
            },
          },
        },
      });
      expect(wrapper.find(".vc-textarea").classes()).toContain("vc-textarea--disabled");
      expect(wrapper.find("textarea").attributes("disabled")).toBeDefined();
    });
  });
});
