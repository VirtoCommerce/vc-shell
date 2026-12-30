import path from "node:path";
import { createRequire } from "node:module";
import type { Plugin } from "vite";
import tailwindcss from "tailwindcss";
// tailwindcss 3 has no "exports" map, so Node ESM needs the file name
import loadConfig from "tailwindcss/loadConfig.js";

const UTILITIES_ID = "virtual:vc-module-utilities.css";
// Ends in .css, so Vite's CSS pipeline (PostCSS, extraction into the module's stylesheet) handles it
const RESOLVED_UTILITIES_ID = "\0vc-module-utilities.css";

/**
 * Builds the module's own `tw-` classes into the stylesheet the host loads with the module. The host's
 * stylesheet holds only the classes the host uses, so a class only a module uses would have no rule.
 *
 * Uses the framework's Tailwind config (prefix, theme) over the module's sources. Only the utilities
 * layer: the host's stylesheet has the page reset and the `--tw-*` defaults already.
 */
export function moduleTailwind(entry: string, projectRoot: string, frameworkPackage = "@vc-shell/framework"): Plugin {
  const entryPath = path.resolve(projectRoot, entry);
  return {
    name: "vc-module-tailwind",
    // Loaded at build time, not when the config is created
    config() {
      const require = createRequire(path.join(projectRoot, "package.json"));
      // TypeScript inside node_modules: loadConfig reads it the way the host's Tailwind does
      const framework = loadConfig(require.resolve(`${frameworkPackage}/tailwind.config`));
      const tailwind = tailwindcss({ ...framework, content: [path.join(projectRoot, "src/**/*.{vue,js,ts,jsx,tsx}")] });
      return { css: { postcss: { plugins: [tailwind] } } };
    },
    resolveId: (id) => (id === UTILITIES_ID ? RESOLVED_UTILITIES_ID : null),
    load: (id) => (id === RESOLVED_UTILITIES_ID ? "@tailwind utilities;" : null),
    // The entry imports the utilities, so they go into its stylesheet
    transform(code, id) {
      if (path.resolve(id.split("?")[0]) !== entryPath) return null;
      return { code: `import "${UTILITIES_ID}";\n${code}`, map: null };
    },
  };
}
