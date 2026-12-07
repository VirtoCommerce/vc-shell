import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import PasskeysButton from "./passkeys-button.vue";
import { CloseSettingsMenuKey } from "@framework/injection-keys";

const mockOpen = vi.fn();
vi.mock("@core/composables/usePopup", () => ({
  usePopup: () => ({ open: mockOpen }),
}));

vi.mock("@shell/components/passkeys", () => ({
  Passkeys: { template: "<div />" },
}));

const mockOffered = vi.fn();
vi.mock("@shell/auth/sign-in/passkeys", () => ({
  isPasskeyOffered: () => mockOffered(),
}));

const SettingsMenuItemStub = {
  template: '<div data-stub="SettingsMenuItem" @click="$emit(\'trigger:click\')"><slot /></div>',
  props: ["icon", "title"],
  emits: ["trigger:click"],
};

async function factory(closeSettingsMenu?: () => void) {
  const wrapper = mount(PasskeysButton, {
    global: {
      stubs: { SettingsMenuItem: SettingsMenuItemStub },
      provide: closeSettingsMenu ? { [CloseSettingsMenuKey as symbol]: closeSettingsMenu } : {},
      mocks: { $t: (k: string) => k },
    },
  });
  await flushPromises();
  return wrapper;
}

const item = (wrapper: Awaited<ReturnType<typeof factory>>) => wrapper.find('[data-stub="SettingsMenuItem"]');

describe("PasskeysButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOffered.mockResolvedValue(true);
  });

  it("shows when the platform offers passkeys", async () => {
    expect(item(await factory()).exists()).toBe(true);
  });

  it("stays hidden when the platform doesn't offer passkeys", async () => {
    mockOffered.mockResolvedValue(false);
    expect(item(await factory()).exists()).toBe(false);
  });

  it("closes the settings menu and opens the passkeys", async () => {
    const closeFn = vi.fn();
    const wrapper = await factory(closeFn);
    await item(wrapper).trigger("click");
    expect(closeFn).toHaveBeenCalled();
    expect(mockOpen).toHaveBeenCalled();
  });
});
