import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

// Resolved from this module (import.meta), not from cwd: tests run both from the repo root and
// from framework/. jsdom rewrites import.meta.url to an http URL, so use import.meta.dirname.
const frameworkRoot = import.meta.dirname;
const scannedDirs = ["core", "ui", "shell"];

// Files that still need the component instance; each is left for a separate ticket (VM-1793).
// useErrorHandler emits on the calling component, VcColumn registers itself by instance.
const allowed = new Set([
  "core/composables/useErrorHandler/index.ts",
  "ui/components/organisms/vc-data-table/components/VcColumn.vue",
]);

const testFile = /\.(test|spec)\.[^.]+$/;
const vueNamedImport = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']vue["']/g;

function collectSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSources(full, out);
    } else if (/\.(ts|vue)$/.test(entry.name) && !testFile.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function importsGetCurrentInstance(source: string): boolean {
  for (const match of source.matchAll(vueNamedImport)) {
    const specifiers = match[1].split(",").map((s) =>
      s
        .trim()
        .split(/\s+as\s+/)[0]
        .replace(/^type\s+/, ""),
    );
    if (specifiers.includes("getCurrentInstance")) return true;
  }
  return false;
}

describe("getCurrentInstance usage", () => {
  it("scans a non-empty set of framework sources", () => {
    const files = scannedDirs.flatMap((d) => collectSources(join(frameworkRoot, d)));
    expect(files.length).toBeGreaterThan(100);
  });

  it("detects the import form it guards against", () => {
    expect(importsGetCurrentInstance('import { computed, getCurrentInstance } from "vue";')).toBe(true);
    expect(importsGetCurrentInstance('import {\n  inject,\n  getCurrentInstance as gci,\n} from "vue";')).toBe(true);
    expect(importsGetCurrentInstance('import { getCurrentScope } from "vue";')).toBe(false);
  });

  it("is not imported from vue in core, ui or shell outside the named exceptions", () => {
    const offenders = scannedDirs
      .flatMap((d) => collectSources(join(frameworkRoot, d)))
      .filter((file) => importsGetCurrentInstance(readFileSync(file, "utf8")))
      .map((file) => relative(frameworkRoot, file).split(sep).join("/"))
      .filter((file) => !allowed.has(file))
      .sort();

    expect(offenders).toEqual([]);
  });
});
