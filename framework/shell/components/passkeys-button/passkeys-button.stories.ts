import { provide } from "vue";
import type { Meta, StoryObj } from "@storybook/vue3-vite";
import PasskeysButton from "@shell/components/passkeys-button/passkeys-button.vue";
import { VcPopupContainer } from "@shell/_internal/popup";
import { CloseSettingsMenuKey } from "@framework/injection-keys";
import { resetSignInMethods } from "@shell/auth/sign-in/passkeys";
import { jsonResponse, useSharedPopupContainer, useStoryFetch } from "../../../../.storybook/story-mocks";

/**
 * Settings menu action that opens the passkeys popup. It shows only when the platform offers passkeys.
 */
const meta = {
  title: "Shared/PasskeysButton",
  component: PasskeysButton,
  tags: ["autodocs"],
  decorators: [
    () => ({
      components: { VcPopupContainer },
      setup() {
        resetSignInMethods();
        useStoryFetch((url) => {
          if (url.pathname === "/api/platform/security/sign-in-methods") {
            return jsonResponse([
              { name: "Password", kind: "Password" },
              { name: "Passkey", kind: "Passkey" },
            ]);
          }
          if (url.pathname === "/api/platform/security/currentuser/sign-in-methods") {
            return jsonResponse([
              { name: "Password", kind: "Password", canCreateKey: true, keys: [{ id: "pwd" }] },
              {
                name: "Passkey",
                kind: "Passkey",
                canCreateKey: true,
                canRenameKey: true,
                canDeleteKey: true,
                keys: [{ id: "k1", name: "iCloud Keychain", state: "BackedUp", createdDate: "2026-11-12T09:30:00Z" }],
              },
            ]);
          }
          return undefined;
        });
        provide(CloseSettingsMenuKey, () => {});
        return { ownsPopups: useSharedPopupContainer() };
      },
      template: `
        <div class="tw-w-[300px] tw-rounded-lg tw-border tw-border-solid tw-border-neutrals-200 tw-bg-additional-50 tw-p-1">
          <story />
          <VcPopupContainer v-if="ownsPopups" />
        </div>
      `,
    }),
  ],
  parameters: {
    docs: {
      description: {
        component:
          "Settings menu action that opens the passkeys popup. The shell registers it; it renders only when the platform lists the Passkey sign-in method.",
      },
    },
  },
} satisfies Meta<typeof PasskeysButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
