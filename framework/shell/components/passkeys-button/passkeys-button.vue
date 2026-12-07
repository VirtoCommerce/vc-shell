<template>
  <SettingsMenuItem
    v-if="offered"
    icon="lucide-fingerprint"
    :title="$t('SHELL.ACCOUNT.PASSKEYS')"
    @trigger:click="handleClick"
  />
</template>

<script lang="ts" setup>
// Shown when the platform offers passkeys (the passkeys module is installed)
import { inject, onMounted, ref } from "vue";
import { CloseSettingsMenuKey } from "@framework/injection-keys";
import { SettingsMenuItem } from "@shell/components/settings-menu-item";
import { usePopup } from "@core/composables/usePopup";
import { Passkeys } from "@shell/components/passkeys";
import { isPasskeyOffered } from "@shell/auth/sign-in/passkeys";

const offered = ref(false);
const { open } = usePopup({ component: Passkeys });
const closeSettingsMenu = inject(CloseSettingsMenuKey, undefined);

onMounted(async () => {
  offered.value = await isPasskeyOffered();
});

const handleClick = () => {
  closeSettingsMenu?.();
  open();
};
</script>
