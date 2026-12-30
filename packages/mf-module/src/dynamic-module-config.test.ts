// @vitest-environment node

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("@module-federation/vite", () => ({
  federation: vi.fn((config: any) => ({ name: "mf-plugin", _config: config })),
}));

vi.mock("@vitejs/plugin-vue", () => ({
  default: vi.fn(() => ({ name: "vue-plugin" })),
}));

import dynamicModuleConfiguration from "./dynamic-module-config";
import { SHARED_DEP_NAMES } from "@vc-shell/mf-config";

describe("dynamicModuleConfiguration (MF)", () => {
  const pkg = { name: "reviews", version: "1.0.0" };

  beforeEach(() => {
    delete process.env.APP_BASE_PATH;
  });

  it("derives base from package name by default", () => {
    const config = dynamicModuleConfiguration(pkg, {
      compatibility: { framework: "^2.0.0" },
    });
    expect(config.base).toBe("/apps/reviews/");
  });

  it("uses APP_BASE_PATH env var when set", () => {
    process.env.APP_BASE_PATH = "/custom/path/";
    const config = dynamicModuleConfiguration(pkg, {
      compatibility: { framework: "^2.0.0" },
    });
    expect(config.base).toBe("/custom/path/");
  });

  it("produces MF remote config with correct name and exposes", () => {
    const config = dynamicModuleConfiguration(pkg, {
      compatibility: { framework: "^2.0.0" },
    });

    expect(config.plugins).toBeDefined();
    const mfPlugin = (config.plugins as any[]).find((p: any) => p._config);
    expect(mfPlugin._config.name).toBe("reviews");
    expect(mfPlugin._config.filename).toBe("remoteEntry.js");
    expect(mfPlugin._config.exposes["./Module"]).toBe("./src/modules/index.ts");
  });

  it("uses custom entry point when provided", () => {
    const config = dynamicModuleConfiguration(pkg, {
      entry: "./src/custom.ts",
      compatibility: { framework: "^2.0.0" },
    });

    const mfPlugin = (config.plugins as any[]).find((p: any) => p._config);
    expect(mfPlugin._config.exposes["./Module"]).toBe("./src/custom.ts");
  });

  it("sets build target to esnext", () => {
    const config = dynamicModuleConfiguration(pkg, {
      compatibility: { framework: "^2.0.0" },
    });
    expect(config.build?.target).toBe("esnext");
  });

  it("includes shared deps with singleton: true", () => {
    const config = dynamicModuleConfiguration(pkg, {
      compatibility: { framework: "^2.0.0" },
    });
    const mfPlugin = (config.plugins as any[]).find((p: any) => p._config);
    expect(mfPlugin._config.shared.vue.singleton).toBe(true);
    expect(mfPlugin._config.shared["@vc-shell/framework"].singleton).toBe(true);
  });

  it("stripExternalStyles plugin has buildStart hook for path normalization", () => {
    const config = dynamicModuleConfiguration({ name: "test-module", version: "1.0.0" }, {});
    const stripPlugin = config.plugins?.flat().find((p: any) => p?.name === "strip-external-styles");
    expect(stripPlugin).toBeDefined();
    expect(typeof (stripPlugin as any).buildStart).toBe("function");
    expect(typeof (stripPlugin as any).transform).toBe("function");
  });

  it("uses custom exposes when provided", () => {
    const config = dynamicModuleConfiguration(pkg, {
      exposes: { "./custom": "./src/custom.ts" },
      compatibility: { framework: "^2.0.0" },
    });
    const mfPlugin = (config.plugins as any[]).find((p: any) => p._config);
    expect(mfPlugin._config.exposes["./custom"]).toBe("./src/custom.ts");
    expect(mfPlugin._config.exposes["./Module"]).toBeUndefined();
  });

  describe("a module with @vc-shell/types", () => {
    let root: string;
    const typesPkg = { ...pkg, devDependencies: { "@vc-shell/types": "^2.20.0" } };
    const sharedOf = (config: any) => config.plugins.find((p: any) => p._config)._config.shared;

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), "mf-module-"));
      const stub = path.join(root, "node_modules/@vc-shell/types/dist/framework");
      fs.mkdirSync(stub, { recursive: true });
      fs.writeFileSync(path.join(stub, "package.json"), '{ "name": "@vc-shell/framework", "fromTypes": true }');
      fs.writeFileSync(path.join(root, "node_modules/@vc-shell/types/package.json"), '{ "name": "@vc-shell/types" }');
    });

    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it("has the export names in node_modules/@vc-shell/framework", () => {
      dynamicModuleConfiguration(typesPkg, { root });
      expect(fs.existsSync(path.join(root, "node_modules/@vc-shell/framework/package.json"))).toBe(true);
    });

    it("shares the same packages under the same names as a module with the framework", () => {
      const withTypes = sharedOf(dynamicModuleConfiguration(typesPkg, { root }));
      expect(Object.keys(withTypes)).toEqual(Object.keys(sharedOf(dynamicModuleConfiguration(pkg))));
      expect(Object.values(withTypes).every((config: any) => config.import === false)).toBe(true);
    });

    it("leaves node_modules alone when the module has the framework", () => {
      dynamicModuleConfiguration(pkg, { root });
      expect(fs.existsSync(path.join(root, "node_modules/@vc-shell/framework"))).toBe(false);
    });
  });

  describe("appId / moduleRoot — outDir resolution", () => {
    it('defaults outDir to "dist/mf" when appId is absent', () => {
      const config = dynamicModuleConfiguration(pkg, {});
      expect(config.build?.outDir).toBe("dist/mf");
    });

    it("resolves outDir under process.cwd() when appId is set without moduleRoot", () => {
      const config = dynamicModuleConfiguration(pkg, { appId: "my-app" });
      expect(config.build?.outDir).toBe(path.resolve(process.cwd(), "plugins", "my-app"));
    });

    it("resolves outDir under the provided moduleRoot when both are set", () => {
      const config = dynamicModuleConfiguration(pkg, {
        appId: "vendor-portal",
        moduleRoot: "/abs/module/root",
      });
      expect(config.build?.outDir).toBe("/abs/module/root/plugins/vendor-portal");
    });

    it("enables emptyOutDir whenever appId is set", () => {
      const config = dynamicModuleConfiguration(pkg, {
        appId: "my-app",
        moduleRoot: "/abs/root",
      });
      expect(config.build?.emptyOutDir).toBe(true);
    });

    it("leaves emptyOutDir undefined when appId is absent (preserves Vite default)", () => {
      const config = dynamicModuleConfiguration(pkg, {});
      expect(config.build?.emptyOutDir).toBeUndefined();
    });
  });

  describe("build entry", () => {
    let root: string;

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), "mf-module-"));
    });

    afterEach(() => {
      fs.rmSync(root, { recursive: true, force: true });
    });

    it("builds from the module entry when the project has no index.html", () => {
      const config = dynamicModuleConfiguration(pkg, { root });
      expect(config.build?.rollupOptions?.input).toBe("./src/modules/index.ts");
    });

    it("builds from a custom entry when the project has no index.html", () => {
      const config = dynamicModuleConfiguration(pkg, { root, entry: "./src/custom.ts" });
      expect(config.build?.rollupOptions?.input).toBe("./src/custom.ts");
    });

    it("leaves the build input to Vite when the project ships an index.html", () => {
      fs.writeFileSync(path.join(root, "index.html"), "<!doctype html>");
      const config = dynamicModuleConfiguration(pkg, { root });
      expect(config.build?.rollupOptions).toBeUndefined();
    });
  });

  it("works without options", () => {
    const config = dynamicModuleConfiguration(pkg);
    const mfPlugin = (config.plugins as any[]).find((p: any) => p._config);
    expect(mfPlugin._config.exposes["./Module"]).toBe("./src/modules/index.ts");
  });

  describe("remoteName — federation name override", () => {
    it("uses pkg.name as federation name when remoteName is absent", () => {
      const config = dynamicModuleConfiguration(pkg, {});
      const mfPlugin = (config.plugins as any[]).find((p: any) => p._config);
      expect(mfPlugin._config.name).toBe(pkg.name);
    });

    it("uses remoteName as federation name when provided", () => {
      const config = dynamicModuleConfiguration(pkg, {
        remoteName: "VirtoCommerce.MyModule",
      });
      const mfPlugin = (config.plugins as any[]).find((p: any) => p._config);
      expect(mfPlugin._config.name).toBe("VirtoCommerce.MyModule");
    });
  });
});

describe("stripExternalStyles transform", () => {
  let stripPlugin: any;

  beforeEach(() => {
    const config = dynamicModuleConfiguration({ name: "test-module", version: "1.0.0" }, {});
    stripPlugin = config.plugins?.flat().find((p: any) => p?.name === "strip-external-styles");
    stripPlugin.buildStart.call({});
  });

  it("strips CSS from shared dep in node_modules", () => {
    const result = stripPlugin.transform(
      "body{}",
      `${process.cwd()}/node_modules/@vc-shell/framework/assets/styles/index.css`,
    );
    expect(result).toEqual({ code: "", map: null });
  });

  it("strips Vue SFC style from shared dep in node_modules", () => {
    const result = stripPlugin.transform(
      ".comp{}",
      `${process.cwd()}/node_modules/@vc-shell/framework/ui/Component.vue?type=style&index=0`,
    );
    expect(result).toEqual({ code: "", map: null });
  });

  it("strips SCSS from scoped shared dep", () => {
    const result = stripPlugin.transform(
      "$var: red;",
      `${process.cwd()}/node_modules/@vc-shell/framework/assets/theme.scss`,
    );
    expect(result).toEqual({ code: "", map: null });
  });

  it("strips CSS from non-scoped shared dep (e.g. vue-i18n)", () => {
    const result = stripPlugin.transform("div{}", `${process.cwd()}/node_modules/vue-i18n/dist/style.css`);
    expect(result).toEqual({ code: "", map: null });
  });

  it("keeps CSS from non-shared npm package", () => {
    const result = stripPlugin.transform(".picker{}", `${process.cwd()}/node_modules/some-datepicker/dist/style.css`);
    expect(result).toBeNull();
  });

  it("keeps module's own CSS in src/", () => {
    const result = stripPlugin.transform(".my{}", `${process.cwd()}/src/components/MyComponent.scss`);
    expect(result).toBeNull();
  });

  it("keeps module's own Vue SFC style", () => {
    const result = stripPlugin.transform(".my{}", `${process.cwd()}/src/components/MyComponent.vue?type=style&index=0`);
    expect(result).toBeNull();
  });

  it("strips CSS from path outside project root (symlink/portal scenario)", () => {
    const result = stripPlugin.transform(".ext{}", `/some/other/project/node_modules/some-private-pkg/dist/style.css`);
    expect(result).toEqual({ code: "", map: null });
  });

  it("keeps Vue SFC style from non-shared dep in node_modules", () => {
    const result = stripPlugin.transform(
      ".picker{}",
      `${process.cwd()}/node_modules/some-datepicker/SomeComponent.vue?type=style&index=0`,
    );
    expect(result).toBeNull();
  });

  it("returns null for non-style files", () => {
    const result = stripPlugin.transform(
      "export default {}",
      `${process.cwd()}/node_modules/@vc-shell/framework/index.ts`,
    );
    expect(result).toBeNull();
  });

  it("strips all shared deps from SHARED_DEP_NAMES", () => {
    expect(SHARED_DEP_NAMES.length).toBeGreaterThan(0);
    for (const dep of SHARED_DEP_NAMES) {
      const result = stripPlugin.transform("body{}", `${process.cwd()}/node_modules/${dep}/dist/style.css`);
      expect(result).toEqual({ code: "", map: null });
    }
  });
});
