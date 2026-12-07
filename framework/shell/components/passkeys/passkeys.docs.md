---
title: Passkeys
category: composables
group: utilities
internal: true
---

# Passkeys

A popup where the signed-in user adds, renames and deletes their passkeys. It opens from **Passkeys** in the settings menu, which shows only when the platform offers passkeys ([vc-module-passkeys](https://github.com/VirtoCommerce/vc-module-passkeys), platform 3.1107 or later).

## Overview

The shell registers the settings menu item itself; apps need no changes. Signing in with a passkey is on the login page (see [LoginPage](../../auth/LoginPage/login-page.docs.md#passkeys)).

## Events

| Event   | Payload | Description               |
| ------- | ------- | ------------------------- |
| `close` | --      | The user closed the popup |

## Behavior

- **List**: the user's passkeys from `GET /api/platform/security/currentuser/sign-in-methods`, each with its name, where it lives (this device only, backed up, not backed up) and when it was created. A passkey without a name reads "Unnamed passkey".
- **Add**: the module gives the WebAuthn options (`POST /api/passkeys/creation-options`), the browser creates the passkey, and the module saves it (`POST /api/passkeys`), named after the authenticator. Closing the browser's prompt adds nothing and says nothing.
- **Rename**: the pencil turns the name into a field. Enter saves, Escape cancels and keeps the popup open.
- **Delete**: asks for confirmation in the row first (Escape or Cancel keeps the passkey).
- **Rename and delete** go through the platform (`PUT` / `DELETE /api/platform/security/currentuser/sign-in-methods/Passkey/keys/{id}`).

### What the platform allows

- The platform says whether keys can be added, renamed or deleted. While impersonating another user nothing can change; the popup says so and shows no buttons.
- The only way to sign in can't be deleted: when the passkey is the user's only key (no password, no other key), its delete button is disabled and its tooltip says why.
- When the platform refuses a change, its reason shows as an error notification.

## Usage

```ts
import { usePopup } from "@core/composables/usePopup";
import { Passkeys } from "@shell/components/passkeys";

const { open } = usePopup({ component: Passkeys });
open();
```

## Tips

- In a browser without passkeys the list still works, but there is no **Add a passkey** button; a hint says the browser can't create passkeys.
- A passkey belongs to the platform's domain, not to one app: a passkey added in Admin Shell signs in to every app on the same platform.

## CSS Variables

| Variable                 | Default               | Description                 |
| ------------------------ | --------------------- | --------------------------- |
| `--passkeys-text-color`  | `var(--neutrals-900)` | Passkey name                |
| `--passkeys-muted-color` | `var(--neutrals-500)` | Description, details, icons |
| `--passkeys-key-bg`      | `var(--neutrals-50)`  | Passkey row background      |
| `--passkeys-key-border`  | `var(--neutrals-200)` | Passkey row border          |
| `--passkeys-error-color` | `var(--danger-500)`   | "Couldn't load" message     |

## Related

- [PasskeysButton](../passkeys-button/passkeys-button.docs.md) -- the settings menu item that opens this popup
- [LoginPage](../../auth/LoginPage/login-page.docs.md#passkeys) -- signing in with a passkey
