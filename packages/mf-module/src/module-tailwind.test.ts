// @vitest-environment node

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { build } from "vite";
import { moduleTailwind } from "./module-tailwind";
import { stripExternalStyles } from "./strip-external-styles";

// A module built the way the host loads it: remoteEntry imports the module entry dynamically, and the
// stylesheets the host loads with it are the ones listed for that import.
describe("a module's own Tailwind utilities", () => {
  // inside the package, so the fixture resolves @vc-shell/framework like a real module does
  const root = path.join(__dirname, "..", ".fixture-module-tailwind");
  let css = "";
  let loader = "";

  beforeAll(async () => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(path.join(root, "src/modules"), { recursive: true });
    fs.writeFileSync(path.join(root, "package.json"), '{ "name": "fixture", "private": true }');
    fs.writeFileSync(
      path.join(root, "src/modules/index.ts"),
      'export const layout = "tw-grid-cols-7 hover:tw-underline";\n',
    );
    fs.writeFileSync(
      path.join(root, "src/remote-entry.ts"),
      'import("./modules/index").then((m) => console.log(m.layout));\n',
    );

    await build({
      root,
      configFile: false,
      logLevel: "silent",
      // in the order dynamicModuleConfiguration uses them
      plugins: [moduleTailwind("./src/modules/index.ts", root), stripExternalStyles()],
      build: { outDir: "dist", minify: false, rollupOptions: { input: path.join(root, "src/remote-entry.ts") } },
    });

    const assets = path.join(root, "dist/assets");
    const files = fs.readdirSync(assets);
    css = files
      .filter((f) => f.endsWith(".css"))
      .map((f) => `${f}\n${fs.readFileSync(path.join(assets, f), "utf8")}`)
      .join("\n");
    loader = files
      .filter((f) => f.startsWith("remote-entry"))
      .map((f) => fs.readFileSync(path.join(assets, f), "utf8"))
      .join("\n");
  }, 60_000);

  afterAll(() => {
    if (!process.env.KEEP_FIXTURE) fs.rmSync(root, { recursive: true, force: true });
  });

  it("builds the classes the module uses, with the framework's prefix and variants", () => {
    expect(css).toMatch(/\.tw-grid-cols-7\s*\{\s*grid-template-columns: repeat\(7, minmax\(0, 1fr\)\)/);
    expect(css).toContain(".hover\\:tw-underline:hover");
  });

  it("leaves out the framework's classes and the page reset the host already has", () => {
    expect(css).not.toMatch(/\.tw-flex\s*\{/);
    expect(css).not.toContain("box-sizing: border-box");
  });

  it("lists the stylesheet with the module, so the host loads it together with the module", () => {
    const stylesheet = css.split("\n")[0];
    expect(loader).toContain(`assets/${stylesheet}`);
  });
});
