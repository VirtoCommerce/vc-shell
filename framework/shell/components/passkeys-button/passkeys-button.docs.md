---
title: PasskeysButton
category: composables
group: utilities
internal: true
---

# PasskeysButton

Settings menu action that opens the [Passkeys](../passkeys/passkeys.docs.md) popup. The shell registers it in the `account` group (order 40, after **Change password**); it renders only when the platform offers passkeys.

## When to Use

- The shell already adds it to every app's settings menu. Apps don't register it.
- Do NOT use outside the settings menu (it depends on `CloseSettingsMenuKey` injection).

## Basic Usage

Registered by the shell bootstrap:

```ts
settingsMenu.register({ id: "passkeys", group: "account", order: 40, component: PasskeysButton });
```

## Key Props

This component has no props.

## Details

- **Visibility**: on mount it asks the platform for its sign-in methods (`GET /api/platform/security/sign-in-methods`, once per page, shared with the login page) and shows when the list has `Passkey`. Without the passkeys module, or on a platform without sign-in methods, the menu has no such item.
- **Flow**: click -> close the settings menu -> open the Passkeys popup.

## Tips

- The item uses the `lucide-fingerprint` icon and the i18n key `SHELL.ACCOUNT.PASSKEYS`.

## Related Components

- [Passkeys](../passkeys/passkeys.docs.md) -- the popup it opens
- [ChangePasswordButton](../change-password-button/change-password-button.docs.md) -- sibling account action
- [SettingsMenu](../settings-menu/settings-menu.docs.md) -- parent container
