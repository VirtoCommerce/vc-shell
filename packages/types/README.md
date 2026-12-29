# @vc-shell/types

The types and export names of `@vc-shell/framework`, without its code and most of its dependencies.

A module (a Module Federation remote) gets the framework's code from the host app at runtime. To build, it needs only the types, so it can install this package instead of the framework. Its lockfile then has no packages that only the framework runs.

A host app needs the framework itself. So does a module that runs framework code on its own, for example in unit tests that mount framework components.

## Use it in a module

The module needs `@vc-shell/mf-module` and `@vc-shell/ts-config` of the same release.

1. In `package.json`, remove `@vc-shell/framework` and add this package to `devDependencies`:

   ```json
   "@vc-shell/types": "^2.20.0"
   ```

2. In `tsconfig.json`, replace `@vc-shell/framework/globals` in `compilerOptions.types`:

   ```json
   "types": ["vite/client", "@vc-shell/types/globals"]
   ```

The code doesn't change: it still imports from `@vc-shell/framework`, which is the name the host shares the framework under.

`lodash-es` and `@vueuse/core` are not included. A module that imports one of them declares it.

## How it works

- `@vc-shell/ts-config` points the framework's import paths at the types in this package. A module with its own `paths` repeats those entries, because `paths` are not merged.
- `dist/framework` holds the framework's export names. `@vc-shell/mf-module` copies it to `node_modules/@vc-shell/framework` before a build, because Module Federation reads the names from there. It leaves an installed framework alone.
- `yarn build` generates everything from `framework/dist`. It fails when the types import a package that `package.json` doesn't declare: without it those types would silently become `any`.
