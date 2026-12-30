import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { SharedDepConfig } from "@vc-shell/mf-config";

const TYPES = "@vc-shell/types";

export interface ModulePackageJson {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** Whether the module installs @vc-shell/types, the framework's types without its code and dependencies. */
export const usesTypesPackage = (pkg: ModulePackageJson) =>
  Boolean(pkg.dependencies?.[TYPES] ?? pkg.devDependencies?.[TYPES]);

/**
 * Puts the framework's export names, which @vc-shell/types ships, into node_modules/@vc-shell/framework.
 *
 * Module Federation reads the names of a shared package from node_modules, even with `import: false`, and
 * without them it generates different code. Its `shareKey` option can point it at another package, but then
 * it lists the lazy shares under names the host doesn't have.
 */
export function putFrameworkStub(projectRoot: string): void {
  const target = path.join(projectRoot, "node_modules/@vc-shell/framework");
  // The module has the framework itself too, e.g. for its tests: that one has the names already
  if (fs.existsSync(target) && !isStub(target)) return;

  const require = createRequire(path.join(projectRoot, "package.json"));
  const stub = path.join(path.dirname(require.resolve(`${TYPES}/package.json`)), "dist/framework");
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(stub, target, { recursive: true });
}

/**
 * Shared packages that come with the framework but not with @vc-shell/types. A module that uses one declares it,
 * and the type check fails if it doesn't, so Module Federation needn't warn every module that they are missing.
 */
const NOT_IN_TYPES = ["lodash-es", "@vueuse/core"];

export const sharedWithTypes = (shared: Record<string, SharedDepConfig>) =>
  Object.fromEntries(
    Object.entries(shared).map(([name, config]) => [
      name,
      NOT_IN_TYPES.includes(name) ? { ...config, suppressMissingImportWarning: true } : config,
    ]),
  );

function isStub(dir: string): boolean {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).fromTypes === true;
  } catch {
    return false;
  }
}
