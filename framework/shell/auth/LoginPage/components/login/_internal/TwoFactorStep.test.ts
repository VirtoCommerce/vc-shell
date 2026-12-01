import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import TwoFactorStep from "./TwoFactorStep.vue";

const baseProps = {
  destination: "j•••h@acme.com",
  error: undefined as string | undefined,
  isFinal: false,
  codeResent: false,
  rememberMeIgnored: false,
  resendSecondsLeft: 0,
  sending: false,
  verifying: false,
};

function mountStep(props: Partial<typeof baseProps> = {}) {
  return mount(TwoFactorStep, {
    props: { ...baseProps, ...props },
    global: {
      mocks: { $t: (k: string, named?: Record<string, unknown>) => (named ? `${k}:${JSON.stringify(named)}` : k) },
    },
    attachTo: document.body,
  });
}

const submitButton = (wrapper: ReturnType<typeof mountStep>) =>
  wrapper.findAll("button").find((b) => b.text().includes("LOGIN.BUTTON"))!;

describe("TwoFactorStep", () => {
  it("submit is disabled until six digits are entered", async () => {
    const wrapper = mountStep();
    const input = wrapper.find("input");

    await input.setValue("12345");
    expect(submitButton(wrapper).attributes("disabled")).toBeDefined();

    await input.setValue("123456");
    expect(submitButton(wrapper).attributes("disabled")).toBeUndefined();
    wrapper.unmount();
  });

  it("strips non-digits", async () => {
    const wrapper = mountStep();
    const input = wrapper.find("input");

    await input.setValue("12 3-4a56");

    expect((input.element as HTMLInputElement).value).toBe("123456");
    wrapper.unmount();
  });

  it("keeps all six digits of a pasted code with a separator", async () => {
    const wrapper = mountStep();
    const input = wrapper.find("input");

    // a native maxlength of 6 would cut "123 456" to "123 45" before the separator is removed
    expect(input.attributes("maxlength")).not.toBe("6");
    await input.setValue("123 456");

    expect((input.element as HTMLInputElement).value).toBe("123456");
    wrapper.unmount();
  });

  it("keeps at most six digits", async () => {
    const wrapper = mountStep();
    const input = wrapper.find("input");

    await input.setValue("1234567");

    expect((input.element as HTMLInputElement).value).toBe("123456");
    wrapper.unmount();
  });

  it("emits verify with the code", async () => {
    const wrapper = mountStep();
    await wrapper.find("input").setValue("123456");

    await submitButton(wrapper).trigger("click");

    expect(wrapper.emitted("verify")).toEqual([["123456"]]);
    wrapper.unmount();
  });

  it("names the masked address in the subtitle", () => {
    const wrapper = mountStep();
    expect(wrapper.text()).toContain("LOGIN.MFA.SUBTITLE");
    expect(wrapper.text()).toContain("j•••h@acme.com");
    wrapper.unmount();
  });

  it("shows the countdown instead of the resend link", () => {
    const wrapper = mountStep({ resendSecondsLeft: 12 });

    expect(wrapper.text()).toContain('LOGIN.MFA.RESEND_COUNTDOWN:{"seconds":12}');
    expect(wrapper.findAll("button").some((b) => b.text() === "LOGIN.MFA.RESEND")).toBe(false);
    wrapper.unmount();
  });

  it("emits resend and back", async () => {
    const wrapper = mountStep();

    await wrapper
      .findAll("button")
      .find((b) => b.text() === "LOGIN.MFA.RESEND")!
      .trigger("click");
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "LOGIN.MFA.BACK")!
      .trigger("click");

    expect(wrapper.emitted("resend")).toHaveLength(1);
    expect(wrapper.emitted("back")).toHaveLength(1);
    wrapper.unmount();
  });

  it("hides the field and resend on a final error", () => {
    const wrapper = mountStep({ error: "Too many incorrect codes.", isFinal: true });

    expect(wrapper.find("input").exists()).toBe(false);
    expect(wrapper.text()).not.toContain("LOGIN.MFA.RESEND");
    expect(wrapper.find('[role="alert"]').text()).toContain("Too many incorrect codes.");
    expect(wrapper.text()).toContain("LOGIN.MFA.BACK");
    wrapper.unmount();
  });

  it("keeps the field after a wrong code and shows the error", () => {
    const wrapper = mountStep({ error: "That code didn't work." });

    expect(wrapper.find("input").exists()).toBe(true);
    expect(wrapper.find('[role="alert"]').text()).toContain("That code didn't work.");
    wrapper.unmount();
  });

  it("renders the remember-me notice", () => {
    expect(mountStep().text()).not.toContain("LOGIN.MFA.REMEMBER_ME_IGNORED");
    const wrapper = mountStep({ rememberMeIgnored: true });
    expect(wrapper.text()).toContain("LOGIN.MFA.REMEMBER_ME_IGNORED");
    wrapper.unmount();
  });

  it("announces a resent code", () => {
    const wrapper = mountStep({ codeResent: true });
    expect(wrapper.find('[aria-live="polite"]').text()).toContain("LOGIN.MFA.CODE_RESENT");
    wrapper.unmount();
  });
});
