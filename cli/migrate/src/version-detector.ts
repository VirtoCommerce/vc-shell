import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import semver from "semver";

// A module can have @vc-shell/types instead of the framework; the two share a version
const FRAMEWORK_PKGS = ["framework", "types"];

export function detectFrameworkVersion(cwd: string): string | null {
  const pkgPath = join(cwd, "package.json");
  if (!existsSync(pkgPath)) return null;

  const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
  const versionOf = (name: string): string | undefined => {
    const id = `@vc-shell/${name}`;
    return pkg.dependencies?.[id] ?? pkg.devDependencies?.[id] ?? pkg.peerDependencies?.[id];
  };
  const name = FRAMEWORK_PKGS.find(versionOf);
  if (!name) return null;
  const version = versionOf(name)!;

  if (version.startsWith("workspace:")) {
    return resolveFromNodeModules(cwd, name);
  }

  // For prerelease versions, minVersion preserves the prerelease tag
  const min = semver.minVersion(version);
  if (min) return min.version;

  const coerced = semver.coerce(version);
  return coerced ? coerced.version : null;
}

function resolveFromNodeModules(cwd: string, name: string): string | null {
  const nmPkgPath = join(cwd, "node_modules", "@vc-shell", name, "package.json");
  if (!existsSync(nmPkgPath)) return null;
  const pkg = JSON.parse(readFileSync(nmPkgPath, "utf-8"));
  return pkg.version ?? null;
}
