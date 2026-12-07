<template>
  <VcPopup
    :title="t('COMPONENTS.PASSKEYS.TITLE')"
    is-mobile-fullscreen
    @close="emit('close')"
  >
    <template #content>
      <div class="vc-passkeys">
        <VcLoading :active="loading" />

        <p class="vc-passkeys__description">{{ t("COMPONENTS.PASSKEYS.DESCRIPTION") }}</p>

        <VcHint
          v-if="readOnly"
          class="vc-passkeys__note"
        >
          {{ t("COMPONENTS.PASSKEYS.READ_ONLY") }}
        </VcHint>

        <VcHint
          v-if="loadFailed"
          class="vc-passkeys__error"
        >
          {{ t("COMPONENTS.PASSKEYS.ERRORS.LOAD_FAILED") }}
        </VcHint>

        <ul
          v-else-if="rows.length"
          class="vc-passkeys__list"
        >
          <li
            v-for="row in rows"
            :key="row.key.id"
            class="vc-passkeys__key"
            data-test-id="passkey"
          >
            <VcIcon
              class="vc-passkeys__key-icon"
              :icon="row.icon"
              size="m"
              aria-hidden="true"
            />

            <!-- Enter saves and Escape cancels; Escape stops here so the popup stays open -->
            <div
              v-if="renaming === row.key.id"
              class="vc-passkeys__rename"
              @keydown.enter.prevent="rename(row.key)"
              @keydown.esc.stop.prevent="renaming = undefined"
            >
              <VcInput
                ref="renameInput"
                v-model="renameValue"
                class="vc-passkeys__rename-input"
                :label="t('COMPONENTS.PASSKEYS.NAME')"
                :maxlength="200"
              />
              <VcButton
                size="sm"
                icon="lucide-check"
                :disabled="!renameValue.trim()"
                :aria-label="t('COMPONENTS.PASSKEYS.SAVE')"
                :title="t('COMPONENTS.PASSKEYS.SAVE')"
                @click="rename(row.key)"
              />
              <VcButton
                size="sm"
                text
                icon="lucide-x"
                :aria-label="t('COMPONENTS.PASSKEYS.CANCEL')"
                :title="t('COMPONENTS.PASSKEYS.CANCEL')"
                @click="renaming = undefined"
              />
            </div>

            <!-- confirmed in the row: a confirmation popup over this one would dismiss it as an outside click -->
            <div
              v-else-if="deleting === row.key.id"
              class="vc-passkeys__confirm"
              role="group"
              :aria-label="t('COMPONENTS.PASSKEYS.DELETE')"
              @keydown.esc.stop.prevent="cancelDelete"
            >
              <span class="vc-passkeys__confirm-text">{{
                t("COMPONENTS.PASSKEYS.DELETE_CONFIRM", { name: row.name })
              }}</span>
              <div class="vc-passkeys__confirm-actions">
                <VcButton
                  ref="confirmDeleteButton"
                  size="sm"
                  variant="danger"
                  data-test-id="passkey-delete-confirm"
                  @click="remove(row.key)"
                >
                  {{ t("COMPONENTS.PASSKEYS.DELETE") }}
                </VcButton>
                <VcButton
                  size="sm"
                  variant="secondary"
                  @click="cancelDelete"
                >
                  {{ t("COMPONENTS.PASSKEYS.CANCEL") }}
                </VcButton>
              </div>
            </div>

            <template v-else>
              <div class="vc-passkeys__key-body">
                <span class="vc-passkeys__key-name">{{ row.name }}</span>
                <span
                  v-if="row.details"
                  class="vc-passkeys__key-details"
                  >{{ row.details }}</span
                >
              </div>
              <div class="vc-passkeys__actions">
                <VcButton
                  v-if="method?.canRenameKey"
                  size="sm"
                  text
                  icon="lucide-pencil"
                  :disabled="busy"
                  :title="t('COMPONENTS.PASSKEYS.RENAME')"
                  :aria-label="`${t('COMPONENTS.PASSKEYS.RENAME')}: ${row.name}`"
                  @click="startRename(row.key)"
                />
                <VcButton
                  v-if="method?.canDeleteKey"
                  size="sm"
                  text
                  icon="lucide-trash-2"
                  :disabled="busy || isLastKey"
                  :title="isLastKey ? t('COMPONENTS.PASSKEYS.LAST_KEY') : t('COMPONENTS.PASSKEYS.DELETE')"
                  :aria-label="`${t('COMPONENTS.PASSKEYS.DELETE')}: ${row.name}`"
                  @click="startDelete(row.key)"
                />
              </div>
            </template>
          </li>
        </ul>

        <p
          v-else-if="loaded"
          class="vc-passkeys__empty"
        >
          {{ t("COMPONENTS.PASSKEYS.EMPTY") }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="tw-flex tw-flex-col tw-flex-auto">
        <div class="tw-flex tw-justify-between tw-flex-auto">
          <VcButton
            variant="secondary"
            class="tw-me-3"
            @click="emit('close')"
          >
            {{ t("COMPONENTS.PASSKEYS.CLOSE") }}
          </VcButton>
          <VcButton
            v-if="canAdd"
            icon="lucide-plus"
            data-test-id="passkey-add"
            :loading="adding"
            :disabled="busy"
            @click="add"
          >
            {{ t("COMPONENTS.PASSKEYS.ADD") }}
          </VcButton>
        </div>
        <VcHint
          v-if="method?.canCreateKey && !supported"
          class="tw-mt-3"
        >
          {{ t("COMPONENTS.PASSKEYS.NOT_SUPPORTED") }}
        </VcHint>
      </div>
    </template>
  </VcPopup>
</template>

<script lang="ts" setup>
// The current user's passkeys. The platform lists them and says what may change (nothing while impersonating);
// the passkeys module creates a new one.
import { computed, nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import { VcButton } from "@ui/components/atoms/vc-button";
import { VcHint } from "@ui/components/atoms/vc-hint";
import { VcIcon } from "@ui/components/atoms/vc-icon";
import { VcLoading } from "@ui/components/atoms/vc-loading";
import { VcInput } from "@ui/components/molecules/vc-input";
import { VcPopup } from "@ui/components/organisms/vc-popup";
import { useDateTimeFormat } from "@ui/composables/useDateTimeFormat";
import { notification } from "@core/notifications";
import {
  PASSKEY_METHOD,
  PasskeyError,
  createPasskey,
  deleteSignInKey,
  isPasskeySupported,
  loadUserSignInMethods,
  renameSignInKey,
  type ISignInKey,
  type ISignInMethod,
} from "@shell/auth/sign-in/passkeys";

interface Emits {
  (event: "close"): void;
}

const emit = defineEmits<Emits>();

const { t } = useI18n({ useScope: "global" });
const { date } = useDateTimeFormat();

const supported = isPasskeySupported();

const methods = ref<ISignInMethod[]>([]);
const loaded = ref(false);
const loadFailed = ref(false);
const loadingList = ref(false);
const changing = ref(false);
const adding = ref(false);

const loading = computed(() => loadingList.value || changing.value);
const busy = computed(() => loading.value || adding.value);

const method = computed(() => methods.value.find((m) => m.name === PASSKEY_METHOD));

// impersonating, or an account the platform keeps read-only: no method may change
const readOnly = computed(
  () => methods.value.length > 0 && methods.value.every((m) => !m.canCreateKey && !m.canDeleteKey && !m.canRenameKey),
);

// the platform refuses to delete the only way to sign in (a password counts); the button says so first
const isLastKey = computed(() => methods.value.reduce((count, m) => count + (m.keys?.length ?? 0), 0) <= 1);

const canAdd = computed(() => !!method.value?.canCreateKey && supported);

const STATES: Record<string, { icon: string; title: string }> = {
  DeviceOnly: { icon: "lucide-laptop", title: "COMPONENTS.PASSKEYS.STATES.DEVICE_ONLY" },
  BackedUp: { icon: "lucide-cloud", title: "COMPONENTS.PASSKEYS.STATES.BACKED_UP" },
  NotBackedUp: { icon: "lucide-cloud-off", title: "COMPONENTS.PASSKEYS.STATES.NOT_BACKED_UP" },
};

const rows = computed(() =>
  (method.value?.keys ?? []).map((key) => {
    const state = key.state ? STATES[key.state] : undefined;
    const created = date(key.createdDate);
    return {
      key,
      name: key.name || t("COMPONENTS.PASSKEYS.UNNAMED"),
      icon: state?.icon ?? "lucide-fingerprint",
      details: [state && t(state.title), created && t("COMPONENTS.PASSKEYS.CREATED", { date: created })]
        .filter(Boolean)
        .join(" · "),
    };
  }),
);

async function load() {
  loadingList.value = true;
  try {
    methods.value = await loadUserSignInMethods();
    loadFailed.value = false;
  } catch {
    loadFailed.value = true;
  } finally {
    loaded.value = true;
    loadingList.value = false;
  }
}

/** Runs a change, says why it failed, and reloads the list either way */
async function change(work: () => Promise<void>) {
  changing.value = true;
  try {
    await work();
  } catch (error) {
    notification.error(
      error instanceof Error && error.message ? error.message : t("COMPONENTS.PASSKEYS.ERRORS.FAILED"),
    );
  } finally {
    changing.value = false;
  }
  await load();
}

function addErrorMessage(error: unknown) {
  const code = error instanceof PasskeyError ? error.code : undefined;
  if (code === "already_registered") return t("COMPONENTS.PASSKEYS.ERRORS.ALREADY_REGISTERED");
  if (code === "save_failed") return (error as Error).message || t("COMPONENTS.PASSKEYS.ERRORS.SAVE_FAILED");
  return t("COMPONENTS.PASSKEYS.ERRORS.FAILED");
}

async function add() {
  adding.value = true;
  let added = false;
  try {
    // false: the user closed the browser's prompt
    added = await createPasskey();
  } catch (error) {
    notification.error(addErrorMessage(error));
  } finally {
    adding.value = false;
  }
  if (!added) return;
  notification.success(t("COMPONENTS.PASSKEYS.ADDED"));
  await load();
}

const renaming = ref<string>();
const renameValue = ref("");
const renameInput = ref<InstanceType<typeof VcInput>[]>();

async function startRename(key: ISignInKey) {
  deleting.value = undefined;
  renaming.value = key.id;
  renameValue.value = key.name ?? "";
  await nextTick();
  renameInput.value?.[0]?.focus();
}

async function rename(key: ISignInKey) {
  const name = renameValue.value.trim();
  if (!name) return;
  renaming.value = undefined;
  if (name === key.name) return;
  await change(() => renameSignInKey(PASSKEY_METHOD, key, name));
}

const deleting = ref<string>();
const confirmDeleteButton = ref<InstanceType<typeof VcButton>[]>();

async function startDelete(key: ISignInKey) {
  renaming.value = undefined;
  deleting.value = key.id;
  await nextTick();
  (confirmDeleteButton.value?.[0]?.$el as HTMLElement | undefined)?.focus();
}

function cancelDelete() {
  deleting.value = undefined;
}

async function remove(key: ISignInKey) {
  deleting.value = undefined;
  await change(() => deleteSignInKey(PASSKEY_METHOD, key));
}

void load();
</script>

<style lang="scss">
:root {
  --passkeys-text-color: var(--neutrals-900);
  --passkeys-muted-color: var(--neutrals-500);
  --passkeys-key-bg: var(--neutrals-50);
  --passkeys-key-border: var(--neutrals-200);
  --passkeys-error-color: var(--danger-500);
}

.vc-passkeys {
  @apply tw-relative tw-flex tw-flex-col tw-gap-4;

  &__description {
    @apply tw-m-0 tw-text-sm tw-text-[color:var(--passkeys-muted-color)];
  }

  &__error {
    @apply tw-text-[color:var(--passkeys-error-color)];
  }

  &__list {
    @apply tw-m-0 tw-p-0 tw-list-none tw-flex tw-flex-col tw-gap-2;
  }

  &__key {
    @apply tw-flex tw-items-center tw-gap-3 tw-min-h-14 tw-py-2 tw-pe-2 tw-ps-3 tw-rounded-lg tw-border tw-border-solid
      tw-border-[color:var(--passkeys-key-border)] tw-bg-[color:var(--passkeys-key-bg)];
  }

  &__key-icon {
    @apply tw-shrink-0 tw-text-[color:var(--passkeys-muted-color)];
  }

  &__key-body {
    @apply tw-flex tw-flex-col tw-flex-1 tw-gap-0.5 tw-min-w-0;
  }

  &__key-name {
    @apply tw-text-sm tw-font-semibold tw-truncate tw-text-[color:var(--passkeys-text-color)];
  }

  &__key-details {
    @apply tw-text-xs tw-text-[color:var(--passkeys-muted-color)];
  }

  &__actions {
    // a disabled text button is white by default: the only key's delete stays visible, greyed, its tooltip says why
    --button-primary-text-color-disabled: var(--passkeys-muted-color);

    @apply tw-flex tw-shrink-0 tw-gap-0.5;
  }

  &__rename {
    @apply tw-flex tw-flex-1 tw-items-end tw-gap-1.5 tw-min-w-0;
  }

  &__rename-input {
    @apply tw-flex-1 tw-min-w-0;
  }

  &__confirm {
    @apply tw-flex tw-flex-1 tw-flex-wrap tw-items-center tw-justify-between tw-gap-2 tw-min-w-0;
  }

  &__confirm-text {
    @apply tw-flex-1 tw-min-w-48 tw-text-sm tw-text-[color:var(--passkeys-text-color)];
  }

  &__confirm-actions {
    @apply tw-flex tw-shrink-0 tw-gap-1.5;
  }

  &__empty {
    @apply tw-m-0 tw-text-sm tw-text-[color:var(--passkeys-muted-color)];
  }
}
</style>
