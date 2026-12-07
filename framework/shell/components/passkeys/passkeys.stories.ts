import { ref } from "vue";
import type { Meta, StoryObj } from "@storybook/vue3-vite";
import Passkeys from "@shell/components/passkeys/passkeys.vue";
import { VcPopupContainer } from "@shell/_internal/popup";
import { VcButton } from "@ui/components/atoms/vc-button";
import type { ISignInKey, ISignInMethod } from "@shell/auth/sign-in/passkeys";
import { jsonResponse, useSharedPopupContainer, useStoryFetch } from "../../../../.storybook/story-mocks";

const laptop: ISignInKey = {
  id: "k1",
  name: "iCloud Keychain",
  state: "BackedUp",
  createdDate: "2026-11-12T09:30:00Z",
};
const yubikey: ISignInKey = { id: "k2", name: "YubiKey 5C", state: "DeviceOnly", createdDate: "2026-12-01T14:05:00Z" };
const unnamed: ISignInKey = { id: "k3", state: "NotBackedUp", createdDate: "2026-12-05T08:00:00Z" };

const password: ISignInMethod = { name: "Password", kind: "Password", canCreateKey: true, keys: [{ id: "pwd" }] };
const passkeyMethod = (keys: ISignInKey[], can = true): ISignInMethod => ({
  name: "Passkey",
  kind: "Passkey",
  canCreateKey: can,
  canRenameKey: can,
  canDeleteKey: can,
  keys,
});

/** Serves the user's sign-in methods; renames and deletes change them in memory */
function useSignInMethods(initial: ISignInMethod[] | number) {
  const methods = typeof initial === "number" ? undefined : structuredClone(initial);
  useStoryFetch((url, init) => {
    if (!url.pathname.startsWith("/api/platform/security/currentuser/sign-in-methods")) return undefined;
    if (!methods) return new Response(null, { status: initial as number });
    const keyId = decodeURIComponent(url.pathname.split("/keys/")[1] ?? "");
    const passkeys = methods.find((m) => m.name === "Passkey")!;
    if (init?.method === "DELETE") passkeys.keys = passkeys.keys!.filter((k) => k.id !== keyId);
    if (init?.method === "PUT") {
      const key = passkeys.keys!.find((k) => k.id === keyId)!;
      key.name = JSON.parse(init.body as string).name;
    }
    return init?.method ? new Response(null, { status: 204 }) : jsonResponse(methods);
  });
}

/**
 * The signed-in user's passkeys: add, rename, delete. Opens from **Passkeys** in the settings menu.
 */
const meta = {
  title: "Shared/Passkeys",
  component: Passkeys,
  tags: ["autodocs"],
  render: () => ({
    components: { Passkeys, VcPopupContainer, VcButton },
    setup() {
      const open = ref(true);
      const ownsPopups = useSharedPopupContainer();
      return { open, ownsPopups };
    },
    template: `
      <div>
        <VcButton @click="open = true">Open passkeys</VcButton>
        <Passkeys v-if="open" @close="open = false" />
        <VcPopupContainer v-if="ownsPopups" />
      </div>
    `,
  }),
  parameters: {
    docs: {
      description: {
        component:
          "Popup listing the user's passkeys with where each lives and when it was created. The platform says what may change; adding a passkey opens the browser's prompt, which Storybook can't complete.",
      },
    },
  },
} satisfies Meta<typeof Passkeys>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A password and three passkeys: one synced, one on a security key, one unnamed */
export const Default: Story = {
  decorators: [
    () => ({
      setup: () => useSignInMethods([password, passkeyMethod([laptop, yubikey, unnamed])]),
      template: "<story />",
    }),
  ],
};

/** No passkeys yet */
export const Empty: Story = {
  decorators: [
    () => ({
      setup: () => useSignInMethods([password, passkeyMethod([])]),
      template: "<story />",
    }),
  ],
};

/** The passkey is the user's only way to sign in, so it can't be deleted */
export const OnlySignInKey: Story = {
  decorators: [
    () => ({
      setup: () => useSignInMethods([{ ...password, keys: [] }, passkeyMethod([laptop])]),
      template: "<story />",
    }),
  ],
};

/** Impersonating another user: the platform allows no change */
export const ReadOnly: Story = {
  decorators: [
    () => ({
      setup: () => useSignInMethods([{ ...password, canCreateKey: false }, passkeyMethod([laptop, yubikey], false)]),
      template: "<story />",
    }),
  ],
};

/** The list couldn't be loaded */
export const LoadFailed: Story = {
  decorators: [
    () => ({
      setup: () => useSignInMethods(500),
      template: "<story />",
    }),
  ],
};
