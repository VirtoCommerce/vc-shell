/**
 * Builds @vc-shell/types from the built framework (framework/dist):
 *   - the declaration files the public API reaches,
 *   - dist/framework: a package named @vc-shell/framework with its export names and no code. Module
 *     Federation reads the names from node_modules/@vc-shell/framework, so mf-module copies it there,
 *   - the global types and the Tailwind config.
 *
 * Fails when the declarations import a package this one doesn't declare, or when a version range
 * differs from the framework's: otherwise the types that need it silently become `any`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import ts from "typescript";
import { SHARED_DEP_NAMES } from "@vc-shell/mf-config";
import { checkDependencies, packageNameOf, type Manifest } from "./dependencies.mjs";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const frameworkRoot = path.resolve(packageRoot, "../../framework");
const outDir = path.join(packageRoot, "dist");

const readManifest = (dir: string) =>
  JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as Manifest & {
    version: string;
    exports: Record<string, string | { types?: string; import?: string }>;
  };
const manifest = readManifest(packageRoot);
const framework = readManifest(frameworkRoot);

if (!fs.existsSync(path.join(frameworkRoot, "dist/index.d.ts"))) {
  throw new Error("framework/dist has no types. Run `yarn build:framework` first.");
}

fs.rmSync(outDir, { recursive: true, force: true });

// Entry points: every export of this package that has both types and a stub, taken from the framework's own map
const entries = Object.entries(manifest.exports).flatMap(([subpath, target]) => {
  if (typeof target === "string" || !target.import || !target.types) return [];
  const source = framework.exports[subpath];
  if (!source || typeof source === "string" || !source.types || !source.import) {
    throw new Error(`The framework has no entry point "${subpath}"`);
  }
  return [{ subpath, types: source.types, js: source.import, outTypes: target.types, outJs: target.import }];
});

function resolveDeclaration(from: string, specifier: string): string | undefined {
  const base = path.resolve(path.dirname(from), specifier);
  return [`${base}.d.ts`, base.replace(/\.js$/, ".d.ts"), path.join(base, "index.d.ts"), base].find(
    (file) => file.endsWith(".d.ts") && fs.existsSync(file),
  );
}

const isStyle = (specifier: string) =>
  /\.(css|scss)$/.test(specifier) || /^(normalize\.css|swiper\/css)/.test(specifier);

// 1. Declarations the public API reaches, at the same paths as in the framework package
const queue = [...entries.map((entry) => entry.types), "./globals.d.ts"].map((file) => path.join(frameworkRoot, file));
const copied = new Set<string>();
const imported = new Set<string>();

while (queue.length) {
  const file = queue.pop()!;
  if (copied.has(file)) continue;
  copied.add(file);

  const source = fs.readFileSync(file, "utf8");
  const info = ts.preProcessFile(source, true, true);
  queue.push(...info.referencedFiles.map((ref) => path.resolve(path.dirname(file), ref.fileName)));

  for (const { fileName: specifier } of [...info.importedFiles, ...info.typeReferenceDirectives]) {
    if (isStyle(specifier)) continue;
    if (!specifier.startsWith(".")) {
      imported.add(packageNameOf(specifier));
      continue;
    }
    const target = resolveDeclaration(file, specifier);
    if (!target) throw new Error(`${path.relative(frameworkRoot, file)} imports "${specifier}", which has no types`);
    queue.push(target);
  }

  const out = path.join(outDir, path.relative(frameworkRoot, file).replace(/^dist\//, ""));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(
    out,
    source
      .replace(/^import ["'][^"']+["'];\n/gm, (line) => (isStyle(line.split(/["']/)[1]) ? "" : line))
      .replace(/(["'])@vc-shell\/framework(?=["'/])/g, "$1@vc-shell/types")
      .replace(/\n?\/\/# sourceMappingURL=.*\s*$/, "\n"),
  );
}

// 2. Stubs. They throw if something does run them, e.g. a test that mounts a framework component
const { metafile } = await build({
  absWorkingDir: frameworkRoot,
  entryPoints: entries.map((entry) => entry.js),
  bundle: false,
  metafile: true,
  write: false,
  outdir: "stubs",
  outbase: ".",
});
const exportsByEntry = new Map(Object.values(metafile.outputs).map((output) => [output.entryPoint, output.exports]));

let names = 0;
for (const { subpath, js, outJs } of entries) {
  const exported = exportsByEntry.get(path.posix.normalize(js));
  if (!exported?.length) throw new Error(`Found no exports in ${js}`);
  names += exported.length;
  const out = path.join(packageRoot, outJs);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const id = path.posix.join("@vc-shell/framework", subpath);
  fs.writeFileSync(
    out,
    [
      `// Export names of ${id}, without its code. The host app provides the code at runtime.`,
      `throw new Error("${id} has no code here: @vc-shell/types is installed instead of the framework.");`,
      "const stub = undefined;",
      `export {\n${exported.map((name) => `  stub as ${name},`).join("\n")}\n};`,
      "",
    ].join("\n"),
  );
}

fs.writeFileSync(
  path.join(outDir, "framework/package.json"),
  `${JSON.stringify(
    {
      name: "@vc-shell/framework",
      version: manifest.version,
      description: "Export names of @vc-shell/framework, put here by @vc-shell/mf-module from @vc-shell/types",
      private: true,
      type: "module",
      // Module Federation loads the shared packages in the order of their dependencies on each other
      peerDependencies: Object.fromEntries(
        Object.entries({ ...framework.dependencies, ...framework.peerDependencies }).filter(([name]) =>
          SHARED_DEP_NAMES.some((shared) => shared === name),
        ),
      ),
      exports: {
        ...Object.fromEntries(entries.map(({ subpath, outJs }) => [subpath, `./${path.posix.basename(outJs)}`])),
        "./package.json": "./package.json",
      },
      fromTypes: true,
    },
    null,
    2,
  )}\n`,
);

// 3. Tailwind config: mf-module builds the module's own utilities with it
fs.copyFileSync(path.join(frameworkRoot, "tailwind.config.ts"), path.join(outDir, "tailwind.config.ts"));

const problems = checkDependencies(imported, manifest, framework);
if (problems.length) throw new Error(`packages/types/package.json is out of date:\n  ${problems.join("\n  ")}`);

for (const target of Object.values(manifest.exports)) {
  for (const file of typeof target === "string" ? [target] : Object.values(target)) {
    if (!fs.existsSync(path.join(packageRoot, file))) throw new Error(`"exports" names ${file}, which was not built`);
  }
}

console.log(`@vc-shell/types built: ${copied.size} declaration files, ${names} export names.`);
