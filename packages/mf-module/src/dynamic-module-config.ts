import fs from "node:fs";
import path from "node:path";
import vue from "@vitejs/plugin-vue";
import { federation } from "@module-federation/vite";
import type { UserConfig } from "vite";
import { REMOTE_SHARED } from "@vc-shell/mf-config";
import { stripExternalStyles } from "./strip-external-styles";
import { moduleTailwind } from "./module-tailwind";
import { putFrameworkStub, sharedWithTypes, usesTypesPackage, type ModulePackageJson } from "./framework-types";
import type { DynamicModuleOptions } from "./types";
import { viteBladePlugin } from "@vc-shell/config-generator";

export default function dynamicModuleConfiguration(
  pkg: ModulePackageJson,
  options: DynamicModuleOptions = {},
): UserConfig {
  const entry = options.entry ?? "./src/modules/index.ts";
  // A remote only needs remoteEntry.js. Without an index.html Vite has no build entry,
  // so build from the module entry unless the project ships its own page.
  const projectRoot = path.resolve(options.root ?? process.cwd());
  const hasHtmlEntry = fs.existsSync(path.resolve(projectRoot, "index.html"));
  const base = process.env.APP_BASE_PATH || `/apps/${pkg.name}/`;
  const remoteName = options.remoteName ?? pkg.name;

  const hasTypesPackage = usesTypesPackage(pkg);
  // before federation(), which looks the shared packages up in node_modules
  if (hasTypesPackage) putFrameworkStub(projectRoot);

  let outDir: string;
  let emptyOutDir: boolean | undefined;
  if (options.appId) {
    const moduleRoot = options.moduleRoot ?? process.cwd();
    outDir = path.resolve(moduleRoot, "plugins", options.appId);
    emptyOutDir = true;
  } else {
    outDir = "dist/mf";
    // emptyOutDir left undefined — preserves Vite's default (auto-clean for inside-root).
  }

  return {
    base,
    plugins: [
      viteBladePlugin(),
      moduleTailwind(entry, projectRoot, hasTypesPackage ? "@vc-shell/types" : "@vc-shell/framework"),
      stripExternalStyles(),
      vue(),
      federation({
        name: remoteName,
        filename: "remoteEntry.js",
        // "./Module" matches the platform's PluginRemote.exposed default
        // (AppManifestService.DefaultExposedModule in vc-platform). Plugin
        // authors who need a different key can override via `options.exposes`.
        exposes: options.exposes ?? {
          "./Module": entry,
        },
        shared: hasTypesPackage ? sharedWithTypes(REMOTE_SHARED) : { ...REMOTE_SHARED },
        dts: false,
      }),
    ],
    build: {
      target: "esnext",
      outDir,
      emptyOutDir,
      ...(hasHtmlEntry ? {} : { rollupOptions: { input: entry } }),
    },
  };
}
