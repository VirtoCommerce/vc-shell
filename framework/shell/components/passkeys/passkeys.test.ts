import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import Passkeys from "./passkeys.vue";
import type { ISignInMethod } from "@shell/auth/sign-in/passkeys";

const api = vi.hoisted(() => ({
  loadUserSignInMethods: vi.fn(),
  createPasskey: vi.fn(),
  renameSignInKey: vi.fn(),
  deleteSignInKey: vi.fn(),
  isPasskeySupported: vi.fn(),
}));

vi.mock("@shell/auth/sign-in/passkeys", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shell/auth/sign-in/passkeys")>();
  return { ...actual, ...api };
});

const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@core/notifications", () => ({ notification: notify }));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, named?: Record<string, unknown>) => (named ? `${key}:${JSON.stringify(named)}` : key),
  }),
}));

vi.mock("@ui/composables/useDateTimeFormat", () => ({
  useDateTimeFormat: () => ({ date: (value?: string) => (value ? value.slice(0, 10) : "") }),
}));

const stubs = {
  VcPopup: { template: "<div><slot name='content' /><slot name='footer' /></div>" },
  VcButton: {
    props: ["disabled", "title", "ariaLabel", "loading", "icon"],
    template:
      "<button :disabled='disabled' :title='title' :aria-label='ariaLabel' @click='$emit(\"click\")'><slot /></button>",
  },
  VcInput: {
    props: ["modelValue"],
    emits: ["update:modelValue"],
    methods: { focus() {} },
    template: "<input :value='modelValue' @input='$emit(\"update:modelValue\", $event.target.value)' />",
  },
  VcHint: { template: "<p class='hint'><slot /></p>" },
  VcIcon: { props: ["icon"], template: "<i :data-icon='icon' />" },
  VcLoading: { template: "<span />" },
};

const passkeyMethod = (keys: ISignInMethod["keys"], can = true): ISignInMethod => ({
  name: "Passkey",
  kind: "Passkey",
  canCreateKey: can,
  canRenameKey: can,
  canDeleteKey: can,
  keys,
});
const password: ISignInMethod = { name: "Password", kind: "Password", canCreateKey: true, keys: [{ id: "pwd" }] };

const laptop = { id: "k1", name: "MacBook", state: "BackedUp", createdDate: "2026-12-01T10:00:00Z" };
const phone = { id: "k2", state: "DeviceOnly" };

async function factory(methods: ISignInMethod[]) {
  api.loadUserSignInMethods.mockResolvedValue(methods);
  const wrapper = mount(Passkeys, { global: { stubs } });
  await flushPromises();
  return wrapper;
}

const button = (wrapper: Awaited<ReturnType<typeof factory>>, label: string) =>
  wrapper.findAll("button").find((b) => b.text() === label || b.attributes("aria-label")?.startsWith(label));

describe("Passkeys", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.isPasskeySupported.mockReturnValue(true);
    api.createPasskey.mockResolvedValue(true);
    api.renameSignInKey.mockResolvedValue(undefined);
    api.deleteSignInKey.mockResolvedValue(undefined);
  });

  it("lists the user's passkeys with where they live and when they were created", async () => {
    const wrapper = await factory([password, passkeyMethod([laptop, phone])]);
    const rows = wrapper.findAll("[data-test-id='passkey']");
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("MacBook");
    expect(rows[0].text()).toContain("COMPONENTS.PASSKEYS.STATES.BACKED_UP");
    expect(rows[0].text()).toContain('COMPONENTS.PASSKEYS.CREATED:{"date":"2026-12-01"}');
    expect(rows[0].find("i").attributes("data-icon")).toBe("lucide-cloud");
    expect(rows[1].text()).toContain("COMPONENTS.PASSKEYS.UNNAMED");
  });

  it("says when there are no passkeys", async () => {
    const wrapper = await factory([password, passkeyMethod([])]);
    expect(wrapper.text()).toContain("COMPONENTS.PASSKEYS.EMPTY");
  });

  it("says when the list can't be loaded", async () => {
    api.loadUserSignInMethods.mockRejectedValue(new Error("500"));
    const wrapper = mount(Passkeys, { global: { stubs } });
    await flushPromises();
    expect(wrapper.text()).toContain("COMPONENTS.PASSKEYS.ERRORS.LOAD_FAILED");
  });

  it("adds a passkey and reloads the list", async () => {
    const wrapper = await factory([password, passkeyMethod([])]);
    api.loadUserSignInMethods.mockResolvedValue([password, passkeyMethod([laptop])]);
    await wrapper.find("[data-test-id='passkey-add']").trigger("click");
    await flushPromises();
    expect(api.createPasskey).toHaveBeenCalled();
    expect(notify.success).toHaveBeenCalledWith("COMPONENTS.PASSKEYS.ADDED");
    expect(wrapper.findAll("[data-test-id='passkey']")).toHaveLength(1);
  });

  it("says nothing when the user closes the browser's prompt", async () => {
    api.createPasskey.mockResolvedValue(false);
    const wrapper = await factory([password, passkeyMethod([])]);
    await wrapper.find("[data-test-id='passkey-add']").trigger("click");
    await flushPromises();
    expect(notify.success).not.toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();
  });

  it("says the device already has a passkey of the account", async () => {
    const { PasskeyError } = await import("@shell/auth/sign-in/passkeys");
    api.createPasskey.mockRejectedValue(new PasskeyError("", "already_registered"));
    const wrapper = await factory([password, passkeyMethod([])]);
    await wrapper.find("[data-test-id='passkey-add']").trigger("click");
    await flushPromises();
    expect(notify.error).toHaveBeenCalledWith("COMPONENTS.PASSKEYS.ERRORS.ALREADY_REGISTERED");
  });

  it("can't add a passkey in a browser without them, and says so", async () => {
    api.isPasskeySupported.mockReturnValue(false);
    const wrapper = await factory([password, passkeyMethod([laptop])]);
    expect(wrapper.find("[data-test-id='passkey-add']").exists()).toBe(false);
    expect(wrapper.text()).toContain("COMPONENTS.PASSKEYS.NOT_SUPPORTED");
  });

  it("renames a passkey with Enter", async () => {
    const wrapper = await factory([password, passkeyMethod([laptop])]);
    await button(wrapper, "COMPONENTS.PASSKEYS.RENAME")!.trigger("click");
    const input = wrapper.find("input");
    await input.setValue("  Work laptop ");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(api.renameSignInKey).toHaveBeenCalledWith("Passkey", laptop, "Work laptop");
  });

  it("keeps the name when Escape cancels the rename", async () => {
    const wrapper = await factory([password, passkeyMethod([laptop])]);
    await button(wrapper, "COMPONENTS.PASSKEYS.RENAME")!.trigger("click");
    await wrapper.find("input").trigger("keydown", { key: "Escape" });
    expect(wrapper.find("input").exists()).toBe(false);
    expect(api.renameSignInKey).not.toHaveBeenCalled();
  });

  const confirmDelete = async (wrapper: Awaited<ReturnType<typeof factory>>) => {
    await button(wrapper, "COMPONENTS.PASSKEYS.DELETE")!.trigger("click");
    await wrapper.find("[data-test-id='passkey-delete-confirm']").trigger("click");
    await flushPromises();
  };

  it("asks in the row before deleting", async () => {
    const wrapper = await factory([password, passkeyMethod([laptop])]);
    await button(wrapper, "COMPONENTS.PASSKEYS.DELETE")!.trigger("click");
    expect(wrapper.text()).toContain('COMPONENTS.PASSKEYS.DELETE_CONFIRM:{"name":"MacBook"}');
    expect(api.deleteSignInKey).not.toHaveBeenCalled();
  });

  it("deletes a passkey once the user confirms", async () => {
    const wrapper = await factory([password, passkeyMethod([laptop])]);
    await confirmDelete(wrapper);
    expect(api.deleteSignInKey).toHaveBeenCalledWith("Passkey", laptop);
    expect(wrapper.find("[data-test-id='passkey-delete-confirm']").exists()).toBe(false);
  });

  it.each([
    ["Cancel", (w: Awaited<ReturnType<typeof factory>>) => button(w, "COMPONENTS.PASSKEYS.CANCEL")!.trigger("click")],
    [
      "Escape",
      (w: Awaited<ReturnType<typeof factory>>) => w.find("[role='group']").trigger("keydown", { key: "Escape" }),
    ],
  ])("keeps the passkey when %s dismisses the question", async (_, dismiss) => {
    const wrapper = await factory([password, passkeyMethod([laptop])]);
    await button(wrapper, "COMPONENTS.PASSKEYS.DELETE")!.trigger("click");
    await dismiss(wrapper);
    expect(wrapper.find("[data-test-id='passkey-delete-confirm']").exists()).toBe(false);
    expect(wrapper.text()).toContain("MacBook");
    expect(api.deleteSignInKey).not.toHaveBeenCalled();
  });

  it("shows why the platform refused a change", async () => {
    api.deleteSignInKey.mockRejectedValue(new Error("You can't delete your only sign-in key"));
    const wrapper = await factory([password, passkeyMethod([laptop])]);
    await confirmDelete(wrapper);
    expect(notify.error).toHaveBeenCalledWith("You can't delete your only sign-in key");
  });

  it("can't delete the only way to sign in", async () => {
    const wrapper = await factory([{ ...password, keys: [] }, passkeyMethod([laptop])]);
    const remove = button(wrapper, "COMPONENTS.PASSKEYS.DELETE")!;
    expect(remove.attributes("disabled")).toBeDefined();
    expect(remove.attributes("title")).toBe("COMPONENTS.PASSKEYS.LAST_KEY");
  });

  it("is read-only while the platform allows no change", async () => {
    const wrapper = await factory([{ ...password, canCreateKey: false }, passkeyMethod([laptop], false)]);
    expect(wrapper.text()).toContain("COMPONENTS.PASSKEYS.READ_ONLY");
    expect(button(wrapper, "COMPONENTS.PASSKEYS.RENAME")).toBeUndefined();
    expect(button(wrapper, "COMPONENTS.PASSKEYS.DELETE")).toBeUndefined();
    expect(wrapper.find("[data-test-id='passkey-add']").exists()).toBe(false);
  });
});
