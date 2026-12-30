export interface Manifest {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

/** "@scope/name/sub" → "@scope/name", "name/sub" → "name" */
export const packageNameOf = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

// Named in the declarations, and always there with vue or as this package itself
const PROVIDED = new Set(["@vue/runtime-core", "@vc-shell/framework"]);

/** What is wrong with the package's dependencies, given the packages its declarations import. */
export function checkDependencies(imported: Iterable<string>, manifest: Manifest, framework: Manifest): string[] {
  const own = { ...manifest.dependencies, ...manifest.peerDependencies };
  const used = new Set([...imported].filter((name) => !PROVIDED.has(name)));

  const missing = [...used].filter((name) => !own[name]).map((name) => `add "${name}": the types import it`);
  const unused = Object.keys(own)
    .filter((name) => !used.has(name))
    .map((name) => `remove "${name}": the types no longer import it`);
  // A peer of the framework can be a dependency here: then the range is this package's own
  const different = (["dependencies", "peerDependencies"] as const).flatMap((section) =>
    Object.entries(framework[section] ?? {})
      .filter(([name, range]) => used.has(name) && manifest[section]?.[name] && manifest[section][name] !== range)
      .map(([name, range]) => `set "${name}" to "${range}", as in the framework (now "${manifest[section]?.[name]}")`),
  );

  return [...missing, ...unused, ...different].sort();
}
