---
title: LoginPage
category: composables
group: utilities
internal: true
---

# LoginPage

Full-page login screen with username/password form, SSO external provider support, and forgot-password navigation. Wraps `VcAuthLayout` and uses `useUserManagement` for authentication. This is the primary entry point for user authentication in vc-shell applications, supporting both standard credential-based login and SSO/external provider authentication.

## When to Use

- As the primary sign-in entry point for the application
- When you need SSO provider buttons alongside standard credentials
- Use `ssoOnly` mode to hide the credentials form and require external provider login
- The standard vc-shell routing maps `/login` to this page

## Basic Usage

```vue
<template>
  <Login
    title="Welcome back"
    subtitle="Sign in to your account"
  />
</template>
```

SSO-only mode:

```vue
<template>
  <Login
    sso-only
    title="Sign in with your corporate account"
    subtitle="Use your company credentials to continue"
  />
</template>
```

## Key Props

| Prop         | Type      | Default               | Description                                                                  |
| ------------ | --------- | --------------------- | ---------------------------------------------------------------------------- |
| `logo`       | `string`  | -                     | Fallback logo image URL (used when the platform UI-settings logo is not set) |
| `background` | `string`  | -                     | Custom background image URL                                                  |
| `title`      | `string`  | i18n `LOGIN.TITLE`    | Page heading text                                                            |
| `subtitle`   | `string`  | i18n `LOGIN.SUBTITLE` | Page subheading text                                                         |
| `ssoOnly`    | `boolean` | `false`               | Hide credentials form, show only SSO providers                               |

## Recipe: Router Configuration

```ts
import { Login } from "@vc-shell/framework";

const routes = [
  {
    path: "/login",
    name: "Login",
    component: Login,
    meta: { public: true },
    props: {
      title: "Operations Console",
      subtitle: "Sign in to manage your store",
      logo: "/assets/vendor-logo.svg",
    },
  },
];
```

## Recipe: Custom Branded Login with SSO

```vue
<script setup lang="ts">
import { Login } from "@vc-shell/framework";
</script>

<template>
  <Login
    title="Acme Commerce"
    subtitle="Vendor management platform"
    logo="/assets/acme-logo.svg"
    background="/assets/acme-background.jpg"
  />
</template>
```

When SSO providers are configured on the platform, the login page automatically displays provider buttons below the credentials form. No additional configuration is needed in the component.

## Recipe: Extension Point for Custom Content

The login page supports the `auth:after-form` extension point, allowing modules to inject content below the login form:

```ts
// In your module setup
import { markRaw } from "vue";
import { useExtensionPoint } from "@vc-shell/framework";

const { add } = useExtensionPoint("auth:after-form");

add({
  id: "auth-footer",
  component: markRaw(CustomAuthFooter),
  props: { message: "By signing in, you agree to our Terms of Service." },
});
```

## Features

- **Auto-detects SSO providers**: Calls `useExternalProvider().getProviders()` on mount and renders provider buttons only when providers are available
- **Expired password redirect**: Redirects to the `ChangePassword` route when `user.passwordExpired` is `true` after successful credential authentication
- **Extension point support**: The `auth:after-form` extension point allows plugins to inject content below the form (terms of service, help links, etc.)
- **Inline error messages**: Displays error messages for invalid credentials and generic authentication errors directly in the form
- **Forgot password link**: Navigates to the `ForgotPassword` route
- **Sign-in code (multi-factor authentication)**: When the platform requires a second factor, the page asks for the code it emailed before signing in
- **Passkeys**: When the platform offers passkeys, a "Sign in with a passkey" button signs in with the browser's passkey prompt

## Details

- **Auth layout**: Renders inside `VcAuthLayout`, which provides the centered card design with the logo at the top and the background image filling the page.
- **Public route**: This page must be accessible without authentication. The route should have `meta: { public: true }` or be excluded from authentication guards.
- **SSO auto-detection**: The page fetches available providers asynchronously. If the API call fails or returns an empty list, only the credentials form is shown.
- **Password expiry flow**: After successful login, if the API response indicates `passwordExpired`, the page redirects to the `ChangePassword` route (`router.push({ name: "ChangePassword" })`) instead of the main application. No `forced` query param is passed; wire that separately via route props if you need it.
- **Remember me**: The "Remember me" checkbox asks the platform for a persistent session cookie instead of a browser-session one. It has no effect when the sign-in needs a code (see below); the code step says so when the box is checked.

## Multi-factor Authentication

With [vc-module-mfa](https://github.com/VirtoCommerce/vc-module-mfa) installed (platform 3.1101 or later) and `MultiFactorAuthentication.Enabled` on (Settings > Platform > Security), a correct password is answered with `requiresTwoFactor`, and the page continues with a code step instead of signing in. Apps need no changes: no extra route, no setup.

1. The page asks the platform for a code with the password grant (`POST /connect/token`). The module emails the code and answers with a sign-in token and the masked address.
2. The user enters the 6-digit code. The page checks it with the `mfa` grant on the cookie sign-in endpoint (`POST /api/platform/security/sign-in`), which signs the user in with the session cookie.
3. The page loads the user and continues as after a password: `ChangePassword` when the password expired, otherwise the saved deep link.

Only platform endpoints are called; the shell does not use the module's own API. Without the module, or with MFA off, the page signs in as before.

- **Wrong code**: the field is cleared and the step stays. Any other failure (too many wrong codes, an expired step, a locked account) leaves only "Back to sign in".
- **Resend**: available after the countdown the module reports (30 s by default). It asks the platform again with the same password, which the page keeps in memory only while the step is open.
- **Reloading the page** on the code step returns to the password form.
- **Invitation and password reset**: when the sign-in after the new password needs a code, these pages send the user to the login page, which asks for it.
- **Pasting a code** with spaces or dashes keeps its six digits.
- **Which setting applies**: the page follows the global setting, as the platform's Backoffice sign-in does. Store, organization and user MFA modes apply to storefront sign-ins.
- **Remember me** has no effect after a code: the platform's cookie sign-in endpoint takes no such option, so the session ends with the browser.
- **No access token after a code**: the page doesn't request a bearer token (that would need a second code). `getAccessToken()` returns `null` for such a session, and the AI agent is hidden, as it is after a sign-in with an external provider.
- **Known limitation**: with the global setting off, a user whose own store or organization requires MFA signs in without a code, but the token request after the cookie sign-in makes the module email a code nobody enters.

## Passkeys

With [vc-module-passkeys](https://github.com/VirtoCommerce/vc-module-passkeys) installed (platform 3.1107 or later), the page shows "Sign in with a passkey" next to the SSO providers. Apps need no changes.

1. On mount the page asks the platform for its sign-in methods (`GET /api/platform/security/sign-in-methods`, anonymous). The button shows only when the list has `Passkey` and the browser supports passkeys.
2. On click the page gets the WebAuthn options from the module (`POST /api/passkeys/request-options`) and opens the browser's passkey prompt.
3. The page signs in with the `passkey` grant on the cookie sign-in endpoint (`POST /api/platform/security/sign-in`), loads the user and continues as after a password.

The module's own API is called only when the platform lists the method. A passkey sign-in asks for no code: the passkey is already a second factor.

- **Closing the prompt** shows nothing; the user can pick the password form instead.
- **An unknown passkey** (deleted, or made for another site) reads "This passkey isn't recognized".
- **`ssoOnly`** hides the button: an SSO-only page keeps to the organization's providers.
- **Remember me** doesn't apply: the session ends with the browser, as after a code.
- **Adding and managing passkeys** happens in the settings menu, under **Passkeys** (see [Passkeys](../../components/passkeys/passkeys.docs.md)). A passkey added in another app on the same platform (Admin Shell) works here too.

## Tips

- The `ssoOnly` prop completely hides the username/password form. Use this when your organization requires all users to authenticate through a corporate identity provider.
- Props like `title` and `subtitle` support i18n keys. Pass a translation key (e.g., `"MY_MODULE.LOGIN_TITLE"`) and the component will resolve it through vue-i18n.
- If both credentials and SSO are available, the SSO buttons appear below the credentials form, separated by an "or" divider.
- The login page is typically the first thing new users see. Customize the `logo` and `background` to make a strong brand impression.

## Related Components

- **VcAuthLayout** - The underlying centered card layout
- **ExternalProviders** - SSO provider button list
- **Passkeys** - The settings popup where users add and manage their passkeys
- **ForgotPasswordPage** - Linked from the "Forgot password?" button
- **ChangePasswordPage** - Redirect target for expired passwords
