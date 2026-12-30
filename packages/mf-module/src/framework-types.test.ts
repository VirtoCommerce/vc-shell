// @vitest-environment node

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { putFrameworkStub, usesTypesPackage } from "./framework-types";

describe("usesTypesPackage", () => {
  const pkg = { name: "reviews", version: "1.0.0" };

  it("finds @vc-shell/types in either dependency list", () => {
    expect(usesTypesPackage({ ...pkg, dependencies: { "@vc-shell/types": "^2.20.0" } })).toBe(true);
    expect(usesTypesPackage({ ...pkg, devDependencies: { "@vc-shell/types": "^2.20.0" } })).toBe(true);
  });

  it("is false for a module with the framework", () => {
    expect(usesTypesPackage({ ...pkg, dependencies: { "@vc-shell/framework": "^2.20.0" } })).toBe(false);
  });
});

describe("putFrameworkStub", () => {
  let root: string;
  const inModules = (file: string) => path.join(root, "node_modules/@vc-shell", file);
  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(inModules(file)), { recursive: true });
    fs.writeFileSync(inModules(file), content);
  };
  const read = (file: string) => fs.readFileSync(inModules(file), "utf8");

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "framework-types-"));
    write("types/package.json", '{ "name": "@vc-shell/types" }');
    write("types/dist/framework/package.json", '{ "name": "@vc-shell/framework", "fromTypes": true }');
    write("types/dist/framework/index.js", "export {};");
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("puts the stub where Module Federation looks for the framework", () => {
    putFrameworkStub(root);
    expect(read("framework/index.js")).toBe("export {};");
  });

  it("replaces a stub of an earlier version", () => {
    write("framework/package.json", '{ "fromTypes": true }');
    write("framework/old.js", "");
    putFrameworkStub(root);
    expect(fs.existsSync(inModules("framework/old.js"))).toBe(false);
    expect(read("framework/index.js")).toBe("export {};");
  });

  it("leaves the real framework alone", () => {
    write("framework/package.json", '{ "name": "@vc-shell/framework", "version": "2.20.0" }');
    putFrameworkStub(root);
    expect(fs.existsSync(inModules("framework/index.js"))).toBe(false);
  });
});
