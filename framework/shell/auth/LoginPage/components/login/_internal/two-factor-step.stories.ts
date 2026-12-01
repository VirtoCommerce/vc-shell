import type { Meta, StoryObj } from "@storybook/vue3-vite";
import { expect, userEvent, within } from "storybook/test";
import { ref } from "vue";
import TwoFactorStep from "./TwoFactorStep.vue";

/**
 * The sign-in code step of the login page. It replaces the password form when the platform answers a
 * correct password with `requiresTwoFactor` (an MFA module is installed and enabled). Internal to `Login`:
 * apps don't place it themselves.
 */
const meta = {
  title: "Shared/Pages/LoginPage/TwoFactorStep",
  component: TwoFactorStep,
  tags: ["autodocs"],
  argTypes: {
    destination: {
      description: "Masked address the code went to",
      control: "text",
      table: { category: "Data", type: { summary: "string" }, defaultValue: { summary: "undefined" } },
    },
    error: {
      description: "Message of the last failure",
      control: "text",
      table: { category: "State", type: { summary: "string" }, defaultValue: { summary: "undefined" } },
    },
    isFinal: {
      description: "The failure can't be fixed with another code: only Back to sign in is left",
      control: "boolean",
      table: { category: "State", type: { summary: "boolean" }, defaultValue: { summary: "false" } },
    },
    codeResent: {
      description: "A new code was just sent",
      control: "boolean",
      table: { category: "State", type: { summary: "boolean" }, defaultValue: { summary: "false" } },
    },
    rememberMeIgnored: {
      description: "Remember me was checked; it has no effect on a sign-in with a code",
      control: "boolean",
      table: { category: "State", type: { summary: "boolean" }, defaultValue: { summary: "false" } },
    },
    resendSecondsLeft: {
      description: "Seconds before another code can be requested",
      control: "number",
      table: { category: "State", type: { summary: "number" }, defaultValue: { summary: "0" } },
    },
    sending: {
      description: "A code is being requested",
      control: "boolean",
      table: { category: "State", type: { summary: "boolean" }, defaultValue: { summary: "false" } },
    },
    verifying: {
      description: "The code is being checked",
      control: "boolean",
      table: { category: "State", type: { summary: "boolean" }, defaultValue: { summary: "false" } },
    },
    onVerify: {
      description: "The user submitted a 6-digit code",
      action: "verify",
      table: { category: "Events", type: { summary: "(code: string) => void" } },
    },
    onResend: {
      description: "The user asked for another code",
      action: "resend",
      table: { category: "Events", type: { summary: "() => void" } },
    },
    onBack: {
      description: "The user went back to the password form",
      action: "back",
      table: { category: "Events", type: { summary: "() => void" } },
    },
  },
  args: {
    destination: "j•••h@acme.com",
    error: undefined,
    isFinal: false,
    codeResent: false,
    rememberMeIgnored: false,
    resendSecondsLeft: 0,
    sending: false,
    verifying: false,
  },
  render: (args) => ({
    components: { TwoFactorStep },
    setup: () => ({ args }),
    template: '<div style="max-width: 400px; padding: 24px"><TwoFactorStep v-bind="args" /></div>',
  }),
  parameters: {
    docs: {
      description: {
        component:
          'Rendered by `Login` in place of the password form:\n\n```vue\n<TwoFactorStep v-if="twoFactor.active.value" :destination="..." @verify="verifyCode" @resend="twoFactor.resend" @back="backToPassword" />\n```',
      },
    },
  },
} satisfies Meta<typeof TwoFactorStep>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Right after the password: the code went to the masked address. */
export const Default: Story = {};

/** The platform did not name the address. */
export const WithoutDestination: Story = {
  args: { destination: undefined },
};

/** A wrong code: the field is cleared and the step stays usable. */
export const InvalidCode: Story = {
  args: { error: "That code didn't work. Check it and try again." },
};

/** A failure another code can't fix: only Back to sign in is left. */
export const FinalError: Story = {
  args: { error: "Too many incorrect codes. Wait a few minutes and sign in again.", isFinal: true },
};

/** Another code can be requested after the countdown. */
export const ResendCountdown: Story = {
  args: { resendSecondsLeft: 24 },
};

/** A new code was just sent. */
export const CodeResent: Story = {
  args: { codeResent: true, resendSecondsLeft: 30 },
};

/** Remember me was checked on the password form. */
export const RememberMeIgnored: Story = {
  args: { rememberMeIgnored: true },
};

/** Checking the code. */
export const Verifying: Story = {
  args: { verifying: true },
};

/** Arabic layout: the masked address keeps its own direction. */
export const RightToLeft: Story = {
  render: (args) => ({
    components: { TwoFactorStep },
    setup: () => ({ args }),
    template: '<div dir="rtl" style="max-width: 400px; padding: 24px"><TwoFactorStep v-bind="args" /></div>',
  }),
};

/** Typing: only digits are kept, Sign in turns on at six of them and submits the code. */
export const Interactive: Story = {
  render: (args) => ({
    components: { TwoFactorStep },
    setup: () => {
      const submitted = ref("");
      return { args, submitted };
    },
    template: `
      <div style="max-width: 400px; padding: 24px">
        <TwoFactorStep v-bind="args" @verify="submitted = $event" />
        <p data-testid="submitted">{{ submitted }}</p>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = await canvas.findByRole("textbox");
    const submit = canvas.getByRole("button", { name: "Sign in" });

    await userEvent.type(input, "12a3 45");
    await expect(input).toHaveValue("12345");
    await expect(submit).toBeDisabled();

    await userEvent.type(input, "6");
    await expect(submit).toBeEnabled();
    await userEvent.click(submit);
    await expect(canvas.getByTestId("submitted")).toHaveTextContent("123456");
  },
};
