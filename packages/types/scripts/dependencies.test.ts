// @vitest-environment node

import { describe, it, expect } from "vitest";
import { checkDependencies, packageNameOf } from "./dependencies.mjs";

describe("packageNameOf", () => {
  it("drops the subpath and keeps the scope", () => {
    expect(packageNameOf("@tiptap/core/dist/x")).toBe("@tiptap/core");
    expect(packageNameOf("date-fns/locale")).toBe("date-fns");
  });
});

describe("checkDependencies", () => {
  const framework = {
    dependencies: { gridstack: "^12.4.2" },
    peerDependencies: { vue: ">=3.4.0", "vee-validate": ">=4" },
  };

  it("accepts the packages the types import, at the framework's ranges", () => {
    const manifest = { dependencies: { gridstack: "^12.4.2" }, peerDependencies: { vue: ">=3.4.0" } };
    expect(checkDependencies(["gridstack", "vue", "@vue/runtime-core"], manifest, framework)).toEqual([]);
  });

  it("lets a peer of the framework be a dependency with its own range", () => {
    expect(checkDependencies(["vee-validate"], { dependencies: { "vee-validate": "^4.12.4" } }, framework)).toEqual([]);
  });

  it("names a package that is missing, unused or at another range", () => {
    const manifest = { dependencies: { gridstack: "^11.0.0", unused: "^1.0.0" } };
    expect(checkDependencies(["gridstack", "vue-i18n"], manifest, framework)).toEqual([
      'add "vue-i18n": the types import it',
      'remove "unused": the types no longer import it',
      'set "gridstack" to "^12.4.2", as in the framework (now "^11.0.0")',
    ]);
  });
});
